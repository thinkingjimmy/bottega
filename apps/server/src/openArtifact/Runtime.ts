/**
 * [INPUT]: The pinned Open Artifact package and the shared type catalog.
 * [OUTPUT]: Package paths and a worker entry point for the standalone CLI.
 * [POS]: Runs the daemon and registered type servers with embedded Node in CLI archives.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The standalone launcher runs before Effect.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeSea from "node:sea";
import * as NodeURL from "node:url";
import {
  isOpenArtifactTypeId,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/openArtifactTypes";

const daemonEntry = "scripts/open-artifacts.mjs";
const daemonWorker = "__open-artifact-daemon";
const typeEntry = "scripts/cli.mjs";

export function artifactPackageRoot() {
  const require = NodeModule.createRequire(NodeSea.isSea() ? process.execPath : import.meta.url);
  const root = NodePath.dirname(require.resolve("@openartifactsai/cli/package.json"));
  const unpacked = root.replace(/\.asar([\\/])/g, ".asar.unpacked$1");
  return unpacked !== root && NodeFS.existsSync(NodePath.join(unpacked, daemonEntry))
    ? unpacked
    : root;
}

export function artifactTypeRoot(packageRoot: string, type: OpenArtifactTypeId) {
  return NodePath.join(packageRoot, "vendor/artifact-types", type);
}

export function artifactDaemonArgs(packageRoot: string) {
  return [
    NodeSea.isSea() ? daemonWorker : NodePath.join(packageRoot, daemonEntry),
    "daemon",
    "run",
    "--port",
    "0",
  ];
}

export async function runPackagedArtifactWorker(load: (url: string) => Promise<unknown>) {
  if (!NodeSea.isSea()) return false;
  const [worker, ...args] = process.argv.slice(2);
  const type = process.env.OPEN_ARTIFACTS_TYPE ?? process.env.OPEN_ARTIFACT_TYPE;
  let entry: string;
  if (worker === daemonWorker) {
    entry = NodePath.join(artifactPackageRoot(), daemonEntry);
  } else if (worker === typeEntry && isOpenArtifactTypeId(type)) {
    const typeRoot = artifactTypeRoot(artifactPackageRoot(), type);
    const [cwd, shipped] = await Promise.all([
      NodeFSP.realpath(process.cwd()),
      NodeFSP.realpath(typeRoot),
    ]);
    if (cwd !== shipped) return false;
    entry = NodePath.join(shipped, typeEntry);
  } else {
    return false;
  }
  process.argv.splice(1, process.argv.length, entry, ...args);
  await load(NodeURL.pathToFileURL(entry).href);
  return true;
}
