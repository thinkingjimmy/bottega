#!/usr/bin/env node
/**
 * [INPUT]: A review manifest (JSON) and the media files it names, `bottega-sync-review.template.html`, the `gh` CLI for upstream pull request texts, UPSTREAM.md for the upstream repository.
 * [OUTPUT]: The `media` and `build` commands.
 * [POS]: Upstream sync tool for the changes the owner decides by looking. `bottega-sync-clients.ts triage` names them; this saves their captures and writes the review page.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-fetch -- A one-shot maintainer tool; synchronous Node APIs keep it small.
//
//   node scripts/bottega-sync-review.ts media --out <dir> <pull request number>…
//       save the images and recordings that upstream pull requests show, as <number>-<n>.<ext>
//   node scripts/bottega-sync-review.ts build --manifest <file.json> --out <file.html>
//       write one self-contained page from a manifest
//
// The manifest, with media paths relative to its own directory:
//   { "lang": "zh-CN", "title": "…", "intro": "…", "note": "…", "footer": "…",
//     "labels": { "name": "…", "id": "…", "platform": "…", "summary": "…", "capture": "…" },
//     "features": [ { "id": "801b32f3a6", "name": "…", "platform": "…", "summary": "…",
//         "link": { "label": "…", "url": "…" }, "thumb": "media/a.png",
//         "facts": [ { "label": "…", "text": "… `012011a86f` …" } ],
//         "media": [ { "layout": "two" | "three" | "phones",
//                      "items": [ { "file": "media/a.png", "label": "…", "caption": "…" } ] } ] } ] }
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const root = NodePath.resolve(import.meta.dirname, "..");
const TEMPLATE = NodePath.join(import.meta.dirname, "bottega-sync-review.template.html");
const PLACEHOLDER = "/*__REVIEW_DATA__*/";
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};
const MEDIA_LINK =
  /https:\/\/[^\s)"'\]>]+\.(?:png|jpe?g|gif|webp|mp4|mov|webm)|https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+/gi;
const LABELS = ["name", "id", "platform", "summary", "capture"] as const;

interface MediaItem {
  readonly file: string;
}
interface Feature {
  readonly id: string;
  readonly name: string;
  readonly platform: string;
  readonly summary: string;
  readonly thumb?: string;
  readonly media?: ReadonlyArray<{ readonly items: ReadonlyArray<MediaItem> }>;
}
interface Manifest {
  readonly lang: string;
  readonly title: string;
  readonly intro: string;
  readonly labels: Readonly<Record<(typeof LABELS)[number], string>>;
  readonly features: ReadonlyArray<Feature>;
}

function readManifest(file: string): Manifest {
  const manifest = JSON.parse(NodeFS.readFileSync(file, "utf8")) as Partial<Manifest>;
  for (const key of ["lang", "title", "intro"] as const)
    if (typeof manifest[key] !== "string") throw new Error(`The manifest has no "${key}".`);
  for (const label of LABELS)
    if (typeof manifest.labels?.[label] !== "string")
      throw new Error(`The manifest has no "labels.${label}".`);
  if (!Array.isArray(manifest.features) || manifest.features.length === 0)
    throw new Error('The manifest has no "features".');
  for (const feature of manifest.features)
    for (const key of ["id", "name", "platform", "summary"] as const)
      if (typeof feature[key] !== "string")
        throw new Error(`A feature has no "${key}": ${JSON.stringify(feature).slice(0, 80)}`);
  return manifest as Manifest;
}

