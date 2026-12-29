/**
 * [INPUT]: Local Base source, design tokens and Web Crypto client.
 * [OUTPUT]: Two separate, network-free HTML documents in Metro's generated module directory.
 * [POS]: Mobile builds never download executable code or keys to render a Base result.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { build } from "vite-plus";

const mobile = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const base = NodePath.resolve(mobile, "../base");
async function documentFor(table: boolean) {
  const result = await build({
    root: table ? base : mobile,
    configFile: table ? NodePath.join(base, "vite.config.ts") : false,
    logLevel: "silent",
    mode: "production",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    oxc: { jsx: { development: false } },
    build: {
      write: false,
      target: "es2022",
      minify: true,
      lib: {
        entry: table
          ? NodePath.join(base, "src/independent.tsx")
          : NodePath.join(mobile, "src/features/apps/baseAccess/base-stream.browser.ts"),
        name: "BottegaBase",
        formats: ["iife"],
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((b) =>
    "output" in b ? b.output : [],
  );
  const script = outputs.find((o) => o.type === "chunk");
  if (!script) throw new Error("Missing embedded Base entry.");
  const css = outputs
    .flatMap((o) => (o.type === "asset" && o.fileName.endsWith(".css") ? [o.source] : []))
    .join("\n");
  if (table && !css) throw new Error("Missing Base styles.");
  const tokens = table
    ? await NodeFSP.readFile(
        NodePath.resolve(base, "../../packages/shared/src/bottega/tokens.css"),
        "utf8",
      )
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${tokens}\n${css}</style></head><body><div id="root"></div><script>${script.code.replace(/<\/script/giu, "<\\/script")}</script></body></html>`;
}
export async function generateBaseDocuments() {
  const [client, table] = await Promise.all([documentFor(false), documentFor(true)]);
  const root = NodePath.join(mobile, ".generated", "base");
  await NodeFSP.mkdir(root, { recursive: true });
  const data = `module.exports = ${JSON.stringify({ client, table })};\n`;
  const dest = NodePath.join(root, "index.js");
  if ((await NodeFSP.readFile(dest, "utf8").catch(() => null)) !== data)
    await NodeFSP.writeFile(dest, data);
  await NodeFSP.writeFile(NodePath.join(root, "package.json"), '{"main":"index.js"}\n');
}
