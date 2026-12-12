/**
 * [INPUT]: The shared sketch entry, its Tailwind utilities and Vite's inline worker.
 * [OUTPUT]: Builds the mobile WebView HTML with no external URLs.
 * [POS]: Metro prepares this local asset with the device and preview browser bundles.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/node-builtin-import -- standalone Vite build script runs outside the Effect runtime
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import tailwind from "@tailwindcss/vite";
import { build } from "vite-plus";
const web = NodePath.resolve(import.meta.dirname, "..");
export async function buildSketchWebView() {
  const result = await build({
    root: web,
    configFile: false,
    logLevel: "silent",
    plugins: [tailwind()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: NodePath.join(web, "src/bottega/sketch/native/entry.tsx"),
        name: "BottegaSketch",
        formats: ["iife"],
      },
    },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
    "output" in bundle ? bundle.output : [],
  );
  const script = output.find((file) => file.type === "chunk");
  const style = output.find((file) => file.type === "asset" && file.fileName.endsWith(".css"));
  if (!script || !style || style.type !== "asset")
    throw new Error("Sketch did not emit its script and stylesheet.");
  const html = `<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; worker-src blob: data:; img-src data: blob:; connect-src data: blob:"><style>${style.source}</style></head><body><div id="sketch"></div><script>${script.code.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
  const directory = NodePath.resolve(web, "../mobile/.generated/sketch");
  await NodeFSP.mkdir(directory, { recursive: true });
  const file = NodePath.join(directory, "index.js");
  const module = "module.exports = " + JSON.stringify(html) + ";\n";
  if ((await NodeFSP.readFile(file, "utf8").catch(() => null)) !== module)
    await NodeFSP.writeFile(file, module);
}
