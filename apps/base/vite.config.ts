/**
 * [INPUT]: React source, Tailwind styles, the built-in manifest, and the source license.
 * [OUTPUT]: Static Base files with relative URLs and stable deferred view entries.
 * [POS]: Builds the sandboxed App for both the source and packaged server.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- The Vite plugin emits the existing MIT notice.
import * as NodeFS from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import manifest from "./public/app.json" with { type: "json" };

export default defineConfig({
  base: "./",
  publicDir: false,
  build: {
    rolldownOptions: {
      output: {
        chunkFileNames: ({ name }) =>
          name === "ChartView" || name === "MapView"
            ? "assets/[name].js"
            : "assets/[name]-[hash].js",
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "bottega:base-manifest",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "app.json", source: JSON.stringify(manifest) });
        this.emitFile({
          type: "asset",
          fileName: "LICENSE",
          source: NodeFS.readFileSync(new URL("./LICENSE", import.meta.url), "utf8"),
        });
      },
    },
  ],
});
