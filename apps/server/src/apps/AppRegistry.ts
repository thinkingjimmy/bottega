/**
 * [INPUT]: ProjectStore, built-in builds, published snapshots, the host clock, and the asset signer.
 * [OUTPUT]: App discovery, working-folder and version operations, bucketed renewable signed resources, and changes.
 * [POS]: Scope and lifecycle for published Apps shared by the HTTP and WebSocket routes.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- File watches are owned by the AppRegistry scope.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_ROUTE_PREFIX,
  APP_ASSET_GRANT_TTL_MS,
  APP_FILE_ROUTE_PREFIX,
  APP_RUNTIME_VERSION,
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  AppCreate,
  AppDetail,
  AppGetInput,
  AppId,
  AppRef,
  AppRestore,
  type AppChanged,
  type AppFilePutInput,
  type AppListInput,
  type AppMigrationWarningInput,
  type AppPinInput,
  type AppReportInput,
  type AppSummary,
} from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Cache from "effect/Cache";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import { readAppIcon } from "./AppIcon.ts";
import { publishedWorkspace } from "./PublishedWorkspace.ts";
import { denied, stale, describe, type WorkspaceAuthority } from "./WorkspacePermissions.ts";
import type { InstalledAppService } from "../bottega/installedApps/InstalledAppService.ts";
import { WorkspaceFiles, workspaceFilesLayer } from "./WorkspaceFiles.ts";
import * as AssetSigner from "../assets/AssetSigner.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../auth/utils.ts";
// bottega: Block App writes while a project move is active or completed while keeping read-only listing/assets available.
import { ProjectMoveFence } from "../bottega/projectMove/ProjectMoveFence.ts";
import { ProjectStoreV2, type ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import { ServerConfig } from "../config.ts";
import { ProjectDb } from "../projectDb/ProjectDb.ts";
import { baseIndexName, readBaseIndex } from "../projectDb/tableIndex/BaseTableIndex.ts";
import { ensureProjectFolder } from "../projectDb/ProjectFolder.ts";
import type { CommittedMigration } from "../projectDb/worker/Migrator.ts";
import { nameKey } from "../projectDb/worker/SqlPolicy.ts";
import {
  CurrentAppClient,
  type AppClient,
  currentAppSurface,
  makeAppClients,
  RestrictedMount,
  supportsClient,
} from "./AppClients.ts";
import { makeAppErrors } from "./AppErrors.ts";
import { putAttachment, putAttachmentFromProjectFile, readAttachment } from "./AppFiles.ts";
import { appDirectory, appError, appFile, mapAppError } from "./AppPaths.ts";
import * as Versions from "./AppVersions.ts";
import * as BuiltIn from "./builtIn/assets.ts";

const isAppId = Schema.is(AppId);
const APP_ASSET_GRANT_BUCKET_MS = 30 * 60 * 1_000;

/**
 * Quantizes App asset grant expiry into fixed buckets strictly bounded by
 * `APP_ASSET_GRANT_TTL_MS` (30–60 minutes remaining), so repeated `apps.get` calls in the same
 * window reuse identical signed URLs and hit the browser's private HTTP cache.
 */
export function appAssetGrantExpiresAt(nowMs: number): number {
  return (Math.floor(nowMs / APP_ASSET_GRANT_BUCKET_MS) + 2) * APP_ASSET_GRANT_BUCKET_MS;
}

const io = <A>(read: () => Promise<A>) => Effect.tryPromise({ try: read, catch: mapAppError });
const AssetGrant = Schema.Struct({
  ...AppRef.fields,
  activationId: Schema.optionalKey(Schema.String),
  restriction: Schema.optionalKey(RestrictedMount),
  embedOrigin: AppGetInput.fields.embedOrigin,
  snapshotId: AppDetail.fields.snapshotId,
  expiresAt: Schema.Number,
});
const AssetGrantJson = Schema.fromJsonString(AssetGrant);
const encodeAssetGrant = Schema.encodeEffect(AssetGrantJson);
const decodeAssetGrant = Schema.decodeUnknownOption(AssetGrantJson);
const assetPayload = (encoded: string) => `bottega-app-assets.v2.${encoded}`;
type PublishedApp = NonNullable<Awaited<ReturnType<typeof Versions.readCurrent>>>;
type RegisteredApp = PublishedApp | (BuiltIn.BuiltInApp & { pinned: boolean });

