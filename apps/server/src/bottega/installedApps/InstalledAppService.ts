/**
 * [INPUT]: Host SqlClient, AppDataService, AssetSigner, ServerConfig, App sources, public release files, and BundleVerifier.
 * [OUTPUT]: InstalledAppService managing Phase 1 allowlisted external App preview, SHA-256 + static-verified atomic installation, updates, rollback, pinning, uninstall (preserving Space data & retention), and signed asset serving.
 * [POS]: Host lifecycle authority for installable external Apps under `<stateDir>/installed-apps/` and `/api/installed-apps/`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Manages atomic snapshot directories under stateDir/installed-apps and signed grant URLs.
import { workspaceFilesLayer } from "../../apps/WorkspaceFiles.ts";
import { readAppIcon } from "../../apps/AppIcon.ts";
import { makeProjectInstalls } from "./ProjectInstalls.ts";
import {
  CurrentAppClient,
  currentAppSurface,
  effectiveClients,
  makeAppClients,
  RestrictedMount,
  supportsClient,
} from "../../apps/AppClients.ts";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  APP_ASSET_GRANT_TTL_MS,
  APP_INSTALLED_ASSET_ROUTE_PREFIX,
  AppDataId,
  AppManifest,
  AppRelativePath,
  InstalledProjectOpen,
  type InstalledProjectPage,
  type ProjectRecordsInput,
  type ProjectRecordsResult,
  type ProjectRecordsSubscribe,
  type ProjectDbChanged,
  type InstalledProjectChange,
  type InstalledProjectChangeResult,
  InstalledAppChanged,
  InstalledAppCheckUpdateInput,
  InstalledAppDetail,
  InstalledAppError,
  InstalledAppGetInput,
  InstalledAppId,
  InstalledAppInstallInput,
  InstalledAppListResult,
  InstalledAppPackageId,
  InstalledAppPinInput,
  InstalledAppPinResult,
  InstalledAppPreviewInput,
  InstalledAppPreviewResult,
  InstalledAppRollbackInput,
  InstalledAppSnapshotId,
  InstalledAppSnapshotSummary,
  InstalledAppSummary,
  InstalledAppUninstallInput,
  InstalledAppUninstallResult,
  appBrowserObserveFingerprint,
  type AppDataSummary,
} from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Cache from "effect/Cache";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import packageJson from "../../../package.json" with { type: "json" };
import * as AssetSigner from "../../assets/AssetSigner.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../../auth/utils.ts";
import { ServerConfig } from "../../config.ts";
import { appAssetGrantExpiresAt } from "../../apps/AppRegistry.ts";
import { AppDataService } from "../appData/AppDataService.ts";
import { compareSemverVersions as compareSemver } from "@t3tools/shared/semver";
import { verifyInstalledAppArchive } from "./BundleVerifier.ts";
import { createGitHubReleaseFetcher, type OfficialReleaseFetcher } from "./GitHubReleaseFetcher.ts";
import {
  DEFAULT_OFFICIAL_APP_ALLOWLIST,
  findOfficialAppAllowlistEntry,
  type OfficialAppAllowlistEntry,
} from "./OfficialAppAllowlist.ts";

const isInstalledAppError = Schema.is(InstalledAppError);
const isRelativePath = Schema.is(AppRelativePath);
const AppManifestJson = Schema.fromJsonString(AppManifest);
const decodeManifestJson = Schema.decodeSync(AppManifestJson);
const encodeManifestJson = Schema.encodeSync(AppManifestJson);

const InstalledAssetGrant = Schema.Struct({
  restriction: Schema.optionalKey(RestrictedMount),
  installationId: InstalledAppId,
  snapshotId: InstalledAppSnapshotId,
  dataId: Schema.optionalKey(AppDataId),
  project: Schema.optionalKey(InstalledProjectOpen),
  embedOrigin: Schema.optionalKey(Schema.String),
  expiresAt: Schema.Number,
});
const InstalledAssetGrantJson = Schema.fromJsonString(InstalledAssetGrant);
const encodeGrant = Schema.encodeEffect(InstalledAssetGrantJson);
const decodeGrant = Schema.decodeUnknownOption(InstalledAssetGrantJson);
const installedAssetPayload = (encoded: string) => `bottega-installed-app-assets.v1.${encoded}`;

interface InstalledAppRow {
  readonly installation_id: string;
  readonly package_id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly publisher: string;
  readonly repo: string;
  readonly repo_id: number;
  readonly active_snapshot_id: string;
  readonly active_version: string;
  readonly active_release_tag: string;
  readonly active_sha256: string;
  readonly data_id: string;
  readonly pinned: number;
  readonly browser_origin: string | null;
  readonly observe_fingerprint: string | null;
  readonly manifest_json: string;
  readonly installed_at: string;
  readonly updated_at: string;
}

interface InstalledAppSnapshotRow {
  readonly installation_id: string;
  readonly snapshot_id: string;
  readonly version: string;
  readonly release_tag: string;
  readonly sha256: string;
  readonly schema_version: number;
  readonly observe_fingerprint: string | null;
  readonly release_notes: string;
  readonly manifest_json: string;
  readonly installed_at: string;
}

export interface InstalledAppResolvedAsset {
  readonly filename: string;
  readonly isEntry: boolean;
  readonly manifest: AppManifest;
}

export interface InstalledAppServiceOptions {
  readonly rootDir?: string | undefined;
  readonly allowlist?: readonly OfficialAppAllowlistEntry[] | undefined;
  readonly releaseFetcher?: OfficialReleaseFetcher | undefined;
  readonly clientVersion?: string | undefined;
  readonly nowMs?: (() => number) | undefined;
}

function mapError(
  cause: unknown,
  fallbackMessage = "Installed App operation failed.",
): InstalledAppError {
  if (isInstalledAppError(cause)) return cause;
  return new InstalledAppError({
    code: "install_failed",
    message:
      cause instanceof Error && cause.message ? cause.message.slice(0, 500) : fallbackMessage,
  });
}

function rowToSummary(
  row: InstalledAppRow,
  icon: string,
  dataUnavailable: boolean,
): InstalledAppSummary {
  return {
    installationId: row.installation_id as InstalledAppId,
    packageId: row.package_id as InstalledAppSummary["packageId"],
    name: row.name,
    description: row.description,
    icon,
    publisher: row.publisher,
    repo: row.repo,
    version: row.active_version as InstalledAppSummary["version"],
    releaseTag: row.active_release_tag,
    snapshotId: row.active_snapshot_id as InstalledAppSnapshotId,
    sha256: row.active_sha256 as InstalledAppSummary["sha256"],
    dataId: row.data_id as AppDataId,
    ...(dataUnavailable ? { dataUnavailable: true } : {}),
    pinned: row.pinned !== 0,
    browserOrigin: row.browser_origin,
    installedAt: row.installed_at,
    updatedAt: row.updated_at,
  };
}

function snapshotRowToSummary(
  row: InstalledAppSnapshotRow,
  activeSnapshotId: string,
): InstalledAppSnapshotSummary {
  return {
    snapshotId: row.snapshot_id as InstalledAppSnapshotId,
    version: row.version as InstalledAppSnapshotSummary["version"],
    releaseTag: row.release_tag,
    sha256: row.sha256 as InstalledAppSnapshotSummary["sha256"],
    schemaVersion: row.schema_version,
    observeFingerprint: row.observe_fingerprint,
    releaseNotes: row.release_notes,
    installedAt: row.installed_at,
    active: row.snapshot_id === activeSnapshotId,
  };
}

export class InstalledAppService extends Context.Service<
  InstalledAppService,
  {
    readonly authorizeProject: Effect.Success<ReturnType<typeof makeProjectInstalls>>["authorize"];
    readonly workspaceAuthority: Effect.Success<
      ReturnType<typeof makeProjectInstalls>
    >["workspaceAuthority"];
    readonly connectClient: ReturnType<typeof makeAppClients>["connect"];
    readonly records: (
      input: ProjectRecordsInput,
    ) => Effect.Effect<ProjectRecordsResult, InstalledAppError>;
    readonly recordsSubscribe: (
      input: ProjectRecordsSubscribe,
    ) => Stream.Stream<ProjectDbChanged, InstalledAppError>;
    readonly openProject: (
      input: InstalledProjectOpen,
    ) => Effect.Effect<InstalledProjectPage, InstalledAppError>;
    readonly changeProject: (
      input: InstalledProjectChange,
    ) => Effect.Effect<InstalledProjectChangeResult, InstalledAppError>;
    readonly list: () => Effect.Effect<InstalledAppListResult, InstalledAppError>;
    readonly get: (
      input: InstalledAppGetInput,
    ) => Effect.Effect<InstalledAppDetail, InstalledAppError>;
    readonly previewInstall: (
      input: InstalledAppPreviewInput,
    ) => Effect.Effect<InstalledAppPreviewResult, InstalledAppError>;
    readonly install: (
      input: InstalledAppInstallInput,
    ) => Effect.Effect<InstalledAppDetail, InstalledAppError>;
    readonly checkUpdate: (
      input: InstalledAppCheckUpdateInput,
    ) => Effect.Effect<InstalledAppPreviewResult, InstalledAppError>;
    readonly rollback: (
      input: InstalledAppRollbackInput,
    ) => Effect.Effect<InstalledAppDetail, InstalledAppError>;
    readonly pin: (
      input: InstalledAppPinInput,
    ) => Effect.Effect<InstalledAppPinResult, InstalledAppError>;
    readonly uninstall: (
      input: InstalledAppUninstallInput,
    ) => Effect.Effect<InstalledAppUninstallResult, InstalledAppError>;
    readonly resolveAssetGrant: (
      mount: string,
      includeRenewedAssets?: boolean,
      session?: Effect.Effect<string | undefined>,
    ) => Effect.Effect<
      (typeof InstalledAssetGrant.Type & { readonly assetsOnly: boolean }) | undefined,
      InstalledAppError
    >;
    readonly file: (
      installationId: InstalledAppId,
      snapshotId: InstalledAppSnapshotId,
      relativePath: string,
      grant?: typeof InstalledAssetGrant.Type,
    ) => Effect.Effect<InstalledAppResolvedAsset | undefined, InstalledAppError>;
    readonly subscribe: () => Stream.Stream<InstalledAppChanged, InstalledAppError>;
  }
>()("bottega/bottega/installedApps/InstalledAppService") {}

export const make = Effect.fn("InstalledAppService.make")(function* (
  options: InstalledAppServiceOptions = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const appData = yield* AppDataService;
  const signer = yield* AssetSigner.AssetSigner;
  const serverConfig = yield* Effect.serviceOption(ServerConfig);
  const rootDir =
    options.rootDir ??
    (Option.isSome(serverConfig)
      ? NodePath.join(serverConfig.value.stateDir, "installed-apps")
      : NodePath.join(process.cwd(), ".bottega-installed-apps"));
  const clientVersion = options.clientVersion ?? packageJson.version;
  const allowlist = options.allowlist ?? DEFAULT_OFFICIAL_APP_ALLOWLIST;
  const summary = Effect.fn("InstalledAppService.summary")(function* (
    row: InstalledAppRow,
    manifest: AppManifest,
    dataUnavailable: boolean,
  ) {
    const entry = findOfficialAppAllowlistEntry(row.package_id, allowlist);
    const icon = yield* Effect.promise(() =>
      readAppIcon(
        NodePath.join(rootDir, row.installation_id, row.active_snapshot_id),
        manifest.icon === entry?.placeholderIcon ? undefined : manifest.icon,
        entry?.icon,
      ),
    );
    return rowToSummary(row, icon, dataUnavailable);
  });
  const releaseFetcher = options.releaseFetcher ?? createGitHubReleaseFetcher();
  const nowIso = () => new Date(options.nowMs ? options.nowMs() : Date.now()).toISOString();

  const lock = yield* KeyedLock.make<string>();
  const scope = yield* Effect.scope;
  const changes = yield* PubSub.sliding<InstalledAppChanged>(128);
  const assetMounts = yield* Cache.make<string, typeof InstalledAssetGrant.Type | undefined>({
    capacity: 256,
    timeToLive: Duration.millis(APP_ASSET_GRANT_TTL_MS),
    lookup: () => Effect.undefined,
  });

  const emitChange = (event: Omit<InstalledAppChanged, "at">) => {
    PubSub.publishUnsafe(changes, { ...event, at: nowIso() });
  };

  const clients = makeAppClients(Option.getOrUndefined(serverConfig)?.devUrl);
  const projectApps = yield* makeProjectInstalls({
    rootDir,
    clientVersion,
    allowlist,
    releaseFetcher,
    emit: emitChange,
    events: Stream.fromPubSub(changes),
  });
  const unsupported = () =>
    new InstalledAppError({
      code: "unsupported_client",
      message: "Open this App in a supported client.",
    });
  const checkDatasetClient = Effect.fn("InstalledAppService.checkDatasetClient")(function* (
    manifest: AppManifest,
    origin?: string,
  ) {
    const allowed = effectiveClients(manifest.supportedClients, "dataset");
    if (!allowed) return;
    if (!supportsClient(allowed, yield* currentAppSurface)) return yield* unsupported();
    yield* clients.restrict(allowed, origin, "preview").pipe(Effect.mapError(unsupported));
  });

  type BoundDatasetStatus =
    | { readonly status: "active"; readonly dataset: AppDataSummary }
    | { readonly status: "deleted" };

  // Distinguish confirmed dataset deletion/absence from transient database/worker errors (F26).
  const inspectBoundDataset = Effect.fn("InstalledAppService.inspectBoundDataset")(function* (
    dataId: AppDataId,
  ): Effect.fn.Return<BoundDatasetStatus, InstalledAppError> {
    return yield* appData.get({ dataId }).pipe(
      Effect.map((dataset): BoundDatasetStatus => ({ status: "active", dataset })),
      Effect.catchIf(
        (error) =>
          error.code === "data_deleted" ||
          (error.code === "invalid_request" && error.message === "App dataset not found."),
        () => Effect.succeed<BoundDatasetStatus>({ status: "deleted" }),
      ),
      Effect.mapError((cause) =>
        mapError(cause, "Could not verify this App's Space dataset right now. Try again."),
      ),
    );
  });

  // Invalidate cached asset grants and notify clients immediately whenever a bound dataset is deleted from Space.
  yield* appData.subscribeLibrary().pipe(
    Stream.filter((event) => event.reason === "deleted"),
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        const affected = yield* sql<InstalledAppRow>`
          SELECT * FROM bottega_installed_apps WHERE data_id = ${event.dataId}
        `.pipe(Effect.orElseSucceed(() => [] as InstalledAppRow[]));
        if (affected.length === 0) return;
        yield* Cache.invalidateAll(assetMounts);
        for (const row of affected) {
          emitChange({
            kind: "updated",
            installationId: row.installation_id as InstalledAppId,
            packageId: row.package_id as InstalledAppPackageId,
          });
        }
      }),
    ),
    Effect.ignoreCause,
    Effect.forkIn(scope),
  );

  const getRowById = Effect.fn("InstalledAppService.getRowById")(function* (
    installationId: string,
  ) {
    const rows = yield* sql<InstalledAppRow>`
      SELECT * FROM bottega_installed_apps WHERE installation_id = ${installationId}
    `.pipe(Effect.mapError((cause) => mapError(cause)));
    return rows[0];
  });

  const getRowByPackage = Effect.fn("InstalledAppService.getRowByPackage")(function* (
    packageId: string,
  ) {
    const rows = yield* sql<InstalledAppRow>`
      SELECT * FROM bottega_installed_apps WHERE package_id = ${packageId}
    `.pipe(Effect.mapError((cause) => mapError(cause)));
    return rows[0];
  });

  const getSnapshotsForInstallation = Effect.fn("InstalledAppService.getSnapshots")(function* (
    installationId: string,
  ) {
    return yield* sql<InstalledAppSnapshotRow>`
      SELECT * FROM bottega_installed_app_snapshots
      WHERE installation_id = ${installationId}
      ORDER BY installed_at DESC, snapshot_id DESC
    `.pipe(Effect.mapError((cause) => mapError(cause)));
  });

  const readSignedGrant = Effect.fn("InstalledAppService.readSignedGrant")(function* (
    mount: string,
  ) {
    if (mount.length > 2_000) return undefined;
    const parts = /^~([\w-]+)\.([\w-]+)$/.exec(mount);
    if (!parts) return undefined;
    const [, payload, signature] = parts;
    const valid = yield* signer
      .verify(installedAssetPayload(payload!), signature!)
      .pipe(Effect.mapError((cause) => mapError(cause)));
    if (!valid) return undefined;
    return Option.getOrUndefined(decodeGrant(base64UrlDecodeUtf8(payload!)));
  });

  const buildDetail = Effect.fn("InstalledAppService.buildDetail")(function* (
    row: InstalledAppRow,
    embedOrigin: string | undefined,
    renewAssetMount?: string | undefined,
  ) {
    const manifest = decodeManifestJson(row.manifest_json);
    const snapshots = yield* getSnapshotsForInstallation(row.installation_id);
    const expiresAt = appAssetGrantExpiresAt(yield* Clock.currentTimeMillis);
    const restriction = yield* clients
      .restrict(
        effectiveClients(manifest.supportedClients, "dataset"),
        embedOrigin,
        row.active_snapshot_id,
      )
      .pipe(Effect.mapError(unsupported));
    const grant: typeof InstalledAssetGrant.Type = {
      ...(restriction ? { restriction } : {}),
      installationId: row.installation_id as InstalledAppId,
      snapshotId: row.active_snapshot_id as InstalledAppSnapshotId,
      dataId: row.data_id as AppDataId,
      ...(embedOrigin === undefined ? {} : { embedOrigin }),
      expiresAt,
    };
    if (renewAssetMount) {
      const previous = yield* readSignedGrant(renewAssetMount);
      if (
        previous?.installationId === grant.installationId &&
        previous.snapshotId === grant.snapshotId &&
        previous.restriction?.connection === restriction?.connection &&
        previous.dataId === grant.dataId &&
        previous.embedOrigin === grant.embedOrigin
      ) {
        yield* Cache.set(assetMounts, renewAssetMount, grant);
      }
    }
    const encoded = yield* encodeGrant(grant).pipe(Effect.mapError((cause) => mapError(cause)));
    const payload = base64UrlEncode(encoded);
    const signature = yield* signer
      .sign(installedAssetPayload(payload))
      .pipe(Effect.mapError((cause) => mapError(cause)));
    const mount = `~${payload}.${signature}`;
    const entry = manifest.entry.split("/").map(encodeURIComponent).join("/");
    const basePrefix = `${APP_INSTALLED_ASSET_ROUTE_PREFIX}/${encodeURIComponent(row.installation_id)}/${encodeURIComponent(row.active_snapshot_id)}/${mount}`;
    const datasetState = yield* inspectBoundDataset(row.data_id as AppDataId);

    return {
      ...(yield* summary(row, manifest, datasetState.status === "deleted")),
      manifest,
      entryUrl: `${basePrefix}/${entry}`,
      fileUrlPrefix: `${basePrefix}/`,
      ...clients.channel(restriction, mount),
      accessExpiresAt: expiresAt,
      observeFingerprint: row.observe_fingerprint,
      snapshots: snapshots.map((snap) => snapshotRowToSummary(snap, row.active_snapshot_id)),
    } satisfies InstalledAppDetail;
  });

  const openProject = Effect.fn("InstalledAppService.openProject")(function* (
    input: InstalledProjectOpen,
  ) {
    const client = yield* CurrentAppClient;
    if (!client?.canRead || (yield* currentAppSurface) !== "desktop") return yield* unsupported();
    const { manifest, storage, canWrite } = yield* projectApps.inspectStorage(input);
    const restriction = yield* clients
      .restrict(["desktop"], input.embedOrigin, input.activationId)
      .pipe(Effect.mapError(unsupported));
    if (!restriction) return yield* unsupported();
    const { installationId, snapshotId, activationId, bindingId, projectId } = input;
    const ref = { installationId, snapshotId, activationId, bindingId, projectId };
    const expiresAt = appAssetGrantExpiresAt(yield* Clock.currentTimeMillis);
    const grant = { installationId, snapshotId, restriction, project: ref, expiresAt };
    if (input.renewAssetMount) {
      const previous = yield* readSignedGrant(input.renewAssetMount);
      if (
        previous?.restriction?.connection === restriction.connection &&
        previous.project?.bindingId === bindingId &&
        previous.project.activationId === activationId &&
        previous.snapshotId === snapshotId
      ) {
        yield* Cache.set(assetMounts, input.renewAssetMount, grant);
      }
    }
    const payload = base64UrlEncode(yield* encodeGrant(grant).pipe(Effect.mapError(mapError)));
    const signature = yield* signer
      .sign(installedAssetPayload(payload))
      .pipe(Effect.mapError(mapError));
    const entry = manifest.entry.split("/").map(encodeURIComponent).join("/");
    const mount = "~" + payload + "." + signature;
    return {
      ...ref,
      manifest,
      storage,
      canWrite,
      ...clients.channel(restriction, mount),
      accessExpiresAt: expiresAt,
      entryUrl: `${APP_INSTALLED_ASSET_ROUTE_PREFIX}/${installationId}/${snapshotId}/${mount}/${entry}`,
    } satisfies InstalledProjectPage;
  });

  const list = Effect.fn("InstalledAppService.list")(function* () {
    const rows = yield* sql<InstalledAppRow>`
      SELECT * FROM bottega_installed_apps
      ORDER BY pinned DESC, name COLLATE NOCASE ASC, installation_id ASC
    `.pipe(Effect.mapError((cause) => mapError(cause)));
    const apps: InstalledAppSummary[] = [];
    for (const row of rows) {
      const manifest = decodeManifestJson(row.manifest_json);
      const declared = manifest.supportedClients;
      if (
        declared &&
        !supportsClient(effectiveClients(declared, "dataset"), yield* currentAppSurface)
      )
        continue;
      const datasetState = yield* inspectBoundDataset(row.data_id as AppDataId);
      apps.push(yield* summary(row, manifest, datasetState.status === "deleted"));
    }
    const projectEntries = yield* projectApps.list();
    return {
      apps,
      ...(projectEntries.length ? { projectApps: projectEntries } : {}),
    } satisfies InstalledAppListResult;
  });

  const get = Effect.fn("InstalledAppService.get")(function* (input: InstalledAppGetInput) {
    const row = yield* getRowById(input.installationId);
    if (!row) {
      return yield* new InstalledAppError({
        code: "not_found",
        message: "This installed App could not be found.",
      });
    }
    return yield* buildDetail(row, input.embedOrigin, input.renewAssetMount);
  });

  const previewInstall = Effect.fn("InstalledAppService.previewInstall")(function* (
    input: InstalledAppPreviewInput,
  ) {
    const entry = findOfficialAppAllowlistEntry(input.packageId, allowlist);
    if (!entry) {
      return yield* new InstalledAppError({
        code: "not_in_allowlist",
        message: `Package "${input.packageId}" is not in Bottega's audited official App allowlist.`,
      });
    }
    if (entry.project && (yield* currentAppSurface) !== "desktop") return yield* unsupported();
    const release = yield* Effect.tryPromise({
      try: () => releaseFetcher.fetchRelease(entry, input.version),
      catch: (cause) => mapError(cause, "Could not inspect the official App release."),
    });
    if (entry.project) {
      const previous = (yield* projectApps.list()).find(
        (item) => item.packageId === entry.packageId,
      );
      return {
        kind: "project" as const,
        packageId: entry.packageId,
        displayName: entry.displayName,
        description: entry.description,
        icon: entry.icon,
        publisher: entry.publisher,
        repo: entry.repo,
        ...release,
        clientCompatible: compareSemver(clientVersion, release.minClientVersion) >= 0,
        browserOrigin: null,
        observePaths: [],
        existingDataCandidates: [],
        ...(previous
          ? {
              projectInstall: {
                installationId: previous.installationId,
                snapshotId: previous.snapshotId,
                version: previous.version,
                sha256: previous.sha256,
                isDowngrade: compareSemver(release.version, previous.version) < 0,
              },
            }
          : {}),
      } satisfies InstalledAppPreviewResult;
    }
    const existing = yield* getRowByPackage(entry.packageId);
    const existingDatasetState = existing
      ? yield* inspectBoundDataset(existing.data_id as AppDataId)
      : null;
    // AppDataService.list returns ONLY active datasets (never tombstoned deleted dataIds).
    const activeDatasets = yield* appData.list({ appId: entry.packageId }).pipe(
      Effect.map((result) =>
        result.datasets.map((dataset) => ({
          dataId: dataset.dataId,
          name: dataset.name,
          description: dataset.description,
          timeZone: dataset.timeZone,
          updatedAt: dataset.updatedAt,
        })),
      ),
      Effect.mapError((cause) =>
        mapError(cause, "Could not load Space datasets for this App. Try again."),
      ),
    );
    const clientCompatible = compareSemver(clientVersion, release.minClientVersion) >= 0;

    return {
      packageId: entry.packageId as InstalledAppPreviewResult["packageId"],
      displayName: entry.displayName,
      description: entry.description,
      icon: entry.icon,
      publisher: entry.publisher,
      repo: entry.repo,
      repoUrl: release.repoUrl,
      version: release.version as InstalledAppPreviewResult["version"],
      releaseTag: release.releaseTag,
      releaseUrl: release.releaseUrl,
      releaseNotes: release.releaseNotes,
      assetName: release.assetName,
      assetSize: release.assetSize,
      sha256: release.sha256 as InstalledAppPreviewResult["sha256"],
      minClientVersion: release.minClientVersion,
      clientCompatible,
      browserOrigin: entry.allowedBrowserOrigin,
      observePaths: [...entry.allowedObservePaths],
      datasetLabel: entry.defaultDatasetName,
      ...(existing
        ? {
            alreadyInstalled: {
              installationId: existing.installation_id as InstalledAppId,
              version: existing.active_version as InstalledAppPreviewResult["version"],
              snapshotId: existing.active_snapshot_id as InstalledAppSnapshotId,
              isSameVersion:
                existing.active_version === release.version &&
                existing.active_sha256 === release.sha256,
              isDowngrade: compareSemver(release.version, existing.active_version) < 0,
              observeScopeChanged:
                release.observeFingerprint !== null &&
                existing.observe_fingerprint !== release.observeFingerprint,
              dataId: existing.data_id as AppDataId,
              ...(existingDatasetState?.status === "deleted" ? { dataUnavailable: true } : {}),
            },
          }
        : {}),
      existingDataCandidates: activeDatasets,
    } satisfies InstalledAppPreviewResult;
  });

  const install = Effect.fn("InstalledAppService.install")(function* (
    input: InstalledAppInstallInput,
  ) {
    const entry = findOfficialAppAllowlistEntry(input.packageId, allowlist);
    if (!entry) {
      return yield* new InstalledAppError({
        code: "not_in_allowlist",
        message: `Package "${input.packageId}" is not in Bottega's audited official App allowlist.`,
      });
    }

    if (entry.project)
      return yield* new InstalledAppError({
        code: "invalid_link",
        message: "This App requires the project installation flow.",
      });
    return yield* lock.withLock(
      `pkg:${entry.packageId}`,
      Effect.gen(function* () {
        const release = yield* Effect.tryPromise({
          try: () => releaseFetcher.fetchRelease(entry, input.version),
          catch: (cause) => mapError(cause, "Could not fetch the official release metadata."),
        });

        if (release.sha256.toLowerCase() !== input.expectedSha256.toLowerCase()) {
          return yield* new InstalledAppError({
            code: "checksum_mismatch",
            message:
              "The target release changed while you were confirming. Review the updated release details and confirm again.",
          });
        }

        const archiveBytes = yield* Effect.tryPromise({
          try: () => releaseFetcher.downloadAsset(release, entry.maxArchiveBytes),
          catch: (cause) => mapError(cause, "Could not download the official App package."),
        });

        const verified = yield* Effect.tryPromise({
          try: () =>
            verifyInstalledAppArchive({
              archiveBytes,
              allowlistEntry: entry,
              expectedSha256: input.expectedSha256,
            }),
          catch: (cause) => mapError(cause, "The App package failed security verification."),
        });

        if (compareSemver(clientVersion, verified.minClientVersion) < 0) {
          return yield* new InstalledAppError({
            code: "client_version_too_old",
            message: `This App requires Bottega ${verified.minClientVersion} or newer (current: ${clientVersion}).`,
          });
        }

        yield* checkDatasetClient(verified.manifest, input.embedOrigin);
        const existing = yield* getRowByPackage(entry.packageId);
        if (input.expectNotInstalled === true && existing !== undefined) {
          return yield* new InstalledAppError({
            code: "installation_changed",
            message:
              "This App was already installed in another window while you were confirming. Review the current installation first.",
          });
        }
        if (input.expectedInstallationId !== undefined) {
          if (!existing || existing.installation_id !== input.expectedInstallationId) {
            return yield* new InstalledAppError({
              code: "installation_changed",
              message:
                "This App was uninstalled or changed before the update could finish. Review and install again if you still want it.",
            });
          }
          if (
            input.expectedSnapshotId !== undefined &&
            existing.active_snapshot_id !== input.expectedSnapshotId
          ) {
            return yield* new InstalledAppError({
              code: "installation_changed",
              message:
                "This App's active version changed while you were confirming. Review the current release before updating.",
            });
          }
          if (input.expectedDataId !== undefined && existing.data_id !== input.expectedDataId) {
            return yield* new InstalledAppError({
              code: "installation_changed",
              message:
                "This App's dataset binding changed while you were confirming. Review the current state before continuing.",
            });
          }
        }

        const existingDatasetState = existing
          ? yield* inspectBoundDataset(existing.data_id as AppDataId)
          : null;
        const existingDataset =
          existingDatasetState?.status === "active" ? existingDatasetState.dataset : null;
        let schemaFloor = 0;
        if (existing) {
          const existingSnapshots = yield* getSnapshotsForInstallation(existing.installation_id);
          const activeSnap = existingSnapshots.find(
            (snap) => snap.snapshot_id === existing.active_snapshot_id,
          );
          if (activeSnap) schemaFloor = Math.max(schemaFloor, activeSnap.schema_version);
          if (existingDataset) schemaFloor = Math.max(schemaFloor, existingDataset.schemaVersion);
        }

        // Validate target dataset choice BEFORE mutating disk or creating any new dataset.
        let resolvedExistingDataId: AppDataId | null = null;
        let needsNewDataset = false;
        if (existing && existingDataset !== null && !input.createNewData && !input.dataId) {
          resolvedExistingDataId = existingDataset.dataId;
        } else if (existing && existingDataset === null && !input.createNewData && !input.dataId) {
          return yield* new InstalledAppError({
            code: "data_unavailable",
            message:
              "This App's Space dataset was deleted. Choose an active dataset to reconnect or create a new empty dataset.",
          });
        } else if (input.dataId && !input.createNewData) {
          const candidateState = yield* inspectBoundDataset(input.dataId);
          if (candidateState.status === "deleted") {
            return yield* new InstalledAppError({
              code: "data_unavailable",
              message: "That dataset was permanently deleted and cannot be reconnected.",
            });
          }
          const candidate = candidateState.dataset;
          if (candidate.appId !== entry.packageId) {
            return yield* new InstalledAppError({
              code: "data_unavailable",
              message: "The selected dataset belongs to a different App package.",
            });
          }
          schemaFloor = Math.max(schemaFloor, candidate.schemaVersion);
          resolvedExistingDataId = candidate.dataId;
        } else {
          needsNewDataset = true;
        }

        if (verified.schemaVersion < schemaFloor) {
          return yield* new InstalledAppError({
            code: "schema_incompatible",
            message:
              "This package version uses an older incompatible database schema and cannot open this dataset.",
          });
        }

        const installationId = (existing?.installation_id ??
          `inst_${NodeCrypto.randomBytes(9).toString("base64url")}`) as InstalledAppId;
        const snapshotId =
          `snap_${release.version.replace(/[^a-zA-Z0-9_-]/g, "_")}_${verified.sha256.slice(0, 12)}` as InstalledAppSnapshotId;

        // 1. Verify every file of any existing snapshot before reusing; atomically repair incomplete/corrupt directories (F16, F27).
        const installDir = NodePath.join(rootDir, installationId);
        const snapshotDir = NodePath.join(installDir, snapshotId);
        const existingSnapshotReady = yield* Effect.tryPromise({
          try: async () => {
            const rootStat = await NodeFSP.lstat(snapshotDir);
            if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return false;
            const diskFiles = new Set<string>();
            const walk = async (dir: string, prefix: string): Promise<boolean> => {
              const entries = await NodeFSP.readdir(dir, { withFileTypes: true });
              for (const dirent of entries) {
                if (dirent.isSymbolicLink()) return false;
                const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name;
                const full = NodePath.join(dir, dirent.name);
                if (dirent.isDirectory()) {
                  if (!(await walk(full, rel))) return false;
                } else if (dirent.isFile()) {
                  diskFiles.add(rel);
                } else {
                  return false;
                }
              }
              return true;
            };
            if (!(await walk(snapshotDir, ""))) return false;
            if (diskFiles.size !== verified.files.size) return false;
            for (const [relativePath, expectedBytes] of verified.files) {
              if (!diskFiles.has(relativePath)) return false;
              const full = NodePath.join(snapshotDir, ...relativePath.split("/"));
              const actualBytes = await NodeFSP.readFile(full);
              if (!Buffer.from(actualBytes).equals(expectedBytes)) return false;
            }
            return true;
          },
          catch: () => mapError(null),
        }).pipe(Effect.orElseSucceed(() => false));

        let createdSnapshotDir = false;
        if (!existingSnapshotReady) {
          const stagingDir = NodePath.join(
            installDir,
            `.staging-${NodeCrypto.randomBytes(6).toString("hex")}`,
          );
          const staleDir = NodePath.join(
            installDir,
            `.stale-${NodeCrypto.randomBytes(6).toString("hex")}`,
          );
          let movedExistingToStale = false;
          yield* Effect.tryPromise({
            try: async () => {
              await NodeFSP.mkdir(stagingDir, { recursive: true });
              for (const [relativePath, content] of verified.files) {
                const target = NodePath.join(stagingDir, ...relativePath.split("/"));
                await NodeFSP.mkdir(NodePath.dirname(target), { recursive: true });
                await NodeFSP.writeFile(target, content);
              }
              const hadExisting = await NodeFSP.lstat(snapshotDir).then(
                () => true,
                () => false,
              );
              if (hadExisting) {
                await NodeFSP.rename(snapshotDir, staleDir);
                movedExistingToStale = true;
              }
              await NodeFSP.rename(stagingDir, snapshotDir);
              if (movedExistingToStale) {
                await NodeFSP.rm(staleDir, { recursive: true, force: true }).catch(() => {});
              }
            },
            catch: (cause) =>
              mapError(cause, "Could not activate the verified App snapshot on disk."),
          }).pipe(
            Effect.tapError(() =>
              Effect.promise(async () => {
                await NodeFSP.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
                if (movedExistingToStale) {
                  await NodeFSP.rename(staleDir, snapshotDir).catch(() => {});
                }
              }).pipe(Effect.ignore),
            ),
          );
          createdSnapshotDir = !movedExistingToStale;
        }

        let createdDataId: AppDataId | null = null;
        let committed = false;
        const cleanupCreatedResources = Effect.gen(function* () {
          // Never delete committed resources on post-commit errors such as detail building or signing (F16).
          if (committed) return;
          if (createdSnapshotDir) {
            yield* Effect.promise(() =>
              NodeFSP.rm(snapshotDir, { recursive: true, force: true }),
            ).pipe(Effect.ignore);
          }
          if (createdDataId) {
            yield* appData.delete({ dataId: createdDataId }).pipe(Effect.ignore);
          }
        });

        const committedDataId = yield* Effect.gen(function* () {
          let dataId: AppDataId;
          if (needsNewDataset) {
            const created = yield* appData
              .create({
                appId: entry.packageId as AppDataId,
                name: entry.defaultDatasetName,
                description: entry.defaultDatasetDescription,
              })
              .pipe(
                Effect.mapError(
                  (error) =>
                    new InstalledAppError({
                      code: "install_failed",
                      message: `Could not create isolated storage for this App: ${error.message}`,
                    }),
                ),
              );
            createdDataId = created.dataId;
            dataId = created.dataId;
          } else {
            dataId = resolvedExistingDataId!;
          }

          const now = nowIso();
          const manifestJson = encodeManifestJson(verified.manifest);
          const browserOrigin = verified.manifest.browser?.origin ?? null;
          const observeFingerprint =
            verified.observeFingerprint ??
            (verified.manifest.browser
              ? appBrowserObserveFingerprint(verified.manifest.browser)
              : null);

          // Atomically commit installation state, snapshot metadata, and dataset schema floor in one transaction (F14).
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                const activeDataRows = yield* sql<{ readonly schema_version: number }>`
                  SELECT schema_version FROM bottega_app_data
                  WHERE data_id = ${dataId} AND status = 'active'
                  LIMIT 1
                `;
                if (activeDataRows.length === 0) {
                  return yield* new InstalledAppError({
                    code: "data_unavailable",
                    message: "The target Space dataset is no longer active.",
                  });
                }
                const currentFloor = Number(activeDataRows[0]?.schema_version ?? 0);
                if (verified.schemaVersion < currentFloor) {
                  return yield* new InstalledAppError({
                    code: "schema_incompatible",
                    message:
                      "This package version uses an older incompatible database schema and cannot open this dataset.",
                  });
                }
                const nextFloor = Math.max(currentFloor, verified.schemaVersion);
                yield* sql`
                  UPDATE bottega_app_data
                  SET schema_version = ${nextFloor}, updated_at = ${now}
                  WHERE data_id = ${dataId} AND status = 'active'
                `;
                if (existing) {
                  yield* sql`
                    UPDATE bottega_installed_apps
                    SET name = ${verified.manifest.name},
                        description = ${verified.manifest.description},
                        icon = ${verified.manifest.icon ?? entry.icon},
                        publisher = ${entry.publisher},
                        repo = ${entry.repo},
                        repo_id = ${entry.repoId},
                        active_snapshot_id = ${snapshotId},
                        active_version = ${release.version},
                        active_release_tag = ${release.releaseTag},
                        active_sha256 = ${verified.sha256},
                        data_id = ${dataId},
                        browser_origin = ${browserOrigin},
                        observe_fingerprint = ${observeFingerprint},
                        manifest_json = ${manifestJson},
                        updated_at = ${now}
                    WHERE installation_id = ${installationId}
                  `;
                } else {
                  yield* sql`
                    INSERT INTO bottega_installed_apps (
                      installation_id, package_id, name, description, icon, publisher, repo, repo_id,
                      active_snapshot_id, active_version, active_release_tag, active_sha256,
                      data_id, pinned, browser_origin, observe_fingerprint, manifest_json,
                      installed_at, updated_at
                    ) VALUES (
                      ${installationId}, ${entry.packageId}, ${verified.manifest.name},
                      ${verified.manifest.description}, ${verified.manifest.icon ?? entry.icon},
                      ${entry.publisher}, ${entry.repo}, ${entry.repoId},
                      ${snapshotId}, ${release.version}, ${release.releaseTag}, ${verified.sha256},
                      ${dataId}, 0, ${browserOrigin}, ${observeFingerprint}, ${manifestJson},
                      ${now}, ${now}
                    )
                  `;
                }
                yield* sql`
                  INSERT OR REPLACE INTO bottega_installed_app_snapshots (
                    installation_id, snapshot_id, version, release_tag, sha256,
                    schema_version, observe_fingerprint, release_notes, manifest_json, installed_at
                  ) VALUES (
                    ${installationId}, ${snapshotId}, ${release.version}, ${release.releaseTag},
                    ${verified.sha256}, ${verified.schemaVersion}, ${observeFingerprint},
                    ${release.releaseNotes}, ${manifestJson}, ${now}
                  )
                `;
              }),
            )
            .pipe(
              Effect.mapError((cause) => mapError(cause, "Could not record installed App state.")),
            );
          committed = true;
          return dataId;
        }).pipe(Effect.tapError(() => cleanupCreatedResources));

        // Invalidate cached asset grants whenever dataset binding changed.
        if (existing && existing.data_id !== committedDataId) {
          yield* Cache.invalidateAll(assetMounts);
        }

        const updatedRow = yield* getRowById(installationId);
        if (!updatedRow) {
          return yield* new InstalledAppError({
            code: "install_failed",
            message: "Installed App record disappeared after commit.",
          });
        }
        emitChange({
          kind: existing ? "updated" : "installed",
          installationId,
          packageId: entry.packageId as InstalledAppPackageId,
        });
        return yield* buildDetail(updatedRow, input.embedOrigin);
      }),
    );
  });

  const checkUpdate = Effect.fn("InstalledAppService.checkUpdate")(function* (
    input: InstalledAppCheckUpdateInput,
  ) {
    const existing = yield* getRowById(input.installationId);
    if (!existing) {
      return yield* new InstalledAppError({
        code: "not_found",
        message: "This installed App could not be found.",
      });
    }
    return yield* previewInstall({
      packageId: existing.package_id as InstalledAppPreviewInput["packageId"],
    });
  });

  const rollback = Effect.fn("InstalledAppService.rollback")(function* (
    input: InstalledAppRollbackInput,
  ) {
    const initial = yield* getRowById(input.installationId);
    if (!initial) {
      return yield* new InstalledAppError({
        code: "not_found",
        message: "This installed App could not be found.",
      });
    }
    return yield* lock.withLock(
      `pkg:${initial.package_id}`,
      Effect.gen(function* () {
        const existing = yield* getRowById(input.installationId);
        if (!existing) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "This installed App could not be found.",
          });
        }
        const datasetState = yield* inspectBoundDataset(existing.data_id as AppDataId);
        if (datasetState.status === "deleted") {
          return yield* new InstalledAppError({
            code: "data_unavailable",
            message:
              "This App's Space dataset was deleted. Reconnect or create a replacement dataset before switching versions.",
          });
        }
        const activeDataset = datasetState.dataset;
        const snapshots = yield* getSnapshotsForInstallation(input.installationId);
        const target = snapshots.find((snap) => snap.snapshot_id === input.snapshotId);
        const active = snapshots.find((snap) => snap.snapshot_id === existing.active_snapshot_id);
        if (!target) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "The requested historical snapshot could not be found.",
          });
        }
        const requiredSchemaFloor = Math.max(
          active?.schema_version ?? 0,
          activeDataset.schemaVersion,
        );
        if (target.schema_version < requiredSchemaFloor) {
          return yield* new InstalledAppError({
            code: "schema_incompatible",
            message:
              "Cannot roll back to an older version that is incompatible with the current database schema.",
          });
        }
        const snapshotDir = NodePath.join(rootDir, existing.installation_id, target.snapshot_id);
        const targetManifest = decodeManifestJson(target.manifest_json);
        yield* checkDatasetClient(targetManifest, input.embedOrigin);
        const entryFile = NodePath.join(snapshotDir, ...targetManifest.entry.split("/"));
        const existsOnDisk = yield* Effect.tryPromise({
          try: async () => {
            const stat = await NodeFSP.lstat(entryFile);
            return stat.isFile() && !stat.isSymbolicLink();
          },
          catch: () => mapError(null),
        }).pipe(Effect.orElseSucceed(() => false));
        if (!existsOnDisk) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "The historical snapshot files are no longer available on disk.",
          });
        }

        const now = nowIso();
        const browserOrigin = targetManifest.browser?.origin ?? null;
        yield* sql`
          UPDATE bottega_installed_apps
          SET name = ${targetManifest.name},
              description = ${targetManifest.description},
              icon = ${targetManifest.icon ?? existing.icon},
              active_snapshot_id = ${target.snapshot_id},
              active_version = ${target.version},
              active_release_tag = ${target.release_tag},
              active_sha256 = ${target.sha256},
              browser_origin = ${browserOrigin},
              observe_fingerprint = ${target.observe_fingerprint},
              manifest_json = ${target.manifest_json},
              updated_at = ${now}
          WHERE installation_id = ${existing.installation_id}
        `.pipe(Effect.mapError((cause) => mapError(cause, "Could not switch App snapshot.")));

        const updatedRow = yield* getRowById(existing.installation_id);
        if (!updatedRow) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "This installed App could not be found.",
          });
        }
        emitChange({
          kind: "rolled_back",
          installationId: existing.installation_id as InstalledAppId,
          packageId: existing.package_id as InstalledAppPackageId,
        });
        return yield* buildDetail(updatedRow, input.embedOrigin);
      }),
    );
  });

  const pin = Effect.fn("InstalledAppService.pin")(function* (input: InstalledAppPinInput) {
    const initial = yield* getRowById(input.installationId);
    if (!initial) {
      return yield* new InstalledAppError({
        code: "not_found",
        message: "This installed App could not be found.",
      });
    }
    return yield* lock.withLock(
      `pkg:${initial.package_id}`,
      Effect.gen(function* () {
        const existing = yield* getRowById(input.installationId);
        if (!existing) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "This installed App could not be found.",
          });
        }
        const pinnedInt = input.pinned ? 1 : 0;
        const now = nowIso();
        yield* sql`
          UPDATE bottega_installed_apps
          SET pinned = ${pinnedInt}, updated_at = ${now}
          WHERE installation_id = ${input.installationId}
        `.pipe(Effect.mapError((cause) => mapError(cause)));
        emitChange({
          kind: "pinned",
          installationId: input.installationId,
          packageId: existing.package_id as InstalledAppPackageId,
        });
        return {
          installationId: input.installationId,
          pinned: input.pinned,
        } satisfies InstalledAppPinResult;
      }),
    );
  });

  const uninstall = Effect.fn("InstalledAppService.uninstall")(function* (
    input: InstalledAppUninstallInput,
  ) {
    const initial = yield* getRowById(input.installationId);
    if (!initial) {
      return yield* new InstalledAppError({
        code: "not_found",
        message: "This installed App could not be found.",
      });
    }
    return yield* lock.withLock(
      `pkg:${initial.package_id}`,
      Effect.gen(function* () {
        const existing = yield* getRowById(input.installationId);
        if (!existing) {
          return yield* new InstalledAppError({
            code: "not_found",
            message: "This installed App could not be found.",
          });
        }
        // Delete installation + snapshot rows ONLY. Never delete bottega_app_data or its retention policies.
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM bottega_installed_app_snapshots WHERE installation_id = ${input.installationId}`;
              yield* sql`DELETE FROM bottega_installed_apps WHERE installation_id = ${input.installationId}`;
            }),
          )
          .pipe(Effect.mapError((cause) => mapError(cause, "Could not uninstall App.")));

        yield* Cache.invalidateAll(assetMounts);
        const installDir = NodePath.join(rootDir, existing.installation_id);
        yield* Effect.promise(() => NodeFSP.rm(installDir, { recursive: true, force: true })).pipe(
          Effect.ignore,
        );
        emitChange({
          kind: "uninstalled",
          installationId: existing.installation_id as InstalledAppId,
          packageId: existing.package_id as InstalledAppPackageId,
        });
        return {
          installationId: existing.installation_id as InstalledAppId,
          packageId: existing.package_id as InstalledAppUninstallResult["packageId"],
          preservedDataId: existing.data_id as AppDataId,
        } satisfies InstalledAppUninstallResult;
      }),
    );
  });

  const resolveAssetGrant = Effect.fn("InstalledAppService.resolveAssetGrant")(function* (
    mount: string,
    includeRenewedAssets = false,
    session: Effect.Effect<string | undefined> = Effect.undefined,
  ) {
    const grant = yield* readSignedGrant(mount);
    if (!grant) return undefined;
    if (grant.project) {
      if (
        grant.dataId ||
        !grant.restriction ||
        grant.restriction.clientSurface !== "desktop" ||
        grant.restriction.activationId !== grant.project.activationId ||
        grant.installationId !== grant.project.installationId ||
        grant.snapshotId !== grant.project.snapshotId ||
        !(yield* clients.authorizeRequest(grant.restriction, session, mount))
      )
        return;
      if (Option.isNone(yield* projectApps.authorize(grant.project).pipe(Effect.option))) return;
      const now = yield* Clock.currentTimeMillis;
      if (grant.expiresAt > now) return { ...grant, assetsOnly: false };
      if (includeRenewedAssets) {
        const renewed = Option.getOrUndefined(yield* Cache.getOption(assetMounts, mount));
        if (renewed && renewed.expiresAt > now) return { ...renewed, assetsOnly: true };
      }
      return;
    }
    // Immediately invalidate grants when uninstalled, dataset deleted, or installation bound to a different dataset (F13).
    const activeRow = yield* getRowById(grant.installationId);
    if (!activeRow || activeRow.data_id !== grant.dataId) return undefined;
    const declared = decodeManifestJson(activeRow.manifest_json).supportedClients;
    if (declared || grant.restriction) {
      if (
        !grant.restriction ||
        !declared?.includes(grant.restriction.clientSurface) ||
        activeRow.active_snapshot_id !== grant.snapshotId ||
        !(yield* clients.authorizeRequest(grant.restriction, session, mount))
      )
        return undefined;
    }
    const datasetState = yield* inspectBoundDataset(activeRow.data_id as AppDataId).pipe(
      Effect.orElseSucceed(() => ({ status: "deleted" as const })),
    );
    if (datasetState.status !== "active") return undefined;
    const now = yield* Clock.currentTimeMillis;
    if (grant.expiresAt > now) return { ...grant, assetsOnly: false };
    if (includeRenewedAssets) {
      const cached = Option.getOrUndefined(yield* Cache.getOption(assetMounts, mount));
      if (cached && cached.dataId === activeRow.data_id && cached.expiresAt > now) {
        return { ...cached, assetsOnly: true };
      }
    }
    return undefined;
  });

  const file = Effect.fn("InstalledAppService.file")(function* (
    installationId: InstalledAppId,
    snapshotId: InstalledAppSnapshotId,
    relativePath: string,
    grant?: typeof InstalledAssetGrant.Type,
  ) {
    if (!isRelativePath(relativePath)) return undefined;
    let manifest: AppManifest;
    let snapshotRoot: string;
    if (grant?.project) {
      if (
        installationId !== grant.project.installationId ||
        snapshotId !== grant.project.snapshotId ||
        !grant.restriction ||
        !(yield* clients.active(grant.restriction))
      )
        return;
      const authorized = yield* projectApps.authorize(grant.project);
      manifest = authorized.manifest;
      snapshotRoot = authorized.root;
    } else {
      const activeRow = yield* getRowById(installationId);
      if (!activeRow) return;
      const snapshots = yield* getSnapshotsForInstallation(installationId);
      const snap = snapshots.find((item) => item.snapshot_id === snapshotId);
      if (!snap) return;
      manifest = decodeManifestJson(snap.manifest_json);
      if (manifest.supportedClients && !grant?.restriction) return;
      snapshotRoot = NodePath.resolve(rootDir, installationId, snapshotId);
    }
    const candidate = NodePath.resolve(snapshotRoot, ...relativePath.split("/"));
    if (candidate !== snapshotRoot && !candidate.startsWith(snapshotRoot + NodePath.sep)) {
      return undefined;
    }
    const validFile = yield* Effect.tryPromise({
      try: async () => {
        const stat = await NodeFSP.lstat(candidate);
        if (!stat.isFile() || stat.isSymbolicLink()) return false;
        const realRoot = await NodeFSP.realpath(snapshotRoot);
        const realFile = await NodeFSP.realpath(candidate);
        return realFile.startsWith(realRoot + NodePath.sep);
      },
      catch: () => mapError(null),
    }).pipe(Effect.orElseSucceed(() => false));
    if (!validFile) return undefined;
    return {
      filename: candidate,
      isEntry: relativePath === manifest.entry,
      manifest,
    } satisfies InstalledAppResolvedAsset;
  });

  return InstalledAppService.of({
    openProject,
    connectClient: clients.connect,
    authorizeProject: projectApps.authorize,
    workspaceAuthority: projectApps.workspaceAuthority,
    changeProject: projectApps.change,
    records: projectApps.records,
    recordsSubscribe: projectApps.recordsSubscribe,
    list,
    get,
    previewInstall,
    install,
    checkUpdate,
    rollback,
    pin,
    uninstall,
    resolveAssetGrant,
    file,
    subscribe: () => Stream.fromPubSub(changes),
  });
});

export const layer = Layer.effect(InstalledAppService, make()).pipe(
  Layer.provide(workspaceFilesLayer),
);
