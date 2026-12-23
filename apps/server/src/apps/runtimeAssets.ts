/**
 * [INPUT]: The standalone SDK, exported Bottega tokens, the pinned UI SDK browser files, and AppPaths.
 * [OUTPUT]: Runtime asset paths and their cache versions, and an asset copy step for the server build.
 * [POS]: Maps the same runtime version to both development and packaged files.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Used by both the source server and its asset packaging script.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { APP_RUNTIME_VERSION } from "@t3tools/contracts/bottega";
import { statIfPresent } from "./AppPaths.ts";

const runtimeDirectory = (client: string) =>
  NodePath.join(client, "app-runtime", APP_RUNTIME_VERSION);

const packageFile = (resolution: string) => NodeURL.fileURLToPath(resolution);
const uiPackage = () =>
  NodePath.dirname(NodePath.dirname(packageFile(import.meta.resolve("@ui-sdk/web"))));
const sdk = () => packageFile(import.meta.resolve("@bottega/app-sdk/sdk.js"));
const tokens = () => packageFile(import.meta.resolve("@t3tools/shared/bottega/tokens.css"));
// Outside ui/, so the runtime route does not serve it.
const uiManifest = "ui-package.json";
const sourceUiManifest = () => NodePath.join(uiPackage(), "package.json");

function sourceRuntimeAsset(relative: string) {
  if (relative === "sdk.js") return sdk();
  if (relative === "tokens.css") return tokens();
  if (relative === uiManifest) return sourceUiManifest();
  if (relative.startsWith("ui/")) return NodePath.join(uiPackage(), "browser", relative.slice(3));
}

/** The packaged copy when the server has one, otherwise the file in the workspace. */
export async function runtimeAsset(staticDir: string | undefined, relative: string) {
  if (staticDir) {
    const built = NodePath.join(runtimeDirectory(staticDir), relative);
    if ((await statIfPresent(built))?.isFile()) return built;
  }
  const source = sourceRuntimeAsset(relative);
  if (source && (await statIfPresent(source))?.isFile()) return source;
}

const versions = new Map<string, Promise<string>>();

/**
 * The value that a runtime URL carries in its query. The SDK and the tokens use a hash of the
 * served file. `ui/` files import each other by path, so they share the pinned package version.
 */
export async function runtimeAssetVersion(staticDir: string | undefined, relative: string) {
  const ui = relative.startsWith("ui/");
  const filename = await runtimeAsset(staticDir, ui ? uiManifest : relative);
  if (!filename) return;
  let version = versions.get(filename);
  if (!version) {
    version = NodeFSP.readFile(filename).then((content) =>
      ui
        ? String(JSON.parse(content.toString()).version)
        : NodeCrypto.createHash("sha256").update(content).digest("hex").slice(0, 16),
    );
    versions.set(filename, version);
    version.catch(() => versions.delete(filename));
  }
  return version;
}

export async function copyRuntimeAssets(client: string) {
  const directory = runtimeDirectory(client);
  const ui = NodePath.join(directory, "ui");
  await NodeFSP.mkdir(directory, { recursive: true });
  await Promise.all([
    NodeFSP.copyFile(sdk(), NodePath.join(directory, "sdk.js")),
    NodeFSP.copyFile(tokens(), NodePath.join(directory, "tokens.css")),
    NodeFSP.cp(NodePath.join(uiPackage(), "browser"), ui, { recursive: true }),
  ]);
  await NodeFSP.copyFile(NodePath.join(uiPackage(), "LICENSE"), NodePath.join(ui, "LICENSE"));
  await NodeFSP.copyFile(sourceUiManifest(), NodePath.join(directory, uiManifest));
}
