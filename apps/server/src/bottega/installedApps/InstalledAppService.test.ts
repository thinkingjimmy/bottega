/**
 * [INPUT]: InstalledAppService, AppDataService, GitHubReleaseFetcher, AssetSigner, host SQLite migrations, and test ZIP bundles.
 * [OUTPUT]: End-to-end server tests for direct release downloads, package and version checks, atomic install/update/rollback, uninstall preserving Space data/hidden tables/retention, and reinstall refusal of tombstoned datasets.
 * [POS]: Integration test suite for Stage 3 InstalledAppService lifecycle.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test uses temporary filesystem directories and deterministic HMAC signing.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { assert, describe, expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as HttpRouter from "effect/http/HttpRouter";
import * as ServerConfig from "../../config.ts";
import * as EnvironmentAuth from "../../auth/EnvironmentAuth.ts";
import { layer as registryLayer } from "../../apps/AppRegistry.ts";
import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as AppAssets from "../../apps/AppAssets.ts";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as AssetSigner from "../../assets/AssetSigner.ts";
import { runMigrations } from "../../persistence/Migrations.ts";
import { make as makeAppDataService, AppDataService } from "../appData/AppDataService.ts";
import { sha256Hex } from "./BundleVerifier.ts";
import { createGitHubReleaseFetcher } from "./GitHubReleaseFetcher.ts";
import {
  InstalledAppService,
  make as makeInstalledAppService,
  type InstalledAppServiceOptions,
} from "./InstalledAppService.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as Schema from "effect/Schema";
import {
  InstalledAppPreviewResult,
  InstalledProjectChangeResult,
  InstalledProjectPage,
} from "@t3tools/contracts/bottega";
import { AuthSessionId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";
import { WorkspaceFiles, workspaceFilesLayer } from "../../apps/WorkspaceFiles.ts";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { CurrentAppClient } from "../../apps/AppClients.ts";
import { ProjectDb, make as makeProjectDb } from "../../projectDb/ProjectDb.ts";
import { ProjectStoreV2, layer as projectStoreLayer } from "../../orchestration-v2/ProjectStore.ts";
import { DEFAULT_OFFICIAL_APP_ALLOWLIST, WRITE_APP_ENTRY } from "./OfficialAppAllowlist.ts";
import { buildTestZip } from "./testZipHelper.ts";

const encodePreview = Schema.encodeSync(InstalledAppPreviewResult);
const encodeProjectChange = Schema.encodeSync(InstalledProjectChangeResult);
const encodeProjectPage = Schema.encodeSync(InstalledProjectPage);
function makeReleaseBundle(options: {
  readonly version: string;
  readonly schemaVersion?: number;
  readonly minClientVersion?: string;
  readonly markerTag?: string;
  readonly bodyLabel?: string;
  readonly png?: Buffer;
}) {
  const manifest = {
    version: 1,
    id: "x-reader",
    name: "X",
    description: "Browse X with searchable local reading history.",
    icon: options.png ? "images/icon.png" : "globe",
    entry: "index.html",
    tables: ["x_history"],
    sdk: "1",
    minClientVersion: options.minClientVersion ?? "0.1.0",
    schemaVersion: options.schemaVersion ?? 1,
    browser: {
      origin: "https://x.com",
      startPath: "/home",
      detailPaths: ["/{handle}/status/{digits}"],
      panelTitle: "Recently viewed",
      observe: {
        paths: ["/home"],
        scope: "main",
        items: ['article[data-testid="tweet"]'],
        allowedLinks: ["/{handle}/status/{digits}"],
        nodeMarkers: [{ tag: options.markerTag ?? "promoted", attr: "id", suffix: "-promoted" }],
        maxSnapshotBytes: 32768,
      },
    },
  };
  const zip = buildTestZip([
    { name: "app.json", content: JSON.stringify(manifest) },
    ...(options.png ? [{ name: manifest.icon, content: options.png }] : []),
    {
      name: "index.html",
      content: `<!doctype html><html><body><h1>${options.bodyLabel ?? options.version}</h1></body></html>`,
    },
  ]);
  return { zip, sha256: sha256Hex(zip), manifest };
}

interface MockReleaseState {
  latestVersion: string;
  releases: Map<string, ReturnType<typeof makeReleaseBundle>>;
}

function createMockGitHubFetch(state: MockReleaseState): typeof fetch {
  return async (input) => {
    const url = String(input);
    const base = "https://github.com/thinkingjimmy/bottega-x/releases/";
    const latest = url === base + "latest/download/checksums.json";
    const version = latest ? state.latestVersion : url.slice(base.length).split("/")[1]?.slice(1);
    const release = version ? state.releases.get(version) : undefined;
    if (!release) return new Response(null, { status: 404 });
    const assetName = `x-reader-v${version}.zip`;
    if (latest || url === base + `download/v${version}/checksums.json`) {
      return Response.json({
        packageId: "x-reader",
        version,
        assetName,
        assetSize: release.zip.length,
        sha256: release.sha256,
        minClientVersion: release.manifest.minClientVersion,
      });
    }
    if (url === base + `download/v${version}/${assetName}`) {
      return new Response(new Uint8Array(release.zip));
    }
    return new Response(null, { status: 404 });
  };
}

function makeTestEnv(
  tempRoot: string,
  state: MockReleaseState,
  overrides: Partial<InstalledAppServiceOptions> = {},
) {
  let clockMs = Date.parse("2026-12-27T12:00:00.000Z");
  const sqliteLayer = NodeSqliteClient.layer({
    filename: NodePath.join(tempRoot, "host.sqlite"),
  });
  const appDataLayer = Layer.effect(
    AppDataService,
    makeAppDataService({
      rootDir: NodePath.join(tempRoot, "app-data"),
      retentionIntervalMs: 60 * 60_000,
      nowMs: () => clockMs,
    }),
  ).pipe(Layer.provide(sqliteLayer));
  const testSignerLayer = Layer.succeed(AssetSigner.AssetSigner, {
    sign: (payload: string) =>
      Effect.sync(() =>
        NodeCrypto.createHmac("sha256", "test-secret").update(payload).digest("base64url"),
      ),
    verify: (payload: string, signature: string) =>
      Effect.sync(
        () =>
          NodeCrypto.createHmac("sha256", "test-secret").update(payload).digest("base64url") ===
          signature,
      ),
  });
  const store = projectStoreLayer.pipe(Layer.provide(sqliteLayer));
  const projectDbLayer = Layer.effect(
    ProjectDb,
    Effect.gen(function* () {
      const projects = yield* ProjectStoreV2;
      return yield* makeProjectDb((id) => projects.get(id).pipe(Effect.orDie));
    }),
  ).pipe(Layer.provide(store));
  const installedLayer = Layer.effect(
    InstalledAppService,
    makeInstalledAppService({
      rootDir: NodePath.join(tempRoot, "installed-apps"),
      releaseFetcher: createGitHubReleaseFetcher({ fetchImpl: createMockGitHubFetch(state) }),
      clientVersion: overrides.clientVersion ?? "0.2.0",
      nowMs: () => clockMs,
      ...overrides,
    }),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        sqliteLayer,
        appDataLayer,
        testSignerLayer,
        store,
        projectDbLayer,
        workspaceFilesLayer,
      ),
    ),
  );
  return {
    layer: Layer.mergeAll(sqliteLayer, appDataLayer, installedLayer, workspaceFilesLayer),
    registry: registryLayer.pipe(
      Layer.provide(Layer.mergeAll(testSignerLayer, store, projectDbLayer)),
    ),
    advanceMs: (ms: number) => {
      clockMs += ms;
    },
  };
}

describe("InstalledAppService", () => {
  it.live("installs one project bundle, isolates approvals and renews activation on rollback", () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "project-install-"))),
        (path) => Effect.promise(() => NodeFSP.rm(path, { recursive: true, force: true })),
      );
      const a = ProjectId.make("a"),
        b = ProjectId.make("b");
      const roots = new Map([
        [a, NodePath.join(tmp, "a")],
        [b, NodePath.join(tmp, "b")],
      ]);
      for (const root of roots.values()) yield* Effect.promise(() => NodeFSP.mkdir(root));
      const entry = {
        ...WRITE_APP_ENTRY,
        packageId: "notebook",
        project: {
          ownerSource: "test:notes",
          writeLimits: [
            {
              operation: "writeText" as const,
              directory: ".",
              direct: false,
              extensions: [".md"],
              maxBytes: 1024 * 1024,
            },
            {
              operation: "createBlob" as const,
              directory: ".",
              direct: false,
              extensions: [".png"],
              maxBytes: 1024 * 1024,
            },
          ],
          functions: [],
          tables: [
            {
              name: "notes",
              primaryKey: "path",
              columns: [{ name: "path", type: "TEXT" as const, nullable: false }],
            },
          ],
        },
      };
      const zip = (version: string) =>
        buildTestZip([
          {
            name: "app.json",
            content: JSON.stringify({
              version: 1,
              id: "notebook",
              name: "Notes",
              description: "Notes",
              entry: "index.html",
              tables: ["notes"],
              sdk: "1",
              schemaVersion: 1,
              supportedClients: ["desktop"],
              projectFiles: { read: ["."], write: [version === "1.0.0" ? "notes" : "."] },
            }),
          },
          {
            name: "base-schema.json",
            content: JSON.stringify({ version: 1, tables: entry.project.tables }),
          },
          { name: "index.html", content: "<p>Notes</p>" },
        ]);
      const env = makeTestEnv(
        tmp,
        { latestVersion: "1.0.0", releases: new Map() },
        {
          allowlist: [entry],
          releaseFetcher: {
            fetchRelease: async (_entry, version = "1.0.0") => ({
              version,
              sha256: sha256Hex(zip(version)),
              assetName: "notes.zip",
              assetSize: zip(version).length,
              repoUrl: "https://example.org",
              releaseTag: "v" + version,
              releaseUrl: "https://example.org",
              releaseNotes: "",
              minClientVersion: "0.1.0",
              observeFingerprint: null,
            }),
            downloadAsset: async (release) => zip(release.version),
          },
        },
      );
      yield* Effect.gen(function* () {
        yield* runMigrations();
        const sql = yield* SqlClient.SqlClient;
        for (const [projectId, root] of roots) {
          yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
              VALUES(${projectId},${String(projectId)},${root},'[]','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`;
        }
        const apps = yield* InstalledAppService;
        const data = yield* AppDataService;
        const desktop = yield* apps.connectClient(
          Effect.succeed("desktop"),
          AuthAdministrativeClientScopes,
          AuthSessionId.make("desktop-session"),
        );
        const web = yield* apps.connectClient(
          Effect.succeed("web"),
          AuthAdministrativeClientScopes,
          AuthSessionId.make("web-session"),
        );
        const asWeb = Effect.provideService(CurrentAppClient, web);
        const packageId = entry.packageId;
        const change = apps.changeProject;
        yield* Effect.gen(function* () {
          const preview = yield* apps.previewInstall({ packageId });
          expect(encodePreview(preview).kind).toBe("project");
          const install = {
            action: "install" as const,
            packageId,
            version: preview.version,
            expectedSha256: preview.sha256,
          };
          expect((yield* change(install).pipe(asWeb, Effect.flip)).code).toBe("unsupported_client");
          const orphan = NodePath.join(
            tmp,
            "installed-apps",
            "project",
            "inst_" + "a".repeat(24),
            "b".repeat(24),
          );
          yield* Effect.promise(async () => {
            await NodeFSP.mkdir(orphan, { recursive: true });
            await NodeFSP.writeFile(NodePath.join(orphan, ".installing"), "");
            await NodeFSP.writeFile(NodePath.join(orphan, "archive.zip"), "partial");
          });
          const first = encodeProjectChange(yield* change(install)).installation!;
          expect(yield* Effect.promise(() => NodeFSP.readdir(NodePath.dirname(orphan)))).toEqual(
            [],
          );
          expect(first.bindings).toEqual([]);
          expect((yield* data.list()).datasets).toEqual([]);
          expect((yield* apps.list().pipe(asWeb)).projectApps).toBeUndefined();
          const { installationId, snapshotId } = first;
          const ref = { installationId, snapshotId };
          const prepare = (projectId: ProjectId) =>
            change({ action: "prepare", ...ref, projectId });
          const abandoned = encodeProjectChange(yield* prepare(a)).pending!;
          yield* change({ action: "cancel", ...ref, ticket: abandoned.ticket });
          expect(
            (yield* Effect.flip(
              change({ action: "confirm", ...ref, ticket: abandoned.ticket, decision: "allow" }),
            )).code,
          ).toBe("installation_changed");
          const ticketA = encodeProjectChange(yield* prepare(a)).pending!.ticket;
          const ticketB = (yield* prepare(b)).pending!.ticket;
          // Reviewing the same release cannot invalidate another project's pending approval.
          expect((yield* change(install)).installationId).toBe(first.installationId);
          expect((yield* apps.list()).projectApps?.[0]?.bindings).toEqual([]);
          const confirm = {
            action: "confirm" as const,
            ...ref,
            ticket: ticketA,
            decision: "allow" as const,
          };
          yield* change(confirm);
          expect((yield* Effect.flip(change(confirm))).code).toBe("installation_changed");
          const bound = (yield* change({ ...confirm, ticket: ticketB, decision: "view" }))
            .installation!;
          expect(bound.bindings.find((item) => item.projectId === a)?.canWrite).toBe(true);
          expect(bound.bindings.find((item) => item.projectId === b)?.canWrite).toBe(false);
          const link = bound.bindings.find((item) => item.projectId === a)!;
          const open = {
            ...ref,
            projectId: a,
            bindingId: link.bindingId,
            activationId: link.activationId,
          };
          expect((yield* apps.openProject(open).pipe(asWeb, Effect.flip)).code).toBe(
            "unsupported_client",
          );
          const page = yield* apps.openProject(open);
          expect(encodeProjectPage(page).storage).toBe("memory");
          const mount = page.entryUrl.split("/").find((segment) => segment.startsWith("~"))!;
          const http = HttpRouter.toWebHandler(
            AppAssets.layer.pipe(
              Layer.provide(Layer.succeed(InstalledAppService, apps)),
              Layer.provide(env.registry),
              Layer.provide(
                EnvironmentAuth.layer.pipe(
                  Layer.provide(ManagedPolicy.layerTest()),
                  Layer.provide(SqlitePersistence.layerMemory),
                  Layer.provide(ServerSecretStore.layer),
                  Layer.provide(ServerEnvironment.layerIdentity),
                ),
              ),
              Layer.provide(NodePlatformCrypto.layer),
              Layer.provideMerge(ServerConfig.layerTest(tmp, { prefix: "test-assets-" })),
              Layer.provideMerge(NodeHttpServer.layerHttpServices),
            ),
            { disableLogger: true },
          );
          yield* Effect.addFinalizer(() => Effect.promise(() => http.dispose()));
          const asset = (path: string, authorized = true) =>
            Effect.promise(() =>
              http.handler(
                new Request("https://test.example" + path, {
                  headers: authorized ? { "X-Bottega-App-Channel": page.desktopChannel! } : {},
                }),
              ),
            );
          expect((yield* asset(page.entryUrl, false)).status).toBe(401);
          const html = yield* asset(page.entryUrl);
          expect(html.status).toBe(200);
          expect(html.headers.get("cache-control")).toContain("no-store");
          expect(html.headers.get("content-security-policy")).toContain(
            "frame-ancestors bottega://app",
          );
          const runtimePath = "/api/app-runtime/1/" + mount + "/sdk.js";
          expect(yield* Effect.promise(() => html.text())).toContain(runtimePath);
          const sdk = yield* asset(runtimePath);
          expect(sdk.status).toBe(200);
          expect(sdk.headers.get("cache-control")).toContain("no-store");
          expect(yield* Effect.promise(() => sdk.text())).toContain("db.records");
          expect(yield* apps.resolveAssetGrant(mount)).toBeUndefined();
          expect(page.desktopChannel).toHaveLength(43);
          expect(page.entryUrl).not.toContain(page.desktopChannel);
          expect(
            yield* apps.resolveAssetGrant(
              mount,
              false,
              Effect.succeed("channel:" + page.desktopChannel),
            ),
          ).toBeDefined();
          expect(
            yield* apps.resolveAssetGrant(mount, false, Effect.succeed("channel:wrong")),
          ).toBeUndefined();
          expect(
            yield* apps.resolveAssetGrant(mount, false, Effect.succeed(web.sessionId)),
          ).toBeUndefined();
          const grant = yield* apps.resolveAssetGrant(
            mount,
            false,
            Effect.succeed(desktop.sessionId),
          );
          expect(grant?.restriction?.ancestor).toBe("bottega://app");
          expect(yield* apps.file(installationId, snapshotId, "index.html")).toBeUndefined();
          expect((yield* apps.file(installationId, snapshotId, "index.html", grant))?.isEntry).toBe(
            true,
          );
          const request = {
            table: "notes",
            operation: "put" as const,
            args: { key: "notes/a.md", expectedRevision: null, values: {} },
          };
          const second = bound.bindings.find((item) => item.projectId === b)!;
          const view = {
            ...ref,
            projectId: b,
            bindingId: second.bindingId,
            activationId: second.activationId,
          };
          expect((yield* apps.openProject(view)).canWrite).toBe(false);
          const workspace = yield* WorkspaceFiles;
          const files = workspace.handlers(desktop, (target) =>
            target.kind === "installedProject"
              ? apps.workspaceAuthority(target)
              : Effect.fail({ status: "permission_denied" }),
          );
          const fileRef = (target: typeof open) => ({
            kind: "installedProject" as const,
            projectId: target.projectId,
            installationId,
            bindingId: target.bindingId,
          });
          const access = files[WS_METHODS.appsGetProjectFileAccess];
          const readFile = files[WS_METHODS.appsWorkspaceRead],
            write = files[WS_METHODS.appsWorkspaceWrite];
          const path = "notes/demo.md";
          const docs = [];
          for (const target of [open, view]) {
            const root = roots.get(target.projectId)!;
            yield* Effect.promise(async () => {
              await NodeFSP.mkdir(NodePath.join(root, "notes"));
              await NodeFSP.writeFile(NodePath.join(root, path), target.projectId);
            });
            const ref = fileRef(target);
            const response = yield* access(ref);
            if (response.status !== "ok") throw new Error(response.status);
            const doc = { ref, version: response.access.version };
            const loaded = yield* readFile({ ...doc, request: { operation: "readText", path } });
            if (!("text" in loaded)) throw new Error(loaded.status);
            expect(loaded.text).toBe(target.projectId);
            docs.push(doc);
            const saved = yield* write({
              ...doc,
              request: {
                operation: "writeText",
                path,
                expectedRevision: loaded.revision,
                text: "only a",
              },
            });
            expect(saved.status).toBe(target === open ? "ok" : "permission_denied");
            expect(
              yield* Effect.promise(() => NodeFSP.readFile(NodePath.join(root, path), "utf8")),
            ).toBe(target === open ? "only a" : "b");
          }
          const docA = docs[0]!;
          expect(
            (yield* readFile({
              ...docA,
              ref: { ...docA.ref, projectId: b },
              request: { operation: "readText", path },
            })).status,
          ).toBe("stale_snapshot");
          const update = files[WS_METHODS.appsSetProjectFileAccess];
          const restricted = yield* update({ ...docA, decision: "view_only" });
          if (restricted.status !== "ok") throw new Error(restricted.status);
          expect(restricted.access.version.activationId).toBe(link.activationId);
          expect(
            (yield* readFile({ ...docA, request: { operation: "readText", path } })).status,
          ).toBe("stale_grant");
          expect((yield* update({ ...docA, decision: "allow_writes" })).status).toBe("stale_grant");
          expect(
            (yield* update({
              ...docA,
              version: restricted.access.version,
              decision: "allow_writes",
            })).status,
          ).toBe("ok");
          expect((yield* apps.records({ ref: view, request }).pipe(Effect.flip)).code).toBe(
            "unsupported_client",
          );
          expect((yield* apps.records({ ref: open, request }).pipe(asWeb, Effect.flip)).code).toBe(
            "unsupported_client",
          );
          expect(
            (yield* apps.records({
              ref: open,
              request: { table: "notes", operation: "page", args: {} },
            })).storage,
          ).toBe("memory");
          const firstEvent = yield* apps
            .recordsSubscribe({ ref: open, tables: [] })
            .pipe(Stream.runHead, Effect.forkChild({ startImmediately: true }));
          expect((yield* apps.openProject(open)).storage).toBe("memory");
          const saved = yield* apps.records({ ref: open, request });
          expect(yield* Fiber.join(firstEvent)).toMatchObject({
            value: { tables: ["notes"], schemaChanged: true },
          });
          const lastEvent = yield* apps
            .recordsSubscribe({ ref: open, tables: ["notes"] })
            .pipe(Stream.runHead, Effect.forkChild({ startImmediately: true }));
          expect(saved.records[0]?.key).toBe("notes/a.md");
          expect((yield* apps.records({ ref: open, request }).pipe(Effect.flip)).code).toBe(
            "conflict",
          );
          expect((yield* apps.openProject(open)).storage).toBe("project");
          const next = {
            ...install,
            version: "1.1.0-beta.10",
            previous: ref,
            expectedSha256: sha256Hex(zip("1.1.0-beta.10")),
          };
          yield* sql`UPDATE bottega_project_snapshots SET schema_version=2 WHERE snapshot_id=${snapshotId}`;
          expect((yield* Effect.flip(change(next))).code).toBe("schema_incompatible");
          expect((yield* apps.list()).projectApps?.[0]?.snapshotId).toBe(snapshotId);
          yield* sql`UPDATE bottega_project_snapshots SET schema_version=1 WHERE snapshot_id=${snapshotId}`;
          const updated = (yield* change(next)).installation!;
          const older = yield* apps.previewInstall({ packageId, version: "1.1.0-beta.2" });
          expect(older.projectInstall?.isDowngrade).toBe(true);
          expect((yield* Fiber.join(lastEvent))._tag).toBe("None");
          expect((yield* asset(runtimePath)).status).toBe(401);
          expect((yield* asset(page.entryUrl)).status).toBe(401);
          expect(updated.bindings.find((item) => item.projectId === b)).toMatchObject({
            canWrite: false,
            pendingWrite: [],
          });
          const updating = updated.bindings.find((item) => item.projectId === a)!;
          expect(
            (yield* Effect.flip(
              apps.openProject({
                ...open,
                snapshotId: updated.snapshotId,
                activationId: updating.activationId,
              }),
            )).code,
          ).toBe("installation_changed");
          expect(
            yield* apps.resolveAssetGrant(mount, false, Effect.succeed(desktop.sessionId)),
          ).toBeUndefined();
          const nextRef = { installationId, snapshotId: updated.snapshotId };
          const ticket = (yield* change({ action: "prepare", projectId: a, ...nextRef })).pending!;
          expect(ticket.write).toEqual([
            { directory: ".", effect: "include" },
            { directory: "notes", effect: "exclude" },
          ]);
          expect(ticket.currentWrite).toEqual([{ directory: "notes", effect: "include" }]);
          const kept = (yield* change({
            ...confirm,
            ...nextRef,
            ticket: ticket.ticket,
            decision: "decline",
          })).installation!;
          expect(kept.bindings.find((item) => item.projectId === a)).toMatchObject({
            canWrite: true,
            pendingWrite: [],
          });
          const restored = (yield* change({
            ...nextRef,
            action: "rollback",
            targetSnapshotId: snapshotId,
          })).installation!;
          expect(restored.bindings.find((item) => item.projectId === b)).toMatchObject({
            canWrite: false,
            pendingWrite: [],
          });
          expect(restored.bindings[0]?.activationId).not.toBe(bound.bindings[0]?.activationId);
          expect(
            yield* apps.resolveAssetGrant(mount, false, Effect.succeed(desktop.sessionId)),
          ).toBeUndefined();
          expect((yield* Effect.flip(apps.openProject(open))).code).toBe("installation_changed");
          expect((yield* apps.records({ ref: open, request }).pipe(Effect.flip)).code).toBe(
            "installation_changed",
          );
          const old = restored.bindings.find((item) => item.projectId === a)!;
          expect(
            (yield* readFile({ ...docA, request: { operation: "readText", path } })).status,
          ).toBe("stale_snapshot");
          const active = { ...open, activationId: old.activationId };
          const read = { table: "notes", operation: "get" as const, args: { key: "notes/a.md" } };
          expect(yield* apps.records({ ref: active, request: read })).toEqual(saved);
          const current = yield* access(docA.ref);
          if (current.status !== "ok") throw new Error(current.status);
          const upload = yield* write({
            ref: docA.ref,
            version: current.access.version,
            request: {
              operation: "createBlob",
              path: "notes/image.png",
              size: 8,
              mime: "image/png",
            },
          });
          expect(upload.status).toBe("ok");
          const staging = () =>
            Effect.promise(() => NodeFSP.readdir(NodePath.join(roots.get(a)!, ".bottega/files")));
          expect(yield* staging()).toHaveLength(1);
          const after = (yield* change({ ...ref, action: "unbind", bindingId: old.bindingId }))
            .installation!;
          expect(after.bindings.map((item) => item.projectId)).toEqual([b]);
          expect(yield* staging()).toEqual([]);
          expect((yield* access(docA.ref)).status).toBe("stale_snapshot");
          expect((yield* access(docs[1]!.ref)).status).toBe("ok");
          expect((yield* apps.records({ ref: active, request: read }).pipe(Effect.flip)).code).toBe(
            "installation_changed",
          );
          const stale = (yield* prepare(a)).pending!;
          const fresh = (yield* prepare(a)).pending!;
          const again = (yield* change({
            ...confirm,
            ticket: fresh.ticket,
          })).installation!.bindings.find((item) => item.projectId === a)!;
          expect(again.bindingId).not.toBe(old.bindingId);
          expect(
            yield* apps.records({
              ref: { ...open, bindingId: again.bindingId, activationId: again.activationId },
              request: read,
            }),
          ).toEqual(saved);
          yield* change({ ...ref, action: "unbind", bindingId: again.bindingId });
          expect((yield* Effect.flip(change({ ...confirm, ticket: stale.ticket }))).code).toBe(
            "installation_changed",
          );
          const pending = (yield* prepare(a)).pending!;
          const moved = NodePath.join(tmp, "moved");
          yield* Effect.promise(() => NodeFSP.mkdir(moved));
          yield* sql`UPDATE projection_projects SET workspace_root=${moved} WHERE project_id=${a}`;
          expect((yield* Effect.flip(change({ ...confirm, ticket: pending.ticket }))).code).toBe(
            "installation_changed",
          );
          yield* change({ ...ref, action: "uninstall" });
          expect((yield* apps.list()).projectApps).toBeUndefined();
          expect(yield* Effect.promise(() => NodeFSP.readdir(NodePath.join(tmp, "a")))).toContain(
            ".bottega",
          );
          expect(yield* Effect.promise(() => NodeFSP.readdir(NodePath.join(tmp, "b")))).toEqual([
            "notes",
          ]);
        }).pipe(Effect.provideService(CurrentAppClient, desktop));
      }).pipe(Effect.provide(env.layer));
    }).pipe(Effect.scoped),
  );
  it("uses the public release files when GitHub API quota is exhausted and pins the previewed version", async () => {
    const entry = DEFAULT_OFFICIAL_APP_ALLOWLIST[0]!;
    const root = `https://github.com/${entry.repo}/releases`;
    const bundle = makeReleaseBundle({ version: "1.2.3" });
    const checksums = {
      packageId: entry.packageId,
      version: "1.2.3",
      assetName: "x-reader-v1.2.3.zip",
      assetSize: bundle.zip.length,
      sha256: bundle.sha256,
      minClientVersion: "0.1.0",
    };
    const calls: string[] = [];
    let location = `${root}/download/v1.2.3/checksums.json`;
    const fetcher = createGitHubReleaseFetcher({
      fetchImpl: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === `${root}/latest/download/checksums.json`)
          return Response.redirect(location, 302);
        if (url === `${root}/download/v1.2.3/checksums.json`) return Response.json(checksums);
        if (url === `${root}/download/v1.2.3/${checksums.assetName}`) {
          return new Response(new Uint8Array(bundle.zip));
        }
        return new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } });
      },
    });
    const preview = await fetcher.fetchRelease(entry);
    location = `${root}/download/v1.2.4/checksums.json`;
    const pinned = await fetcher.fetchRelease(entry, preview.version);
    const zip = await fetcher.downloadAsset(pinned, entry.maxArchiveBytes);
    expect(sha256Hex(zip)).toBe(preview.sha256);
    expect(calls.every((url) => url.startsWith(root))).toBe(true);
    location = "https://example.org/checksums.json";
    await expect(fetcher.fetchRelease(entry)).rejects.toMatchObject({ code: "network_error" });
    expect(calls).not.toContain(location);

    checksums.version = "1.2.4";
    checksums.assetName = "x-reader-v1.2.4.zip";
    await expect(fetcher.fetchRelease(entry, "1.2.3")).rejects.toMatchObject({
      code: "bundle_invalid",
    });
  });

  it.effect("rejects unknown Apps and changed archives without creating an installation", () =>
    Effect.gen(function* () {
      const tempRoot = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-sec-")),
      );
      const v1 = makeReleaseBundle({ version: "1.0.0" });
      const state: MockReleaseState = {
        latestVersion: "1.0.0",
        releases: new Map([["1.0.0", v1]]),
      };
      const env = makeTestEnv(tempRoot, state);

      yield* Effect.gen(function* () {
        yield* runMigrations();
        const installed = yield* InstalledAppService;

        const badPkg = yield* Effect.flip(installed.previewInstall({ packageId: "random-repo" }));
        assert.strictEqual(badPkg.code, "not_in_allowlist");
        const desktopOnly = yield* Effect.flip(
          installed.previewInstall({ packageId: "zhuanxie", version: "0.2.1" }),
        );
        assert.strictEqual(desktopOnly.code, "unsupported_client");

        const preview = yield* installed.previewInstall({ packageId: "x-reader" });
        const swapped = makeReleaseBundle({ version: preview.version, bodyLabel: "other" });
        state.releases.set(preview.version, { ...swapped, sha256: preview.sha256 });
        const corrupt = yield* Effect.flip(
          installed.install({
            packageId: "x-reader",
            version: preview.version,
            expectedSha256: preview.sha256,
          }),
        );
        assert.strictEqual(corrupt.code, "checksum_mismatch");

        // The manifest changes but the archive still matches the digest the user approved.
        state.releases.set(preview.version, { ...v1, sha256: swapped.sha256 });
        const drift = yield* Effect.flip(
          installed.install({
            packageId: "x-reader",
            version: preview.version,
            expectedSha256: preview.sha256,
          }),
        );
        assert.strictEqual(drift.code, "checksum_mismatch");
        assert.deepStrictEqual((yield* installed.list()).apps, []);
      }).pipe(
        Effect.provide(env.layer),
        Effect.ensuring(
          Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
        ),
      );
    }),
  );

  it.effect(
    "installs, updates while preserving history, rolls back safely, uninstalls while keeping Space data & retention, and blocks adopting tombstoned datasets",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-life-")),
        );
        const v1 = makeReleaseBundle({ version: "1.0.0", schemaVersion: 1, bodyLabel: "v1" });
        const png = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        );
        const v2 = makeReleaseBundle({ version: "1.1.0", schemaVersion: 1, bodyLabel: "v2", png });
        const v3 = makeReleaseBundle({ version: "2.0.0", schemaVersion: 2, bodyLabel: "v3" });
        const state: MockReleaseState = {
          latestVersion: "1.0.0",
          releases: new Map([
            ["1.0.0", v1],
            ["1.1.0", v2],
            ["2.0.0", v3],
          ]),
        };
        const env = makeTestEnv(tempRoot, state);

        yield* Effect.gen(function* () {
          yield* runMigrations();
          const installed = yield* InstalledAppService;
          const appData = yield* AppDataService;

          // Preview v1 does not install or create datasets
          const preview1 = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.strictEqual(preview1.version, "1.0.0");
          assert.strictEqual(preview1.browserOrigin, "https://x.com");
          assert.deepStrictEqual((yield* appData.list()).datasets, []);

          // Install v1
          const detail1 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview1.sha256,
          });
          assert.strictEqual(detail1.version, "1.0.0");
          assert.strictEqual(preview1.icon, "brand-x");
          assert.strictEqual(detail1.icon, preview1.icon);
          assert.include(
            detail1.entryUrl,
            `/api/installed-apps/${detail1.installationId}/${detail1.snapshotId}/~`,
          );
          const mount1 = detail1.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          const grant1 = yield* installed.resolveAssetGrant(mount1);
          assert.isDefined(grant1);
          const entryAsset = yield* installed.file(
            detail1.installationId,
            detail1.snapshotId,
            "index.html",
          );
          assert.strictEqual(entryAsset?.isEntry, true);

          // Populate isolated dataset with tables, hidden helper table, data row, and retention policy
          yield* appData.migrate({
            dataId: detail1.dataId,
            name: "001_init",
            source: "app:x-reader",
            tables: [
              { name: "x_history", description: "X reading history" },
              { name: "x_views", description: "Per-view timestamps" },
              { name: "x_history_state", description: "Retention state" },
            ],
            sql: `
              CREATE TABLE x_history (post_id TEXT PRIMARY KEY, body TEXT, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, view_count INTEGER NOT NULL DEFAULT 1);
              CREATE TABLE x_views (event_id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES x_history(post_id) ON DELETE CASCADE, seen_at TEXT NOT NULL);
              CREATE TABLE x_history_state (id INTEGER PRIMARY KEY CHECK (id = 1), keep_days INTEGER, max_posts INTEGER, retention_cutoff_at TEXT);
              INSERT INTO x_history_state (id) VALUES (1);
            `,
          });
          yield* appData.setTableVisibility({
            dataId: detail1.dataId,
            table: "x_views",
            hidden: true,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_history (post_id, body, first_seen_at, last_seen_at, view_count) VALUES ('100', 'Old post', '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:00.000Z', 1)`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('ev-1', '100', '2026-12-20T10:00:00.000Z')`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_history (post_id, body, first_seen_at, last_seen_at, view_count) VALUES ('101', 'Fresh post', '2026-12-27T11:00:00.000Z', '2026-12-27T11:00:00.000Z', 1)`,
          });
          yield* appData.exec({
            dataId: detail1.dataId,
            source: "app",
            sql: `INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('ev-2', '101', '2026-12-27T11:00:00.000Z')`,
          });
          const retentionPolicy = {
            table: "x_history",
            keyColumn: "post_id",
            timeColumn: "last_seen_at",
            eventsTable: "x_views",
            eventsKeyColumn: "post_id",
            eventsTimeColumn: "seen_at",
            summaryColumns: {
              firstSeenColumn: "first_seen_at",
              lastSeenColumn: "last_seen_at",
              countColumn: "view_count",
            },
            timeZone: "UTC",
            keepDays: 3,
            maxRows: null,
            cutoffSync: {
              stateTable: "x_history_state",
              keepDaysColumn: "keep_days",
              maxRowsColumn: "max_posts",
              cutoffColumn: "retention_cutoff_at",
            },
          } as const;
          const retentionPreview = yield* appData.previewRetentionPolicy({
            dataId: detail1.dataId,
            policy: retentionPolicy,
          });
          yield* appData.applyRetentionPolicy({
            dataId: detail1.dataId,
            policy: retentionPolicy,
            expectedDataVersion: retentionPreview.dataVersion,
            expectedDayKey: retentionPreview.dayKey,
            source: "user",
          });

          // Pin to sidebar
          const pinned = yield* installed.pin({
            installationId: detail1.installationId,
            pinned: true,
          });
          assert.strictEqual(pinned.pinned, true);

          // Manual checkUpdate detects v1.1.0, update preserves dataId, pinned, and rows
          state.latestVersion = "1.1.0";
          const updatePreview = yield* installed.checkUpdate({
            installationId: detail1.installationId,
          });
          assert.strictEqual(updatePreview.version, "1.1.0");
          assert.strictEqual(updatePreview.alreadyInstalled?.isSameVersion, false);

          const detail2 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: updatePreview.sha256,
          });
          assert.strictEqual(detail2.installationId, detail1.installationId);
          assert.strictEqual(detail2.dataId, detail1.dataId);
          assert.strictEqual(detail2.pinned, true);
          assert.strictEqual(detail2.version, "1.1.0");
          assert.strictEqual(detail2.snapshots.length, 2);
          assert.strictEqual(detail2.icon, `data:image/png;base64,${png.toString("base64")}`);
          assert.strictEqual((yield* installed.list()).apps[0]?.icon, detail2.icon);

          // Rollback to v1.0.0 succeeds (same schemaVersion 1)
          const rolledBack = yield* installed.rollback({
            installationId: detail2.installationId,
            snapshotId: detail1.snapshotId,
          });
          assert.strictEqual(rolledBack.version, "1.0.0");
          assert.strictEqual(rolledBack.icon, preview1.icon);

          // Upgrade to v2.0.0 (schemaVersion 2), then rollback to schemaVersion 1 is blocked
          state.latestVersion = "2.0.0";
          const preview3 = yield* installed.checkUpdate({ installationId: detail2.installationId });
          const detail3 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview3.sha256,
          });
          assert.strictEqual(detail3.version, "2.0.0");
          const badRollback = yield* Effect.flip(
            installed.rollback({
              installationId: detail3.installationId,
              snapshotId: detail1.snapshotId,
            }),
          );
          assert.strictEqual(badRollback.code, "schema_incompatible");

          // Uninstall revokes asset grants & removes snapshot files, but preserves Space data, hidden tables, and retention!
          const uninstallRes = yield* installed.uninstall({
            installationId: detail3.installationId,
          });
          assert.strictEqual(uninstallRes.preservedDataId, detail1.dataId);
          assert.deepStrictEqual((yield* installed.list()).apps, []);
          assert.isUndefined(yield* installed.resolveAssetGrant(mount1));

          // Space data still readable with hidden table metadata intact
          const tablesAfterUninstall = yield* appData.tables({ dataId: detail1.dataId });
          const viewsTable = tablesAfterUninstall.find((t) => t.name === "x_views");
          assert.strictEqual(viewsTable?.hidden, true);
          const rowsAfterUninstall = yield* appData.query({
            dataId: detail1.dataId,
            sql: "SELECT post_id FROM x_history ORDER BY post_id",
          });
          assert.deepStrictEqual(rowsAfterUninstall.rows, [{ post_id: "101" }]);

          // Advance clock 5 days after uninstall -> retention sweep STILL expires the old post!
          env.advanceMs(5 * 24 * 60 * 60_000);
          yield* appData.enforceRetentionSweep();
          const rowsAfterSweep = yield* appData.query({
            dataId: detail1.dataId,
            sql: "SELECT post_id FROM x_history",
          });
          assert.deepStrictEqual(rowsAfterSweep.rows, []);

          // Reinstall preview offers the preserved active dataset
          const reinstallPreview = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.strictEqual(reinstallPreview.existingDataCandidates.length, 1);
          assert.strictEqual(reinstallPreview.existingDataCandidates[0]?.dataId, detail1.dataId);

          // Permanently delete the dataset via appData.delete -> tombstoned dataId MUST NOT be offered or adoptable!
          yield* appData.delete({ dataId: detail1.dataId });
          const afterDeletePreview = yield* installed.previewInstall({ packageId: "x-reader" });
          assert.deepStrictEqual(afterDeletePreview.existingDataCandidates, []);
          const adoptDeleted = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              expectedSha256: afterDeletePreview.sha256,
              dataId: detail1.dataId,
            }),
          );
          assert.strictEqual(adoptDeleted.code, "data_unavailable");

          // Creating a mismatched package's dataset and trying to adopt it is also refused
          const otherDataset = yield* appData.create({
            appId: "other-app",
            name: "Other",
            description: "",
          });
          const adoptWrongPkg = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              expectedSha256: afterDeletePreview.sha256,
              dataId: otherDataset.dataId,
            }),
          );
          assert.strictEqual(adoptWrongPkg.code, "data_unavailable");
        }).pipe(
          Effect.provide(env.layer),
          Effect.ensuring(
            Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
          ),
        );
      }),
  );

  it.effect(
    "enforces dataset deletion invalidation, persisted schema floor across uninstall/reinstall, stale install expectations, and idempotent snapshot reuse (F13, F14, F15, F16)",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-inst-hardening-")),
        );
        const v1 = makeReleaseBundle({ version: "1.0.0", schemaVersion: 1, bodyLabel: "v1" });
        const v2 = makeReleaseBundle({ version: "2.0.0", schemaVersion: 2, bodyLabel: "v2" });
        const state: MockReleaseState = {
          latestVersion: "1.0.0",
          releases: new Map([
            ["1.0.0", v1],
            ["2.0.0", v2],
          ]),
        };
        const env = makeTestEnv(tempRoot, state);

        yield* Effect.gen(function* () {
          yield* runMigrations();
          const installed = yield* InstalledAppService;
          const appData = yield* AppDataService;

          // 1. Install v1, upgrade to v2 (schemaVersion 2) -> dataset records schema floor 2.
          const preview1 = yield* installed.previewInstall({ packageId: "x-reader" });
          const inst1 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview1.sha256,
          });
          state.latestVersion = "2.0.0";
          const preview2 = yield* installed.previewInstall({ packageId: "x-reader" });
          const inst2 = yield* installed.install({
            packageId: "x-reader",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst1.installationId,
            expectedSnapshotId: inst1.snapshotId,
          });
          assert.strictEqual(inst2.version, "2.0.0");

          // F15: Stale expectedSnapshotId fails with installation_changed without mutating the installation.
          const staleExpectation = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst1.installationId,
              expectedSnapshotId: inst1.snapshotId,
            }),
          );
          assert.strictEqual(staleExpectation.code, "installation_changed");

          // F16: Reinstalling the exact same immutable snapshot succeeds without clobbering active files.
          const sameSnapReinstall = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst2.installationId,
            expectedSnapshotId: inst2.snapshotId,
          });
          assert.strictEqual(sameSnapReinstall.snapshotId, inst2.snapshotId);
          const entryStillPresent = yield* installed.file(
            sameSnapReinstall.installationId,
            sameSnapReinstall.snapshotId,
            "index.html",
          );
          assert.isDefined(entryStillPresent);

          // F14: Uninstall deletes snapshots, then reinstalling older v1.0.0 (schemaVersion 1) against the retained dataset MUST fail with schema_incompatible!
          const { preservedDataId } = yield* installed.uninstall({
            installationId: inst2.installationId,
          });
          const downgradeReinstall = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "1.0.0",
              expectedSha256: preview1.sha256,
              dataId: preservedDataId,
            }),
          );
          assert.strictEqual(downgradeReinstall.code, "schema_incompatible");

          // F15: Confirming an update with the old installationId after uninstall MUST fail with installation_changed (never recreate silently).
          const ghostUpdate = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst2.installationId,
              expectedSnapshotId: inst2.snapshotId,
            }),
          );
          assert.strictEqual(ghostUpdate.code, "installation_changed");
          assert.deepStrictEqual((yield* installed.list()).apps, []);

          // Reinstall v2 cleanly against the preserved dataset, then delete the dataset from Space while installed (F13).
          const inst3 = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            dataId: preservedDataId,
          });
          const mountBeforeDelete = inst3.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          assert.isDefined(yield* installed.resolveAssetGrant(mountBeforeDelete));

          yield* appData.delete({ dataId: preservedDataId });

          // Asset grant must be invalidated and installation marked dataUnavailable.
          assert.isUndefined(yield* installed.resolveAssetGrant(mountBeforeDelete));
          const listedAfterDelete = yield* installed.list();
          assert.strictEqual(listedAfterDelete.apps[0]?.dataUnavailable, true);
          const detailAfterDelete = yield* installed.get({
            installationId: inst3.installationId,
          });
          assert.strictEqual(detailAfterDelete.dataUnavailable, true);

          // Updating without explicitly choosing a replacement dataset must fail with data_unavailable.
          const staleReuse = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectedInstallationId: inst3.installationId,
              expectedSnapshotId: inst3.snapshotId,
            }),
          );
          assert.strictEqual(staleReuse.code, "data_unavailable");

          // Explicitly opting into createNewData repairs the binding and clears dataUnavailable.
          const repaired = yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: inst3.installationId,
            expectedSnapshotId: inst3.snapshotId,
            expectedDataId: preservedDataId,
            createNewData: true,
          });
          assert.notStrictEqual(repaired.dataId, preservedDataId);
          assert.strictEqual(repaired.dataUnavailable, undefined);
          // F13: Unexpired grant issued for the deleted dataset MUST stay invalid even after replacement!
          assert.isUndefined(yield* installed.resolveAssetGrant(mountBeforeDelete));
          const repairedMount = repaired.entryUrl.split("/").find((seg) => seg.startsWith("~"))!;
          assert.isDefined(yield* installed.resolveAssetGrant(repairedMount));

          // F15: Stale first-install confirmation (expectNotInstalled: true) fails when already installed.
          const staleFirstInstall = yield* Effect.flip(
            installed.install({
              packageId: "x-reader",
              version: "2.0.0",
              expectedSha256: preview2.sha256,
              expectNotInstalled: true,
            }),
          );
          assert.strictEqual(staleFirstInstall.code, "installation_changed");

          // F27: Corrupting an existing snapshot file on disk triggers atomic verification & repair on reinstall.
          const corruptEntryPath = NodePath.join(
            tempRoot,
            "installed-apps",
            repaired.installationId,
            repaired.snapshotId,
            "index.html",
          );
          yield* Effect.promise(() => NodeFSP.writeFile(corruptEntryPath, "CORRUPTED"));
          yield* installed.install({
            packageId: "x-reader",
            version: "2.0.0",
            expectedSha256: preview2.sha256,
            expectedInstallationId: repaired.installationId,
            expectedSnapshotId: repaired.snapshotId,
            expectedDataId: repaired.dataId,
          });
          const restoredHtml = yield* Effect.promise(() =>
            NodeFSP.readFile(corruptEntryPath, "utf8"),
          );
          assert.include(restoredHtml, "<h1>v2</h1>");
        }).pipe(
          Effect.provide(env.layer),
          Effect.ensuring(
            Effect.promise(() => NodeFSP.rm(tempRoot, { recursive: true, force: true })),
          ),
        );
      }),
  );
});
