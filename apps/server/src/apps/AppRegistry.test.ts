/**
 * [INPUT]: Temporary project Apps, a host database and authenticated RPC clients.
 * [OUTPUT]: Checks Base pins, asset lifetime and compare-and-set grants across two windows.
 * [POS]: Integration coverage for the registry and its file authority.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- AppRegistry reads real project files from disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as RpcTest from "effect/rpc/RpcTest";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/rpc";
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";
import { makeAppDbHandlers, nativeBase } from "./AppDbHandlers.ts";
import { AuthSessionId, IsoDateTime, ProjectId } from "@t3tools/contracts/baseSchemas";
import { APP_ASSET_GRANT_TTL_MS, BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { CurrentAppClient } from "./AppClients.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as ServerConfig from "../config.ts";
import { ProjectStoreV2, type ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import { ProjectDb, ProjectDbCaller } from "../projectDb/ProjectDb.ts";
import { baseIndexName } from "../projectDb/tableIndex/BaseTableIndex.ts";
import { AppRegistry, appAssetGrantExpiresAt, layer as AppRegistryLayer } from "./AppRegistry.ts";
import { builtInAssetDirectory } from "./builtIn/assets.ts";

const projectId = ProjectId.make("base-pins-project");
const now = IsoDateTime.make("2026-12-08T00:00:00.000Z");

function testProject(workspaceRoot: string) {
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

  return project;
}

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

    const project = testProject(workspaceRoot);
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
      Layer.provideMerge(
        Layer.mock(ProjectDb)({
          subscribe: () =>
            Stream.make({
              projectId,
              tables: ["Ledger"],
              schemaChanged: false,
              source: "app" as const,
              at: IsoDateTime.make("2026-12-28T00:00:00Z"),
            }),
          query: () =>
            ProjectDbCaller.pipe(Effect.map((caller) => ({ rows: [{ caller }], hasMore: false }))),
        }),
      ),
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
      const detail = yield* registry.get({ projectId, appId: BOTTEGA_BASE_APP_ID });
      const client = yield* registry.connectClient(
        Effect.succeed("desktop"),
        AuthAdministrativeClientScopes,
        AuthSessionId.make("desktop"),
      );
      const db = yield* ProjectDb;
      const handlers = makeAppDbHandlers(registry, db, client);
      const query = handlers[WS_METHODS.appDbQuery];
      const document = {
        projectId,
        appId: detail.appId,
        snapshotId: detail.snapshotId,
        mount: detail.entryUrl.split("/").find((segment) => segment.startsWith("~"))!,
      };
      const event = yield* handlers[WS_METHODS.appDbSubscribe]({
        document,
        request: { projectId, tables: ["ledger"] },
      }).pipe(Stream.runHead);
      expect(Option.getOrUndefined(event)?.tables).toEqual(["Ledger"]);
      const request = { projectId, sql: "SELECT 1" };
      expect((yield* query({ document, request })).rows).toEqual([{ caller: "app" }]);
      expect((yield* nativeBase(db).query(request)).rows).toEqual([{ caller: "host" }]);
      expect((yield* db.query(request)).rows).toEqual([{ caller: "agent" }]);
      for (const bad of [
        { ...document, appId: "different" },
        { ...document, snapshotId: "old" },
        { ...document, mount: "" },
      ]) {
        expect((yield* Effect.flip(query({ document: bad, request }))).code).toBe("reserved_table");
      }
      expect(
        (yield* Effect.flip(
          query({ document, request: { ...request, projectId: ProjectId.make("another") } }),
        )).code,
      ).toBe("reserved_table");
      return detail;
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
it.effect(
  "pins file decisions to a publication, notifies independent windows and rejects an old activation after recovery",
  () =>
    Effect.gen(function* () {
      const workspaceRoot = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "published-notes-"))),
        (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
      );
      const project = testProject(workspaceRoot);
      const ref = { kind: "project" as const, projectId, appId: "notes" };
      const work = NodePath.join(workspaceRoot, ".bottega", "apps", ref.appId);
      const setup = (write: string[]) =>
        Effect.promise(async () => {
          await NodeFSP.mkdir(work, { recursive: true });
          await NodeFSP.writeFile(
            NodePath.join(work, "app.json"),
            JSON.stringify({
              version: 1,
              id: ref.appId,
              name: "Notes",
              entry: "index.html",
              description: "",
              tables: [],
              sdk: "1",
              projectFiles: { read: ["notes", "."], write },
            }),
          );
          await NodeFSP.writeFile(NodePath.join(work, "index.html"), "<!doctype html>");
        });
      const layer = AppRegistryLayer.pipe(
        Layer.provide(
          Layer.mock(ProjectStoreV2)({
            get: () => Effect.succeedSome(project),
            list: () => Effect.succeed([project]),
          }),
        ),
        Layer.provide(Layer.mock(ProjectDb)({})),
        Layer.provide(
          Layer.mock(AssetSigner.AssetSigner)({
            sign: () => Effect.succeed("test"),
            verify: () => Effect.succeed(true),
          }),
        ),
        Layer.provideMerge(SqlitePersistence.layerMemory),
        Layer.provide(ServerConfig.layerTest(workspaceRoot, { prefix: "grants-" })),
        Layer.provide(NodeServices.layer),
      );
      yield* Effect.gen(function* () {
        const registry = yield* AppRegistry;
        const sql = yield* SqlClient.SqlClient;
        const client = yield* registry.connectClient(
          Effect.succeed("desktop"),
          AuthAdministrativeClientScopes,
          AuthSessionId.make("desktop"),
        );
        const other = yield* registry.connectClient(
          Effect.succeed("desktop"),
          AuthAdministrativeClientScopes,
          AuthSessionId.make("other"),
        );
        const mobile = yield* registry.connectClient(
          Effect.succeed("mobile"),
          AuthAdministrativeClientScopes,
          AuthSessionId.make("mobile"),
        );
        const methods = [
          WS_METHODS.appsGetProjectFileAccess,
          WS_METHODS.appsSetProjectFileAccess,
          WS_METHODS.appsWorkspaceRead,
          WS_METHODS.appsWorkspaceWrite,
        ] as const;
        const group = WsRpcGroup.omit(
          ...[...WsRpcGroup.requests.keys()].filter(
            (
              tag,
            ): tag is Exclude<
              keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
              (typeof methods)[number]
            > => !(methods as readonly string[]).includes(tag),
          ),
        );
        const handlers = group.toLayer(yield* registry.connectWorkspace(client));
        const files = yield* RpcTest.makeClient(group).pipe(
          Effect.provide(
            Layer.merge(handlers, RpcAuthorization.layer(AuthAdministrativeClientScopes)),
          ),
        );
        const reader = yield* RpcTest.makeClient(group).pipe(
          Effect.provide(
            Layer.merge(
              handlers,
              RpcAuthorization.layer(["filesystem:read", "orchestration:read"]),
            ),
          ),
        );
        const otherFiles = yield* registry.connectWorkspace(other);
        const get = () => registry.get(ref).pipe(Effect.provideService(CurrentAppClient, client));
        const access = Effect.fn(function* () {
          const result = yield* files[WS_METHODS.appsGetProjectFileAccess](ref);
          if (result.status !== "ok") throw new Error(result.status);
          return result.access;
        });
        const set = files[WS_METHODS.appsSetProjectFileAccess];
        const read = files[WS_METHODS.appsWorkspaceRead];
        yield* setup(["."]);
        yield* registry.publish(ref);
        const mobileCatalog = yield* registry
          .list({ projectId })
          .pipe(Effect.provideService(CurrentAppClient, mobile));
        expect(mobileCatalog.some((entry) => entry.appId === ref.appId)).toBe(false);
        const initial = yield* access();
        expect(initial.prompt).toBe("first");
        expect(initial.version.grantRevision).toBeNull();
        expect(yield* Effect.isFailure(get())).toBe(true);
        const grant = { ref, version: initial.version, decision: "allow_current" as const };
        expect(
          yield* reader[WS_METHODS.appsSetProjectFileAccess](grant).pipe(Effect.flip),
        ).toMatchObject({ requiredPermission: "filesystem:write" });
        const answers = yield* Effect.all(
          [set(grant), otherFiles[WS_METHODS.appsSetProjectFileAccess](grant)],
          { concurrency: 2 },
        );
        expect(answers.map((a) => a.status).sort()).toEqual(["ok", "stale_grant"]);
        // A desktop grant cannot make a file App runnable on a mobile session.
        const blocked = yield* registry
          .get(ref)
          .pipe(Effect.provideService(CurrentAppClient, mobile), Effect.flip);
        expect(blocked.code).toBe("unsupported_client");
        const detail = yield* get();
        expect(detail.supportedClients).toEqual(["desktop", "web"]);
        const mount = detail.entryUrl.split("/").find((s) => s.startsWith("~"))!;
        expect(detail.manifest.projectFiles?.read).toEqual(["."]);
        const { version } = yield* access();
        expect(version.activationId).toBe(detail.activationId);
        const filename = NodePath.join(workspaceRoot, "README.md");
        yield* Effect.promise(() => NodeFSP.writeFile(filename, "\uFEFFhello\r\n"));
        const request = { operation: "readText" as const, path: "README.md" };
        const original = yield* read({ ref, version, request });
        if (!("text" in original)) throw new Error(original.status);
        expect(original).toMatchObject({ text: "hello\r\n", eol: "crlf", size: 10 });
        const save = (text: string) => ({
          ref,
          version,
          request: {
            operation: "writeText" as const,
            path: request.path,
            expectedRevision: original.revision,
            text,
          },
        });
        expect(
          yield* reader[WS_METHODS.appsWorkspaceWrite](save("draft")).pipe(Effect.flip),
        ).toMatchObject({ requiredPermission: "filesystem:write" });
        const outcomes = yield* Effect.all(
          [
            files[WS_METHODS.appsWorkspaceWrite](save("one")),
            otherFiles[WS_METHODS.appsWorkspaceWrite](save("two")),
          ],
          { concurrency: 2 },
        );
        expect(outcomes.map((o) => o.status).sort()).toEqual(["conflict", "ok"]);
        const winner = outcomes[0].status === "ok" ? "one" : "two";
        expect(yield* Effect.promise(() => NodeFSP.readFile(filename, "utf8"))).toBe(
          "\uFEFF" + winner,
        );
        expect((yield* files[WS_METHODS.appsWorkspaceWrite](save(winner))).status).toBe("ok");
        expect((yield* set({ ref, version, decision: "view_only" })).status).toBe("ok");
        expect((yield* files[WS_METHODS.appsWorkspaceWrite](save("again"))).status).toBe(
          "stale_grant",
        );
        expect((yield* get()).activationId).toBe(detail.activationId);
        const readonly = yield* access();
        expect(readonly.write).toEqual([]);
        yield* Effect.promise(() => NodeFSP.rm(NodePath.join(work, "index.html")));
        expect(yield* Effect.isFailure(registry.publish(ref))).toBe(true);
        expect((yield* access()).version).toEqual(readonly.version);
        yield* setup(["notes"]);
        yield* registry.publish(ref);
        yield* registry.restore({ ...ref, snapshotId: version.snapshotId });
        const restored = yield* access();
        expect(restored.version.snapshotId).toBe(version.snapshotId);
        expect(restored.version.activationId).not.toBe(detail.activationId);
        expect(restored.write).toEqual([]);
        expect((yield* read({ ref, version, request })).status).toBe("stale_snapshot");
        expect(
          yield* registry.resolveAssetGrant(mount, true, Effect.succeed(client.sessionId)),
        ).toBeUndefined();
        yield* sql`UPDATE bottega_app_file_activations SET state='switching'`;
        const recovered = yield* access();
        expect(recovered.version.activationId).not.toBe(restored.version.activationId);
        expect((yield* access()).version).toEqual(recovered.version);
        yield* registry.remove(ref);
        expect(yield* sql`SELECT * FROM bottega_app_file_grants`).toEqual([]);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.scoped),
);
