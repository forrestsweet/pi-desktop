import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              maxSize: 400_000,
              name: "vendor",
              test: /node_modules[\\/]/,
            },
          ],
        },
      },
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "../desktop-ui/src"),
      "node:fs": path.resolve(__dirname, "./src/runtime/node-fs-unavailable.ts"),
      "~": path.resolve(__dirname, "./src"),
    },
  },
});
