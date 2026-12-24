/**
 * [INPUT]: loadBuiltInApps and a temporary packaged built-in App directory.
 * [OUTPUT]: Checks that an incomplete or missing build is skipped with its reason, and that packaged and bundled builds load.
 * [POS]: The unit test for assets.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The loader reads a real build directory.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { APP_RUNTIME_VERSION, BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";

import { builtInAssetDirectory, loadBuiltInApps } from "./assets.ts";

it("skips a built-in App whose build is incomplete and loads a complete one", async () => {
  await using files = new AsyncDisposableStack();
  const staticDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-built-in-"));
  files.defer(() => NodeFSP.rm(staticDir, { recursive: true, force: true }));
  const build = NodePath.join(staticDir, builtInAssetDirectory, BOTTEGA_BASE_APP_ID);
  await NodeFSP.mkdir(build, { recursive: true });
  const manifest = {
    version: 1,
    id: BOTTEGA_BASE_APP_ID,
    name: "Base",
    description: "",
    entry: "index.html",
    tables: [],
    sdk: APP_RUNTIME_VERSION,
  };

  for (const [appJson, reason] of [
    [undefined, "app.json is missing"],
    ['{"version":1,', "app.json is unreadable or invalid"],
    [JSON.stringify({ ...manifest, id: "bottega.other" }), "app.json names bottega.other"],
    [JSON.stringify(manifest), "the entry file index.html is missing"],
  ] as const) {
    if (appJson !== undefined) await NodeFSP.writeFile(NodePath.join(build, "app.json"), appJson);
    const { apps, skipped } = await loadBuiltInApps(staticDir);
    expect([...apps.keys()]).toEqual([]);
    expect(skipped).toEqual([{ id: BOTTEGA_BASE_APP_ID, reason }]);
  }

  await NodeFSP.writeFile(NodePath.join(build, "index.html"), "");
  const { apps, skipped } = await loadBuiltInApps(staticDir);
  expect(skipped).toEqual([]);
  expect(apps.get(BOTTEGA_BASE_APP_ID)?.manifest).toEqual(manifest);

  // The desktop dev server runs the bundle with no static directory; its copy sits beside it.
  const bundleDir = NodePath.join(staticDir, "bundle");
  await NodeFSP.mkdir(bundleDir);
  expect(await loadBuiltInApps(undefined, bundleDir)).toEqual({
    apps: new Map(),
    skipped: [{ id: BOTTEGA_BASE_APP_ID, reason: "no build was found" }],
  });
  await NodeFSP.cp(
    NodePath.join(staticDir, builtInAssetDirectory),
    NodePath.join(bundleDir, "client", builtInAssetDirectory),
    { recursive: true },
  );
  const bundled = await loadBuiltInApps(undefined, bundleDir);
  expect(bundled.skipped).toEqual([]);
  expect(bundled.apps.get(BOTTEGA_BASE_APP_ID)?.directory).toBe(
    NodePath.join(bundleDir, "client", builtInAssetDirectory, BOTTEGA_BASE_APP_ID),
  );
});