async function toSummary(project: ProjectRow, app: RegisteredApp): Promise<AppSummary> {
  const { id: appId, name, description, icon = "app-window" } = app.manifest;
  return {
    projectId: project.projectId,
    ...(app.manifest.supportedClients ? { supportedClients: app.manifest.supportedClients } : {}),
    projectName: project.title,
    appId,
    name,
    description,
    icon: await readAppIcon(app.directory, icon),
    pinned: app.pinned,
    ...(app.manifest.projectFiles ? { hasProjectFiles: true } : {}),
    builtIn: "builtIn" in app,
  };
}

const make = Effect.gen(function* () {
  const projects = yield* ProjectStoreV2;
  const db = yield* ProjectDb;
  const signer = yield* AssetSigner.AssetSigner;
  const projectMoveFence = Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const guardWrite = <A>(
    projectId: ProjectId,
    effect: Effect.Effect<A, ReturnType<typeof appError>>,
  ): Effect.Effect<A, ReturnType<typeof appError>> =>
    projectMoveFence === undefined
      ? effect
      : projectMoveFence
          .trackWrite(projectId, effect)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "AppRuntimeError" ? error : appError(error.message),
            ),
          );
  const { staticDir, devUrl } = yield* ServerConfig;
  const clients = makeAppClients(devUrl);
  const workspaceFiles = yield* WorkspaceFiles;
  yield* projects.list().pipe(
    Effect.flatMap((rows) =>
      Effect.forEach(
        rows.filter((p) => !p.deletedAt && !p.archivedAt),
        (p) => workspaceFiles.sweep(p.workspaceRoot),
        { concurrency: 2, discard: true },
      ),
    ),
    Effect.ignore,
    Effect.forkScoped,
  );
  const sql = Option.getOrUndefined(yield* Effect.serviceOption(SqlClient.SqlClient));
  const activations = new Map<string, number>();
  const keyFor = (ref: AppRef) => JSON.stringify([ref.projectId, ref.appId]);
  const activation = (ref: AppRef) => String(activations.get(keyFor(ref)) ?? 0);
  const { apps: builtInApps, skipped } = yield* io(() => BuiltIn.loadBuiltInApps(staticDir)).pipe(
    Effect.orDie,
  );
  yield* Effect.forEach(
    skipped,
    ({ id, reason }) => Effect.logWarning(`Skipped the built-in App ${id}: ${reason}.`),
    { discard: true },
  );
  const readApp = async (root: string, id: string): Promise<RegisteredApp | undefined> => {
    if (!BuiltIn.isBuiltInAppId(id)) return Versions.readCurrent(root, id);
    const app = builtInApps.get(id);
    if (app) return { ...app, pinned: await BuiltIn.builtInPinned(root, id).catch(() => false) };
  };
  const lock = yield* KeyedLock.make<string>();
  const changes = yield* PubSub.sliding<AppChanged>(128);
  const assetMounts = yield* Cache.make<string, typeof AssetGrant.Type | undefined>({
    capacity: 512,
    timeToLive: Duration.millis(APP_ASSET_GRANT_TTL_MS),
    lookup: () => Effect.undefined,
  });
  const histories = makeAppErrors();
  const watchers = new Map<ProjectId, Map<string, NodeFS.FSWatcher>>();
  const notify = (event: AppChanged) => PubSub.publishUnsafe(changes, event);
  const published =
    sql && publishedWorkspace(sql, (ref) => notify({ ...ref, reason: "permissions" }));
  const registryChanged = (ref: AppRef, versionChanged = true) => {
    if (versionChanged) activations.set(keyFor(ref), (activations.get(keyFor(ref)) ?? 0) + 1);
    notify({ ...ref, reason: "registry" });
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const projectWatches of watchers.values()) {
        for (const watcher of projectWatches.values()) watcher.close();
      }
      watchers.clear();
    }),
  );

  function observe(
    project: ProjectRow,
    targets: Map<
      string,
      { name?: string | undefined; names?: ReadonlySet<string>; appId?: string }
    >,
  ) {
    const projectId = project.projectId;
    const registered = watchers.get(projectId) ?? new Map<string, NodeFS.FSWatcher>();
    watchers.set(projectId, registered);
    for (const [directory, watcher] of registered) {
      if (!targets.has(directory)) {
        watcher.close();
        registered.delete(directory);
      }
    }
    for (const [directory, filter] of targets) {
      if (registered.has(directory)) continue;
      try {
        const watcher = NodeFS.watch(directory, { persistent: false }, (_event, filename) => {
          if (
            filename !== null &&
            ((filter.name !== undefined && filename !== filter.name) ||
              (filter.names !== undefined && !filter.names.has(filename)))
          )
            return;
          notify({
            reason: "registry",
            projectId,
            ...(filter.appId ? { appId: filter.appId } : {}),
          });
        });
        registered.set(directory, watcher);
        const close = () => {
          if (registered.get(directory) === watcher) registered.delete(directory);
        };
        watcher.on("close", close);
        watcher.on("error", () => {
          watcher.close();
          close();
        });
      } catch {
        // The next list can reopen a directory moved or removed during discovery.
      }
    }
  }

  const requireProject = Effect.fn("AppRegistry.requireProject")(function* (projectId: ProjectId) {
    const project = yield* projects.get(projectId).pipe(Effect.mapError(mapAppError));
    if (Option.isNone(project)) return yield* appError("Project not found.");
    return project.value;
  });

  const listProject = Effect.fn("AppRegistry.listProject")(
    (project: ProjectRow, baseCatalog = false) =>
      io(async () => {
        const root = project.workspaceRoot;
        const managed = await appDirectory(root, [".bottega"]);
        const versions = await Versions.versionRoot(root).catch(() => undefined);
        const targets = new Map<
          string,
          { name?: string | undefined; names?: ReadonlySet<string>; appId?: string }
        >();
        targets.set(
          managed ?? root,
          managed
            ? { names: new Set(["app-versions", "built-in-pins", baseIndexName]) }
            : { name: ".bottega" },
        );
        const pins = await BuiltIn.builtInPins(root).catch(() => undefined);
        if (pins) targets.set(pins, {});
        const apps: AppSummary[] = [];
        for (const app of builtInApps.values()) {
          if (app.manifest.id === BOTTEGA_BASE_APP_ID) {
            const [index, pinned] = await Promise.all([
              readBaseIndex(root),
              BuiltIn.builtInPinned(root, app.manifest.id).catch(() => false),
            ]);
            const pinnedTables = index?.filter((table) => table.pinned) ?? [];
            const baseTablePinIds = Object.fromEntries(
              pinnedTables.flatMap((table) => (table.tableId ? [[table.name, table.tableId]] : [])),
            );
            apps.push({
              ...(await toSummary(project, { ...app, pinned })),
              baseTablePins: pinnedTables.map((table) => table.name),
              ...(Object.keys(baseTablePinIds).length > 0 ? { baseTablePinIds } : {}),
              ...(baseCatalog && index ? { baseTables: index } : {}),
            });
          } else {
            const pinned = await BuiltIn.builtInPinned(root, app.manifest.id).catch(() => false);
            apps.push(await toSummary(project, { ...app, pinned }));
          }
        }
        if (!versions) {
          observe(project, targets);
          return apps;
        }
        targets.set(versions, {});
        for (const entry of await NodeFSP.readdir(versions, { withFileTypes: true })) {
          if (!entry.isDirectory() || !isAppId(entry.name) || BuiltIn.isBuiltInAppId(entry.name))
            continue;
          targets.set(NodePath.join(versions, entry.name), { name: "current", appId: entry.name });
          const app = await Versions.readCurrent(root, entry.name).catch(() => undefined);
          if (app !== undefined) apps.push(await toSummary(project, app));
        }
        observe(project, targets);
        return apps.sort((a, b) => a.name.localeCompare(b.name) || a.appId.localeCompare(b.appId));
      }).pipe(Effect.orElseSucceed(() => [])),
  );

  const catalog = Effect.fn("AppRegistry.catalog")(function* ({
    projectId,
    baseCatalog,
  }: typeof AppListInput.Type) {
    if (projectId !== undefined)
      return yield* listProject(yield* requireProject(projectId), baseCatalog);
    const rows = yield* projects.list().pipe(Effect.mapError(mapAppError));
    const live = new Set(rows.map((project) => project.projectId));
    for (const [id, projectWatches] of watchers) {
      if (live.has(id)) continue;
      for (const watcher of projectWatches.values()) watcher.close();
      watchers.delete(id);
    }
    return (yield* Effect.forEach(rows, (project) => listProject(project, baseCatalog), {
      concurrency: 8,
    })).flat();
  });

  const list = Effect.fn("AppRegistry.list")(function* (input: typeof AppListInput.Type) {
    const result = yield* catalog(input);
    if (!result.some((app) => app.supportedClients)) return result;
    const surface = yield* currentAppSurface;
    return result.filter((app) => supportsClient(app.supportedClients, surface));
  });

  const requirePublished = Effect.fn("AppRegistry.requirePublished")(function* ({
    projectId,
    appId,
  }: AppRef) {
    const project = yield* requireProject(projectId);
    const app = yield* io(() => readApp(project.workspaceRoot, appId));
    if (!app) return yield* appError("This App has not been published.");
    if (
      app.manifest.supportedClients &&
      (yield* CurrentAppClient) &&
      !supportsClient(app.manifest.supportedClients, yield* currentAppSurface)
    ) {
      return yield* appError("This App does not run on this client.", "unsupported_client");
    }
    return { project, app };
  });

  const inspectMigrationWarnings = Effect.fn("AppRegistry.inspectMigrationWarnings")(function* (
    projectId: ProjectId,
    changes: NonNullable<CommittedMigration["destructive"]>,
    preview: boolean,
  ) {
    if (!changes.length) return [];
    const project = yield* requireProject(projectId);
    const published = yield* listProject(project);
    const warnings: string[] = [];
    for (const item of published) {
      const app = yield* io(() => readApp(project.workspaceRoot, item.appId));
      const tables = new Set(app?.manifest.tables.map(nameKey));
      for (const change of changes) {
        if (!tables.has(nameKey(change.table))) continue;
        const removed = change.columns
          ? `${change.table} columns ${change.columns.join(", ")}`
          : `table ${change.table}`;
        warnings.push(
          preview
            ? `${item.name} (${item.appId})`
            : `${item.name} (${item.appId}) uses ${removed}, which this migration removed or renamed.`,
        );
      }
    }
    return warnings;
  });
  const migrationWarnings = Effect.fn("AppRegistry.migrationWarnings")(
    (projectId: ProjectId, changes: NonNullable<CommittedMigration["destructive"]>) =>
      inspectMigrationWarnings(projectId, changes, false),
    Effect.orElseSucceed(() => [
      "The migration was saved. Could not check published Apps for affected tables.",
    ]),
  );

  const readAssetGrant = Effect.fn("AppRegistry.readAssetGrant")(function* (mount: string) {
    if (mount.length > 2_000) return;
    const parts = /^~([\w-]+)\.([\w-]+)$/.exec(mount);
    if (!parts) return;
    const [, payload, signature] = parts;
    const valid = yield* signer
      .verify(assetPayload(payload!), signature!)
      .pipe(Effect.mapError(mapAppError));
    if (valid) {
      return Option.getOrUndefined(decodeAssetGrant(base64UrlDecodeUtf8(payload!)));
    }
  });

  const publication = Effect.fn("AppRegistry.publication")(function* (
    ref: AppRef,
    project: ProjectRow,
    app: RegisteredApp,
  ) {
    if ("builtIn" in app) return { version: { activationId: activation(ref) }, state: undefined };
    if (!published) {
      if (app.manifest.projectFiles) return yield* appError("Project file grants are unavailable.");
      return { version: { activationId: activation(ref) }, state: undefined };
    }
    return yield* published
      .current(ref, project.workspaceRoot, app)
      .pipe(Effect.mapError(mapAppError));
  });
  const workspaceAuthority = (ref: AppRef): WorkspaceAuthority => ({
    locked: (run) => lock.withLock(keyFor(ref), run),
    load: Effect.gen(function* () {
      if (
        !published ||
        BuiltIn.isBuiltInAppId(ref.appId) ||
        projectMoveFence?.isFenced(ref.projectId)
      )
        return yield* Effect.fail(denied);
      const { project, app } = yield* requirePublished(ref).pipe(Effect.mapError(() => stale));
      if (project.archivedAt || project.deletedAt || "builtIn" in app || !app.manifest.projectFiles)
        return yield* Effect.fail(denied);
      const { state } = yield* published.current(ref, project.workspaceRoot, app);
      if (!state) return yield* Effect.fail(denied);
      return state;
    }),
  });
  const ready = Effect.fn("AppRegistry.ready")(function* (ref: AppRef) {
    if (!published) return;
    const { project, app } = yield* requirePublished(ref).pipe(
      Effect.provideService(CurrentAppClient, undefined),
    );
    yield* publication(ref, project, app);
  });
  const detail = Effect.fn("AppRegistry.detail")(function* (input: typeof AppGetInput.Type) {
    const { project, app } = yield* requirePublished(input);
    const {
      version: { activationId },
      state,
    } = yield* publication(input, project, app);
    if (app.manifest.projectFiles) {
      yield* workspaceFiles.sweep(project.workspaceRoot);
      const client = yield* CurrentAppClient;
      if (
        !client?.canRead ||
        !state ||
        project.archivedAt ||
        project.deletedAt ||
        projectMoveFence?.isFenced(input.projectId) ||
        describe(state, client.canManage).prompt !== "none"
      )
        return yield* appError("Review project file access before opening this App.");
    }
    const expiresAt = appAssetGrantExpiresAt(yield* Clock.currentTimeMillis);
    const restriction = yield* clients.restrict(
      app.manifest.supportedClients,
      input.embedOrigin,
      activationId,
    );
    const grant = {
      activationId,
      ...(restriction ? { restriction } : {}),
      projectId: input.projectId,
      appId: input.appId,
      ...(input.embedOrigin === undefined ? {} : { embedOrigin: input.embedOrigin }),
      snapshotId: app.snapshotId,
      expiresAt,
    };
    if (input.renewAssetMount) {
      const previous = yield* readAssetGrant(input.renewAssetMount);
      if (
        previous?.projectId === grant.projectId &&
        previous.appId === grant.appId &&
        previous.activationId === activationId &&
        previous.embedOrigin === grant.embedOrigin &&
        previous.restriction?.connection === restriction?.connection &&
        previous.restriction?.activationId === restriction?.activationId &&
        previous.snapshotId === grant.snapshotId
      ) {
        // Keep the URLs already recorded in the iframe's module graph valid.
        yield* Cache.set(assetMounts, input.renewAssetMount, grant);
      }
    }
    const encoded = yield* encodeAssetGrant(grant).pipe(Effect.mapError(mapAppError));
    const payload = base64UrlEncode(encoded);
    const signature = yield* signer.sign(assetPayload(payload)).pipe(Effect.mapError(mapAppError));
    const prefix = encodeURIComponent(input.projectId);
    const mount = `~${payload}.${signature}`;
    const entry = app.manifest.entry.split("/").map(encodeURIComponent).join("/");
    const baseTables =
      app.manifest.id === BOTTEGA_BASE_APP_ID
        ? yield* io(() => readBaseIndex(project.workspaceRoot)).pipe(
            Effect.orElseSucceed(() => undefined),
          )
        : undefined;
    const pinnedTables =
      app.manifest.id === BOTTEGA_BASE_APP_ID
        ? (baseTables?.filter((table) => table.pinned) ?? [])
        : undefined;
    const baseTablePins = pinnedTables?.map((table) => table.name);
    const baseTablePinIds = pinnedTables
      ? Object.fromEntries(
          pinnedTables.flatMap((table) => (table.tableId ? [[table.name, table.tableId]] : [])),
        )
      : undefined;
    return {
      ...(yield* io(() => toSummary(project, app))),
      ...(baseTablePins !== undefined ? { baseTablePins } : {}),
      ...(baseTablePinIds && Object.keys(baseTablePinIds).length > 0 ? { baseTablePinIds } : {}),
      ...(baseTables !== undefined ? { baseTables } : {}),
      manifest: app.manifest,
      version: app.version,
      activationId,
      snapshotId: app.snapshotId,
      ...clients.channel(restriction, mount),
      accessExpiresAt: expiresAt,
      entryUrl: `${APP_ASSET_ROUTE_PREFIX}/${prefix}/${input.appId}/${mount}/${entry}`,
      fileUrlPrefix: `${APP_FILE_ROUTE_PREFIX}/${prefix}/${mount}/`,
      runtimeVersion: APP_RUNTIME_VERSION,
    } satisfies AppDetail;
  });

  const get = (input: typeof AppGetInput.Type) => lock.withLock(keyFor(input), detail(input));
  const resolveAssetGrant = Effect.fn("AppRegistry.resolveAssetGrant")(function* (
    mount: string,
    includeRenewedAssets = false,
    session: Effect.Effect<string | undefined> = Effect.undefined,
  ) {
    const grant = yield* readAssetGrant(mount);
    if (!grant) return;
    if (grant.restriction) {
      if (
        grant.restriction.activationId !== grant.activationId ||
        !(yield* clients.authorizeRequest(grant.restriction, session, mount))
      )
        return;
    }
    if (grant.activationId !== undefined) {
      const valid = yield* lock
        .withLock(
          keyFor(grant),
          Effect.gen(function* () {
            const { project, app } = yield* requirePublished(grant);
            const { version } = yield* publication(grant, project, app);
            return (
              version.activationId === grant.activationId &&
              app.snapshotId === grant.snapshotId &&
              (!app.manifest.projectFiles ||
                (!project.archivedAt &&
                  !project.deletedAt &&
                  !projectMoveFence?.isFenced(grant.projectId) &&
                  !!grant.restriction)) &&
              supportsClient(app.manifest.supportedClients, grant.restriction?.clientSurface)
            );
          }),
        )
        .pipe(Effect.orElseSucceed(() => false));
      if (!valid) return;
    }
    const now = yield* Clock.currentTimeMillis;
    if (grant.expiresAt > now) return { ...grant, assetsOnly: false };
    if (includeRenewedAssets) {
      const cached = Option.getOrUndefined(yield* Cache.getOption(assetMounts, mount));
      if (cached && cached.expiresAt > now) return { ...cached, assetsOnly: true };
    }
  });

  const withApp = <A>(
    ref: AppRef,
    operation: (project: ProjectRow) => Effect.Effect<A, ReturnType<typeof appError>>,
  ) =>
    lock.withLock(
      JSON.stringify([ref.projectId, ref.appId]),
      requireProject(ref.projectId).pipe(Effect.flatMap(operation), Effect.uninterruptible),
    );

  const working = Effect.fn("AppRegistry.working")(function* (ref: AppRef) {
    const project = yield* requireProject(ref.projectId);
    if (BuiltIn.isBuiltInAppId(ref.appId))
      return yield* appError("Built-in Apps have no working folder.");
    const path = yield* io(() => Versions.findWorkingDirectory(project.workspaceRoot, ref.appId));
    if (!path) return yield* appError("The App working folder does not exist.");
    return { path, project };
  });

  const create = Effect.fn("AppRegistry.create")(function* (
    projectId: ProjectId,
    input: typeof AppCreate.Type,
  ) {
    return yield* guardWrite(
      projectId,
      withApp({ projectId, appId: input.id }, (project) =>
        io(async () => {
          await ensureProjectFolder(project);
          return Versions.createWorkingDirectory(project.workspaceRoot, input);
        }),
      ),
    );
  });

  const publishVersion = Effect.fn("AppRegistry.publishVersion")(function* (
    ref: AppRef,
    checked?: { readonly fingerprint: string; readonly sourceThreadId: ThreadId },
  ) {
    return yield* guardWrite(
      ref.projectId,
      withApp(ref, (project) =>
        Effect.gen(function* () {
          if (BuiltIn.isBuiltInAppId(ref.appId))
            return yield* appError("Built-in Apps cannot be published.");
          yield* io(() => ensureProjectFolder(project));
          const publishedAt = DateTime.formatIso(yield* DateTime.now);
          const result = yield* io(() =>
            Versions.publishVersion(project.workspaceRoot, ref.appId, publishedAt, checked),
          );
          if (published)
            yield* published
              .switching(ref, project.workspaceRoot)
              .pipe(Effect.mapError(mapAppError));
          yield* ready(ref);
          yield* workspaceFiles.invalidate({
            kind: "project",
            projectId: ref.projectId,
            appId: ref.appId,
          });
          histories.clear(ref);
          registryChanged(ref);
          return result;
        }),
      ),
    );
  });

  const publish = Effect.fn("AppRegistry.publish")(function* (ref: AppRef) {
    const { version } = yield* publishVersion(ref);
    return { version };
  });

  const publishChecked = Effect.fn("AppRegistry.publishChecked")(function* (
    ref: AppRef,
    fingerprint: string,
    sourceThreadId: ThreadId,
  ) {
    const version = yield* publishVersion(ref, { fingerprint, sourceThreadId });
    const url = `/apps/${encodeURIComponent(ref.projectId)}/${encodeURIComponent(ref.appId)}`;
    return { ...ref, ...version, url };
  });

  const restore = Effect.fn("AppRegistry.restore")(function* (ref: typeof AppRestore.Type) {
    return yield* guardWrite(
      ref.projectId,
      withApp(ref, (project) =>
        Effect.gen(function* () {
          if (BuiltIn.isBuiltInAppId(ref.appId))
            return yield* appError("Built-in Apps cannot be restored.");
          const result = yield* io(() =>
            Versions.restoreVersion(project.workspaceRoot, ref.appId, ref.snapshotId),
          );
          if (published)
            yield* published
              .switching(ref, project.workspaceRoot)
              .pipe(Effect.mapError(mapAppError));
          yield* ready(ref);
          yield* workspaceFiles.invalidate({
            kind: "project",
            projectId: ref.projectId,
            appId: ref.appId,
          });
          histories.clear(ref);
          registryChanged({ projectId: ref.projectId, appId: ref.appId });
          return result;
        }),
      ),
    );
  });

  const pin = Effect.fn("AppRegistry.pin")(function* (ref: typeof AppPinInput.Type) {
    return yield* guardWrite(
      ref.projectId,
      Effect.gen(function* () {
        if (ref.appId === BOTTEGA_BASE_APP_ID && ref.route !== undefined) {
          const table = baseTableFromRoute(ref.route);
          if (!table) return yield* appError("Choose a Base table to add to the sidebar.");
          yield* db
            .pinTable(ref.projectId, table, ref.pinned)
            .pipe(Effect.mapError((error) => appError(error.message)));
          registryChanged(ref, false);
          return {};
        }
        if (ref.route !== undefined) return yield* appError("Only Base table pins use a route.");
        return yield* withApp(ref, (project) =>
          (BuiltIn.isBuiltInAppId(ref.appId)
            ? io(async () => {
                if (!builtInApps.has(ref.appId)) throw appError("This App is unavailable.");
                if (ref.pinned) await ensureProjectFolder(project);
                await BuiltIn.setBuiltInPinned(project.workspaceRoot, ref.appId, ref.pinned);
                return {};
              })
            : io(() => Versions.setPinned(project.workspaceRoot, ref.appId, ref.pinned))
          ).pipe(Effect.tap(() => Effect.sync(() => registryChanged(ref, false)))),
        );
      }),
    );
  });

  const remove = Effect.fn("AppRegistry.remove")((ref: AppRef) =>
    guardWrite(
      ref.projectId,
      withApp(ref, (project) =>
        (BuiltIn.isBuiltInAppId(ref.appId)
          ? Effect.fail(appError("Built-in Apps cannot be removed."))
          : io(() => Versions.removeApp(project.workspaceRoot, ref.appId)).pipe(
              Effect.tap(() =>
                workspaceFiles.invalidate({
                  kind: "project",
                  projectId: ref.projectId,
                  appId: ref.appId,
                }),
              ),
              Effect.tap(() =>
                published ? published.forget(ref).pipe(Effect.mapError(mapAppError)) : Effect.void,
              ),
            )
        ).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              histories.clear(ref);
              registryChanged(ref);
            }),
          ),
        ),
      ),
    ),
  );

  const versions = Effect.fn("AppRegistry.versions")(function* (ref: AppRef) {
    const project = yield* requireProject(ref.projectId);
    if (BuiltIn.isBuiltInAppId(ref.appId)) return [];
    return yield* io(() => Versions.listVersions(project.workspaceRoot, ref.appId));
  });

  const reportError = Effect.fn("AppRegistry.reportError")(function* (
    input: typeof AppReportInput.Type,
  ) {
    const { projectId, appId, version, report, recentCalls = [] } = input;
    const ref = { projectId, appId };
    const { app } = yield* requirePublished(ref);
    if (version !== undefined && app.version !== version) return {};
    if (histories.report(ref, report, recentCalls, yield* Clock.currentTimeMillis)) {
      notify({ ...ref, reason: "errors" });
    }
    return {};
  });

  const errors = Effect.fn("AppRegistry.errors")(function* (ref: AppRef) {
    yield* requirePublished(ref);
    return histories.get(ref);
  });

  const clearErrors = Effect.fn("AppRegistry.clearErrors")(function* (ref: AppRef) {
    yield* requirePublished(ref);
    histories.ignore(ref);
    notify({ ...ref, reason: "errors" });
    return {};
  });

  const file = Effect.fn("AppRegistry.file")(function* (
    ref: AppRef,
    path: string,
    snapshotId?: string,
  ) {
    const project = yield* requireProject(ref.projectId);
    const app = yield* io(() => readApp(project.workspaceRoot, ref.appId));
    if (
      !app ||
      ((app.manifest.supportedClients || app.manifest.projectFiles) && !snapshotId) ||
      (snapshotId !== undefined && app.snapshotId !== snapshotId) ||
      path === "version.json"
    )
      return;
    const filename = yield* io(() => appFile(app.directory, path));
    if (filename)
      return {
        filename,
        manifest: app.manifest,
        builtIn: "builtIn" in app,
        isEntry: path === app.manifest.entry,
      };
  });

  const putFile = Effect.fn("AppRegistry.putFile")(function* (input: typeof AppFilePutInput.Type) {
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        const project = yield* requireProject(input.projectId);
        yield* io(() => ensureProjectFolder(project));
        return yield* io(() => putAttachment(project.workspaceRoot, input));
      }),
    );
  });

  const attachProjectFile = Effect.fn("AppRegistry.attachProjectFile")(function* (input: {
    readonly projectId: ProjectId;
    readonly path: string;
    readonly name?: string | undefined;
    readonly worktreePath?: string | undefined;
  }) {
    return yield* guardWrite(
      input.projectId,
      Effect.gen(function* () {
        const project = yield* requireProject(input.projectId);
        yield* io(() => ensureProjectFolder(project));
        const allowedRoots = input.worktreePath
          ? [input.worktreePath, project.workspaceRoot]
          : [project.workspaceRoot];
        const attached = yield* io(() =>
          putAttachmentFromProjectFile(project.workspaceRoot, {
            projectId: input.projectId,
            path: input.path,
            ...(input.name === undefined ? {} : { name: input.name }),
            allowedRoots,
          }),
        );
        return {
          id: attached.id,
          name: attached.name,
          type: attached.type,
          size: attached.size,
        };
      }),
    );
  });

  const attachment = Effect.fn("AppRegistry.attachment")(function* (
    projectId: ProjectId,
    id: string,
    grant?: typeof AssetGrant.Type,
  ) {
    const project = yield* requireProject(projectId);
    if (grant) {
      const app = yield* io(() => readApp(project.workspaceRoot, grant.appId));
      if (app?.snapshotId !== grant.snapshotId) return;
    }
    return yield* io(() => readAttachment(project.workspaceRoot, id));
  });

  const subscribe = () =>
    Stream.fromPubSub(changes).pipe(Stream.prepend([{ reason: "registry" } satisfies AppChanged]));

  return {
    connectWorkspace: Effect.fn("AppRegistry.connectWorkspace")(function* (
      client: AppClient,
      installed?: InstalledAppService["Service"],
    ) {
      yield* Effect.addFinalizer(() => workspaceFiles.disconnect(client));
      return workspaceFiles.handlers(client, (ref) =>
        ref.kind === "project"
          ? Effect.succeed(workspaceAuthority(ref))
          : installed
            ? installed.workspaceAuthority(ref)
            : Effect.fail(denied),
      );
    }),
    connectClient: clients.connect,
    list,
    get,
    requirePublished,
    publication,
    migrationWarnings,
    previewMigration: ({ projectId, table, column }: typeof AppMigrationWarningInput.Type) =>
      inspectMigrationWarnings(
        projectId,
        [{ table, ...(column === undefined ? {} : { columns: [column] }) }],
        true,
      ),
    working,
    create,
    resolveAssetGrant,
    pin,
    remove,
    versions,
    publish,
    publishChecked,
    restore,
    reportError,
    errors,
    clearErrors,
    file,
    putFile,
    attachProjectFile,
    attachment,
    subscribe,
    notifyRegistryChanged: (projectId: ProjectId, appId: string) =>
      Effect.sync(() => {
        registryChanged({ projectId, appId });
      }),
  };
});

export class AppRegistry extends Context.Service<AppRegistry, Effect.Success<typeof make>>()(
  "bottega/apps/AppRegistry",
) {}

export const layer = Layer.effect(AppRegistry, make).pipe(Layer.provide(workspaceFilesLayer));
