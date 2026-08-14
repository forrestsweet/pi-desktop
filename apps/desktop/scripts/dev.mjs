import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../../..");
const desktopDir = path.join(repoRoot, "apps/desktop");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

const findAvailablePort = (startPort) =>
  new Promise((resolve, reject) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.unref();
      server.once("error", () => tryPort(port + 1));
      server.listen({ host: "127.0.0.1", port }, () => {
        const address = server.address();
        server.close(() => {
          if (address && typeof address === "object") resolve(address.port);
          else reject(new Error("Unable to determine a renderer port."));
        });
      });
    };
    tryPort(startPort);
  });

const waitForRenderer = async (url) => {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Renderer did not start at ${url}.`);
};

const spawnNpm = (cwd, args, env = {}) =>
  spawn(npmCommand, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });

const port = await findAvailablePort(5173);
const rendererUrl = `http://127.0.0.1:${port}`;
console.log(`[Pi Desktop] renderer: ${rendererUrl}`);

const renderer = spawnNpm(repoRoot, [
  "run",
  "dev",
  "--workspace",
  "@pi-desktop/desktop-ui",
  "--",
  "--host",
  "127.0.0.1",
  "--port",
  String(port),
  "--strictPort",
]);
let electron;

const shutdown = (exitCode) => {
  renderer.kill("SIGTERM");
  electron?.kill("SIGTERM");
  process.exit(exitCode);
};

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
renderer.once("exit", (code) => shutdown(code ?? 0));

await waitForRenderer(rendererUrl);
electron = spawnNpm(desktopDir, ["run", "dev:main"], {
  PI_DESKTOP_RENDERER_URL: rendererUrl,
});
electron.once("exit", (code) => shutdown(code ?? 0));
