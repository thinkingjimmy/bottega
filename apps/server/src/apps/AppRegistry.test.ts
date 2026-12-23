/**
 * [INPUT]: AppRegistry backed by a temporary project workspace with a Base table index and a built-in Base manifest.
 * [OUTPUT]: Checks AppRegistry Base pin discovery and bucketed signed asset grant expiry stability.
 * [POS]: Focused backend test for AppRegistry Base pin discovery and asset grant bucketing.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- AppRegistry reads real project files from disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { IsoDateTime, ProjectId } from "@t3tools/contracts/baseSchemas";
import { APP_ASSET_GRANT_TTL_MS, BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as ServerConfig from "../config.ts";
import { ProjectStoreV2, type ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import { ProjectDb } from "../projectDb/ProjectDb.ts";
import { baseIndexName } from "../projectDb/tableIndex/BaseTableIndex.ts";
import { AppRegistry, appAssetGrantExpiresAt, layer as AppRegistryLayer } from "./AppRegistry.ts";
import { builtInAssetDirectory } from "./builtIn/assets.ts";

const projectId = ProjectId.make("base-pins-project");
const now = IsoDateTime.make("2026-12-08T00:00:00.000Z");

it.effect("returns pinned Base tables in AppRegistry.get", () =>
  Effect.gen(function* () {
    const root = yield* Effect.acquireRelease(
      Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-registry-"))),
      (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
    );
    const workspaceRoot = NodePath.join(root, "workspace");
    const staticDir = NodePath.join(root, "static");
    const builtInDir = NodePath.join(staticDir, builtInAssetDirectory, BOTTEGA_BASE_APP_ID);

    yield* Effect.promise(async () => {
      await NodeFSP.mkdir(NodePath.join(workspaceRoot, ".bottega"), { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(workspaceRoot, ".bottega", baseIndexName),
        JSON.stringify({
          version: 1,
          tables: [
            {
              name: "Ledger",
              groupLabel: "Finance",
              description: "",
              pinned: true,
              createdByThread: "thread-ledger",
            },
            { name: "Budget", groupLabel: "Finance", description: "", pinned: false },
          ],
        }),
      );
      await NodeFSP.mkdir(builtInDir, { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(builtInDir, "app.json"),
        JSON.stringify({
          version: 1,
          id: BOTTEGA_BASE_APP_ID,
          name: "Base",
          description: "Project tables.",
          icon: "table-2",
          entry: "index.html",
          tables: [],
          sdk: "1",
        }),
      );
      await NodeFSP.writeFile(NodePath.join(builtInDir, "index.html"), "<!doctype html>");
    });

    const project: ProjectRow = {
      projectId,
      title: "Personal",
      hasCustomTitle: false,
      workspaceRoot,
      defaultModelSelection: null,
      defaultThreadEnvMode: "local",
      autoPull: false,
      faviconPath: null,
      projectIcon: null,
      scripts: [],
      trackedFolders: [],
      pinnedAt: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    const configLayer = Layer.effect(
      ServerConfig.ServerConfig,
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        return { ...config, staticDir };
      }),
    ).pipe(
      Layer.provide(ServerConfig.layerTest(root, { prefix: "app-registry-test-" })),
      Layer.provide(NodeServices.layer),
    );

    const layer = AppRegistryLayer.pipe(
      Layer.provide(
        Layer.mock(ProjectStoreV2)({
          get: (id) => Effect.succeed(id === projectId ? Option.some(project) : Option.none()),
          list: () => Effect.succeed([project]),
        }),
      ),
      Layer.provide(Layer.mock(ProjectDb)({})),
      Layer.provide(
        Layer.mock(AssetSigner.AssetSigner)({
          sign: () => Effect.succeed("signed"),
          verify: () => Effect.succeed(true),
        }),
      ),
      Layer.provide(configLayer),
    );

    const detail = yield* Effect.gen(function* () {
      const registry = yield* AppRegistry;
      return yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
    }).pipe(Effect.provide(layer));

    expect(detail.baseTablePins).toEqual(["Ledger"]);
    expect(detail.baseTables?.find((table) => table.name === "Ledger")?.createdByThread).toBe(
      "thread-ledger",
    );
    expect(detail.pinned).toBe(false);

    const afterPin = yield* Effect.gen(function* () {
      const registry = yield* AppRegistry;
      yield* registry.pin({ projectId, appId: BOTTEGA_BASE_APP_ID, pinned: true });
      const listed = yield* registry.list({ projectId });
      const fetched = yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
      yield* registry.pin({ projectId, appId: BOTTEGA_BASE_APP_ID, pinned: false });
      const unpinned = yield* registry.list({ projectId });
      return { listed, fetched, unpinned };
    }).pipe(Effect.provide(layer));

    expect(afterPin.listed.find((a) => a.appId === BOTTEGA_BASE_APP_ID)?.pinned).toBe(true);
    expect(afterPin.fetched.pinned).toBe(true);
    expect(afterPin.fetched.baseTablePins).toEqual(["Ledger"]);
    expect(afterPin.unpinned.find((a) => a.appId === BOTTEGA_BASE_APP_ID)?.pinned).toBe(false);

    const firstWindow = yield* Effect.gen(function* () {
      const registry = yield* AppRegistry;
      yield* TestClock.setTime(10 * 60_000);
      const a = yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
      yield* TestClock.adjust(Duration.minutes(15));
      const b = yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
      yield* TestClock.adjust(Duration.minutes(10));
      const c = yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
      return { a, b, c };
    }).pipe(Effect.provide(layer));

    expect(firstWindow.a.accessExpiresAt).toBe(60 * 60_000);
    expect(firstWindow.b.accessExpiresAt).toBe(firstWindow.a.accessExpiresAt);
    expect(firstWindow.b.entryUrl).toBe(firstWindow.a.entryUrl);
    expect(firstWindow.b.fileUrlPrefix).toBe(firstWindow.a.fileUrlPrefix);
    expect(firstWindow.c.accessExpiresAt).toBe(90 * 60_000);
    expect(firstWindow.c.entryUrl).not.toBe(firstWindow.a.entryUrl);
  }).pipe(Effect.scoped),
);

it("quantizes App asset grant expiry strictly within (30m, 60m] of now", () => {
  const halfTtl = APP_ASSET_GRANT_TTL_MS / 2;
  for (const offset of [0, 1, 15 * 60_000, halfTtl - 1, halfTtl, halfTtl + 1]) {
    const expiresAt = appAssetGrantExpiresAt(offset);
    expect(expiresAt - offset).toBeGreaterThan(halfTtl);
    expect(expiresAt - offset).toBeLessThanOrEqual(APP_ASSET_GRANT_TTL_MS);
  }
});
