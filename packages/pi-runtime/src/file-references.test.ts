import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("maps Pi's official fuzzy file completions to desktop references", {
  skip: process.platform === "win32",
}, async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-desktop-file-references-"));
  const workspacePath = join(root, "workspace");
  const agentDir = join(root, "agent");
  const fdPath = join(agentDir, "bin", process.platform === "win32" ? "fd.exe" : "fd");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    await mkdir(join(agentDir, "bin"), { recursive: true });
    await mkdir(join(workspacePath, "src"), { recursive: true });
    await writeFile(
      fdPath,
      "#!/usr/bin/env node\nprocess.stdout.write('src/\\nsrc/index.ts\\n')\n",
      "utf8",
    );
    await chmod(fdPath, 0o755);

    const { listPiFileReferences } = await import("./file-references.js");
    assert.deepEqual(await listPiFileReferences(workspacePath, "index"), [
      {
        description: "src/index.ts",
        id: "@src/index.ts",
        isDirectory: false,
        label: "index.ts",
      },
    ]);
  } finally {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(root, { recursive: true });
  }
});
