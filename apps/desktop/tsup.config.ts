import { defineConfig } from "tsup";

const baseConfig = {
  dts: false,
  outDir: "dist",
  platform: "node" as const,
  removeNodeProtocol: false,
  sourcemap: true,
  splitting: false,
  target: "node22",
};

export default defineConfig([
  {
    ...baseConfig,
    clean: true,
    entry: {
      "main/index": "src/main/index.ts",
      "preload/index": "src/preload/index.ts",
    },
    external: ["electron", "electron/*"],
    format: ["cjs"],
    noExternal: ["@pi-desktop/contracts"],
    outExtension: () => ({ js: ".cjs" }),
  },
  {
    ...baseConfig,
    clean: false,
    entry: {
      "worker/index": "src/worker/index.ts",
    },
    external: ["electron", "electron/*", "@earendil-works/pi-coding-agent"],
    format: ["esm"],
    noExternal: [
      "@assistant-ui/react-pi",
      "@pi-desktop/contracts",
      "@pi-desktop/pi-runtime",
    ],
    outExtension: () => ({ js: ".js" }),
  },
]);