/** Every capture goes into the page itself: a page that pointed at files beside it showed none of them in the owner's viewer. */
function build(manifestFile: string, outFile: string): void {
  const manifest = readManifest(manifestFile);
  const directory = NodePath.dirname(manifestFile);
  const files: Record<string, string> = {};
  const names = manifest.features.flatMap((feature) => [
    ...(feature.thumb === undefined ? [] : [feature.thumb]),
    ...(feature.media ?? []).flatMap((group) => group.items.map((item) => item.file)),
  ]);
  for (const name of names) {
    if (files[name] !== undefined) continue;
    const type = MEDIA_TYPES[NodePath.extname(name).slice(1).toLowerCase()];
    if (type === undefined) throw new Error(`${name} is not an image or a recording.`);
    const path = NodePath.resolve(directory, name);
    if (!NodeFS.existsSync(path))
      throw new Error(`The manifest names ${name}; ${path} is missing.`);
    files[name] = `data:${type};base64,${NodeFS.readFileSync(path).toString("base64")}`;
  }
  const template = NodeFS.readFileSync(TEMPLATE, "utf8");
  if (!template.includes(PLACEHOLDER)) throw new Error(`${TEMPLATE} has no ${PLACEHOLDER}.`);
  // "<" as an escape keeps a "</script>" in a text from ending the data element.
  const data = JSON.stringify({ ...manifest, files }).replaceAll("<", "\\u003c");
  const page = template.replace(PLACEHOLDER, () => data);
  NodeFS.mkdirSync(NodePath.dirname(outFile), { recursive: true });
  NodeFS.writeFileSync(outFile, page);
  console.log(
    `${outFile}: ${manifest.features.length} features, ${Object.keys(files).length} captures, ${(Buffer.byteLength(page) / 1e6).toFixed(1)} MB.`,
  );
}

function upstreamRepository(): string {
  const text = NodeFS.readFileSync(NodePath.join(root, "UPSTREAM.md"), "utf8");
  const repository = /Upstream repository\s*\|\s*`https:\/\/github\.com\/([^`\s]+)`/.exec(
    text,
  )?.[1];
  if (!repository) throw new Error("UPSTREAM.md does not name the upstream repository.");
  return repository;
}

async function media(outDirectory: string, numbers: ReadonlyArray<string>): Promise<boolean> {
  const repository = upstreamRepository();
  NodeFS.mkdirSync(outDirectory, { recursive: true });
  let complete = true;
  for (const number of numbers) {
    const view = NodeChildProcess.spawnSync(
      "gh",
      ["pr", "view", number, "--repo", repository, "--json", "body", "--jq", ".body"],
      { encoding: "utf8", maxBuffer: 1 << 26 },
    );
    if (view.status !== 0) throw new Error(`gh could not read #${number}:\n${view.stderr}`);
    const links = [...new Set(view.stdout.match(MEDIA_LINK) ?? [])];
    if (links.length === 0) console.log(`#${number}\tno captures in the pull request text`);
    for (const [index, link] of links.entries()) {
      // No credentials: these links lead to hosts outside GitHub's API.
      const response = await fetch(link);
      const contentType = response.headers.get("content-type")?.split(";")[0] ?? "";
      const extension =
        Object.entries(MEDIA_TYPES).find(([, type]) => type === contentType)?.[0] ??
        NodePath.extname(new URL(link).pathname).slice(1).toLowerCase();
      if (!response.ok || MEDIA_TYPES[extension] === undefined) {
        complete = false;
        console.log(`#${number}\tfailed (${response.status} ${contentType})\t${link}`);
        continue;
      }
      const name = `${number}-${index + 1}.${extension}`;
      const bytes = Buffer.from(await response.arrayBuffer());
      NodeFS.writeFileSync(NodePath.join(outDirectory, name), bytes);
      console.log(`${name}\t${MEDIA_TYPES[extension]}\t${bytes.length}\t${link}`);
    }
  }
  return complete;
}

async function main(command: string | undefined, args: ReadonlyArray<string>): Promise<boolean> {
  const options = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--manifest" || arg === "--out") {
      options.set(arg, args[index + 1] ?? "");
      index += 1;
    } else rest.push(arg);
  }
  const out = options.get("--out");
  if (!out) return false;
  if (command === "build") {
    const manifest = options.get("--manifest");
    if (!manifest || rest.length > 0) return false;
    build(NodePath.resolve(manifest), NodePath.resolve(out));
    return true;
  }
  if (command === "media") {
    if (
      options.has("--manifest") ||
      rest.length === 0 ||
      rest.some((number) => !/^\d+$/.test(number))
    )
      return false;
    if (!(await media(NodePath.resolve(out), rest))) process.exitCode = 1;
    return true;
  }
  return false;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!(await main(command, args))) {
      console.error(
        "Usage: node scripts/bottega-sync-review.ts media --out <dir> <pull request number>… | build --manifest <file.json> --out <file.html>",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
