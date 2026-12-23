/**
 * [INPUT]: Installed built-in App directories, AppManifest, and project-local pin markers.
 * [OUTPUT]: Content-addressed built-in snapshots, the builds skipped as missing or incomplete, pin state, and the server packaging step.
 * [POS]: Trusted distribution boundary for Apps registered by the host.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Hash and copy packaged App files.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { AppManifest, BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { appDirectory, appFile, statIfPresent } from "../AppPaths.ts";

export const builtInAssetDirectory = "built-in-apps";
const decodeManifest = Schema.decodeUnknownSync(AppManifest);
const sources = (codeDir = import.meta.dirname) =>
  new Map([[BOTTEGA_BASE_APP_ID, NodePath.resolve(codeDir, "../../../../base/dist")]]);
export const isBuiltInAppId = (appId: string) => appId.startsWith("bottega.");

export type BuiltInApp = {
  directory: string;
  manifest: AppManifest;
  snapshotId: string;
  version: 0;
  builtIn: true;
};

async function hashDirectory(directory: string) {
  const hash = NodeCrypto.createHash("sha256");
  const files = await NodeFSP.readdir(directory, { recursive: true, withFileTypes: true });
  const paths = files
    .filter((entry) => entry.isFile())
    .map((entry) => NodePath.relative(directory, NodePath.join(entry.parentPath, entry.name)))
    .sort();
  for (const path of paths) {
    const digest = NodeCrypto.createHash("sha256")
      .update(await NodeFSP.readFile(NodePath.join(directory, path)))
      .digest("hex");
    hash.update(JSON.stringify([path.split(NodePath.sep).join("/"), digest]));
  }
  return hash.digest("hex");
}

// A Base build empties its directory before it writes the files, so the server can start on a
// partial build. The result is the manifest, or the reason why the build cannot be used.
async function readManifest(directory: string, id: string): Promise<AppManifest | string> {
  const filename = await appFile(directory, "app.json");
  if (!filename) return "app.json is missing";
  let manifest: AppManifest;
  try {
    manifest = decodeManifest(JSON.parse(await NodeFSP.readFile(filename, "utf8")));
  } catch {
    return "app.json is unreadable or invalid";
  }
  if (manifest.id !== id) return `app.json names ${manifest.id}`;
  if (!(await appFile(directory, manifest.entry))) {
    return `the entry file ${manifest.entry} is missing`;
  }
  return manifest;
}

export async function loadBuiltInApps(
  staticDir: string | undefined,
  codeDir = import.meta.dirname,
) {
  const apps = new Map<string, BuiltInApp>();
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const [id, source] of sources(codeDir)) {
    // The bundled server has no static directory in desktop dev, and the source path only
    // resolves from the source tree, so it also looks in the client folder beside the bundle.
    const candidates = [
      ...(staticDir ? [NodePath.join(staticDir, builtInAssetDirectory, id)] : []),
      NodePath.join(codeDir, "client", builtInAssetDirectory, id),
      source,
    ];
    let directory: string | undefined;
    for (const candidate of candidates) {
      if ((await statIfPresent(candidate))?.isDirectory()) {
        directory = candidate;
        break;
      }
    }
    if (directory === undefined) {
      skipped.push({ id, reason: "no build was found" });
      continue;
    }
    const manifest = await readManifest(directory, id);
    if (typeof manifest === "string") {
      skipped.push({ id, reason: manifest });
      continue;
    }
    apps.set(id, {
      directory,
      manifest,
      snapshotId: await hashDirectory(directory),
      version: 0,
      builtIn: true,
    });
  }
  return { apps, skipped };
}

export async function copyBuiltInApps(staticDir: string) {
  for (const [id, source] of sources()) {
    const destination = NodePath.join(staticDir, builtInAssetDirectory, id);
    await NodeFSP.cp(source, destination, { recursive: true });
  }
}

export const builtInPins = (root: string, create = false) =>
  appDirectory(root, [".bottega", "built-in-pins"], create);

export async function builtInPinned(root: string, id: string) {
  const directory = await builtInPins(root);
  return directory !== undefined && (await appFile(directory, id)) !== undefined;
}

export async function setBuiltInPinned(root: string, id: string, pinned: boolean) {
  const directory = await builtInPins(root, pinned);
  if (!directory) return;
  const marker = NodePath.join(directory, id);
  if (pinned) {
    await NodeFSP.writeFile(marker, "", { flag: "ax", mode: 0o600 }).catch((cause: unknown) => {
      if (!(cause instanceof Error && "code" in cause && cause.code === "EEXIST")) throw cause;
    });
  } else {
    await NodeFSP.rm(marker, { force: true });
  }
}
