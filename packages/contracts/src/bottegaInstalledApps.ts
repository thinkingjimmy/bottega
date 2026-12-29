/**
 * [INPUT]: Effect Schema, shared Bottega primitives, AppManifest, and AppDataId.
 * [OUTPUT]: Shared schemas and RPC payload/result contracts for installable external Apps (`installedApps.*`), public release preview, version rollback, and uninstall lifecycle.
 * [POS]: Shared wire contract between server InstalledAppService, AppAssets, client-runtime, and desktop/web clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { ProjectId, IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { AppDataId } from "./bottegaAppData.ts";

const bounded = (minimum: number, maximum: number) =>
  Schema.String.check(Schema.isMinLength(minimum), Schema.isMaxLength(maximum));

export const InstalledAppId = Schema.String.check(Schema.isPattern(/^inst_[a-zA-Z0-9_-]{8,48}$/));
export type InstalledAppId = typeof InstalledAppId.Type;

export const InstalledAppPackageId = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9-]{1,39}$/),
);
export type InstalledAppPackageId = typeof InstalledAppPackageId.Type;

export const InstalledAppSnapshotId = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9_-]{8,64}$/),
);
export type InstalledAppSnapshotId = typeof InstalledAppSnapshotId.Type;

export const InstalledAppVersion = Schema.String.check(
  Schema.isPattern(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?$/),
);
export type InstalledAppVersion = typeof InstalledAppVersion.Type;

export const InstalledAppSha256 = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));
export type InstalledAppSha256 = typeof InstalledAppSha256.Type;

const InstalledAppEmbedOrigin = bounded(1, 512).check(
  Schema.makeFilter(
    (value) => {
      try {
        const url = new URL(value);
        return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
      } catch {
        return false;
      }
    },
    { expected: "an HTTP or HTTPS origin" },
  ),
);

export const InstalledAppErrorCode = Schema.Literals([
  "unsupported_client",
  "not_in_allowlist",
  "invalid_link",
  "release_not_found",
  "checksum_mismatch",
  "bundle_invalid",
  "client_version_too_old",
  "schema_incompatible",
  "data_unavailable",
  "conflict",
  "installation_changed",
  "not_found",
  "network_error",
  "install_failed",
]);
export type InstalledAppErrorCode = typeof InstalledAppErrorCode.Type;

export class InstalledAppError extends Schema.TaggedError<InstalledAppError>()(
  "InstalledAppError",
  {
    code: InstalledAppErrorCode,
    message: Schema.String,
  },
) {}

export const InstalledAppDatasetCandidate = Schema.Struct({
  dataId: AppDataId,
  name: TrimmedNonEmptyString,
  description: Schema.String,
  timeZone: TrimmedNonEmptyString,
  updatedAt: IsoDateTime,
});
export type InstalledAppDatasetCandidate = typeof InstalledAppDatasetCandidate.Type;

export const InstalledAppSnapshotSummary = Schema.Struct({
  snapshotId: InstalledAppSnapshotId,
  version: InstalledAppVersion,
  releaseTag: TrimmedNonEmptyString,
  sha256: InstalledAppSha256,
  schemaVersion: NonNegativeInt,
  observeFingerprint: Schema.NullOr(Schema.String),
  releaseNotes: Schema.String,
  installedAt: IsoDateTime,
  active: Schema.Boolean,
});
export type InstalledAppSnapshotSummary = typeof InstalledAppSnapshotSummary.Type;

export const InstalledAppAlreadyInstalledInfo = Schema.Struct({
  installationId: InstalledAppId,
  version: InstalledAppVersion,
  snapshotId: InstalledAppSnapshotId,
  isSameVersion: Schema.Boolean,
  isDowngrade: Schema.Boolean,
  observeScopeChanged: Schema.Boolean,
  dataId: AppDataId,
  dataUnavailable: Schema.optionalKey(Schema.Boolean),
});
export type InstalledAppAlreadyInstalledInfo = typeof InstalledAppAlreadyInstalledInfo.Type;

export const InstalledAppPreviewResult = Schema.Struct({
  kind: Schema.optionalKey(Schema.Literals(["dataset", "project"])),
  projectInstall: Schema.optionalKey(
    Schema.Struct({
      installationId: InstalledAppId,
      snapshotId: InstalledAppSnapshotId,
      version: InstalledAppVersion,
      sha256: InstalledAppSha256,
      isDowngrade: Schema.Boolean,
    }),
  ),
  packageId: InstalledAppPackageId,
  displayName: TrimmedNonEmptyString,
  description: Schema.String,
  icon: Schema.String,
  publisher: TrimmedNonEmptyString,
  repo: TrimmedNonEmptyString,
  repoUrl: TrimmedNonEmptyString,
  version: InstalledAppVersion,
  releaseTag: TrimmedNonEmptyString,
  releaseUrl: TrimmedNonEmptyString,
  releaseNotes: Schema.String,
  assetName: TrimmedNonEmptyString,
  assetSize: NonNegativeInt,
  sha256: InstalledAppSha256,
  minClientVersion: TrimmedNonEmptyString,
  clientCompatible: Schema.Boolean,
  browserOrigin: Schema.NullOr(Schema.String),
  observePaths: Schema.Array(Schema.String),
  datasetLabel: Schema.optionalKey(TrimmedNonEmptyString),
  alreadyInstalled: Schema.optionalKey(InstalledAppAlreadyInstalledInfo),
  existingDataCandidates: Schema.Array(InstalledAppDatasetCandidate),
}).check(
  Schema.makeFilter(
    (preview) =>
      preview.kind === "project"
        ? preview.datasetLabel === undefined &&
          preview.alreadyInstalled === undefined &&
          preview.existingDataCandidates.length === 0 &&
          preview.browserOrigin === null &&
          preview.observePaths.length === 0
        : preview.datasetLabel !== undefined && preview.projectInstall === undefined,
    { expected: "a project preview or a labeled dataset preview" },
  ),
);
export type InstalledAppPreviewResult = typeof InstalledAppPreviewResult.Type;

export const InstalledAppSummary = Schema.Struct({
  installationId: InstalledAppId,
  packageId: InstalledAppPackageId,
  name: TrimmedNonEmptyString,
  description: Schema.String,
  icon: Schema.String,
  publisher: TrimmedNonEmptyString,
  repo: TrimmedNonEmptyString,
  version: InstalledAppVersion,
  releaseTag: TrimmedNonEmptyString,
  snapshotId: InstalledAppSnapshotId,
  sha256: InstalledAppSha256,
  dataId: AppDataId,
  dataUnavailable: Schema.optionalKey(Schema.Boolean),
  pinned: Schema.Boolean,
  browserOrigin: Schema.NullOr(Schema.String),
  installedAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type InstalledAppSummary = typeof InstalledAppSummary.Type;

export const ProjectDirectoryRule = Schema.Struct({
  directory: bounded(1, 512),
  effect: Schema.Literals(["include", "exclude"]),
});
export type ProjectDirectoryRule = typeof ProjectDirectoryRule.Type;
const RecordKey = bounded(1, 1024);
const Revision = bounded(1, 128);
const RecordValues = Schema.Record(
  Schema.String,
  Schema.NullOr(Schema.Union([Schema.Number, Schema.String])),
);
const RecordTable = bounded(1, 80);
export const ProjectRecordRequest = Schema.Union([
  Schema.Struct({
    table: RecordTable,
    operation: Schema.Literal("get"),
    args: Schema.Struct({ key: RecordKey }),
  }),
  Schema.Struct({
    table: RecordTable,
    operation: Schema.Literal("page"),
    args: Schema.Struct({
      after: Schema.optionalKey(RecordKey),
      limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
    }),
  }),
  Schema.Struct({
    table: RecordTable,
    operation: Schema.Literal("put"),
    args: Schema.Struct({
      key: RecordKey,
      expectedRevision: Schema.NullOr(Revision),
      values: RecordValues,
    }),
  }),
  Schema.Struct({
    table: RecordTable,
    operation: Schema.Literal("delete"),
    args: Schema.Struct({ key: RecordKey, expectedRevision: Revision }),
  }),
]);
export type ProjectRecordRequest = typeof ProjectRecordRequest.Type;
export const ProjectRecordsResult = Schema.Struct({
  storage: Schema.Literals(["memory", "project"]),
  records: Schema.Array(
    Schema.Struct({ key: RecordKey, revision: Revision, values: RecordValues }),
  ),
  hasMore: Schema.optionalKey(Schema.Boolean),
});
export type ProjectRecordsResult = typeof ProjectRecordsResult.Type;
const ProjectBindingId = bounded(8, 128);
const ProjectInstallRef = { installationId: InstalledAppId, snapshotId: InstalledAppSnapshotId };
export const ProjectWriteLimit = Schema.Struct({
  operation: Schema.Literals(["writeText", "createBlob"]),
  directory: bounded(1, 4096),
  direct: Schema.Boolean,
  extensions: Schema.Array(Schema.String),
  maxBytes: NonNegativeInt,
});
export type ProjectWriteLimit = typeof ProjectWriteLimit.Type;
export const InstalledProjectSummary = Schema.Struct({
  kind: Schema.Literal("project"),
  icon: Schema.optionalKey(Schema.String),
  repo: Schema.optionalKey(Schema.String),
  canManage: Schema.Boolean,
  ...ProjectInstallRef,
  packageId: InstalledAppPackageId,
  name: TrimmedNonEmptyString,
  version: InstalledAppVersion,
  sha256: InstalledAppSha256,
  supportedClients: Schema.Tuple([Schema.Literal("desktop")]),
  snapshots: Schema.Array(
    Schema.Struct({ snapshotId: InstalledAppSnapshotId, version: InstalledAppVersion }),
  ),
  bindings: Schema.Array(
    Schema.Struct({
      bindingId: ProjectBindingId,
      projectId: ProjectId,
      projectName: Schema.String,
      activationId: ProjectBindingId,
      canRead: Schema.Boolean,
      canWrite: Schema.Boolean,
      pendingRead: Schema.Array(ProjectDirectoryRule),
      pendingWrite: Schema.Array(ProjectDirectoryRule),
    }),
  ),
});
export type InstalledProjectSummary = typeof InstalledProjectSummary.Type;
export const InstalledProjectOpen = Schema.Struct({
  ...ProjectInstallRef,
  bindingId: ProjectBindingId,
  projectId: ProjectId,
  activationId: ProjectBindingId,
  embedOrigin: Schema.optionalKey(InstalledAppEmbedOrigin),
  renewAssetMount: Schema.optionalKey(bounded(1, 2000)),
});
export type InstalledProjectOpen = typeof InstalledProjectOpen.Type;
export const ProjectRecordsInput = Schema.Struct({
  ref: InstalledProjectOpen,
  request: ProjectRecordRequest,
});
export type ProjectRecordsInput = typeof ProjectRecordsInput.Type;
export const ProjectRecordsSubscribe = Schema.Struct({
  ref: InstalledProjectOpen,
  tables: Schema.Array(RecordTable),
});
export type ProjectRecordsSubscribe = typeof ProjectRecordsSubscribe.Type;
export const InstalledProjectChange = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("install"),
    packageId: InstalledAppPackageId,
    version: InstalledAppVersion,
    expectedSha256: InstalledAppSha256,
    previous: Schema.optionalKey(Schema.Struct(ProjectInstallRef)),
  }),
  Schema.Struct({ action: Schema.Literal("prepare"), ...ProjectInstallRef, projectId: ProjectId }),
  Schema.Struct({
    action: Schema.Literal("cancel"),
    ...ProjectInstallRef,
    ticket: ProjectBindingId,
  }),
  Schema.Struct({
    action: Schema.Literal("confirm"),
    ...ProjectInstallRef,
    ticket: ProjectBindingId,
    decision: Schema.Literals(["allow", "view", "decline"]),
  }),
  Schema.Struct({
    action: Schema.Literal("unbind"),
    ...ProjectInstallRef,
    bindingId: ProjectBindingId,
  }),
  Schema.Struct({
    action: Schema.Literal("rollback"),
    ...ProjectInstallRef,
    targetSnapshotId: InstalledAppSnapshotId,
  }),
  Schema.Struct({ action: Schema.Literal("uninstall"), ...ProjectInstallRef }),
]);
export type InstalledProjectChange = typeof InstalledProjectChange.Type;
export const InstalledProjectChangeResult = Schema.Struct({
  installationId: InstalledAppId,
  installation: Schema.optionalKey(InstalledProjectSummary),
  pending: Schema.optionalKey(
    Schema.Struct({
      ticket: ProjectBindingId,
      projectId: ProjectId,
      projectName: Schema.String,
      read: Schema.Array(ProjectDirectoryRule),
      write: Schema.Array(ProjectDirectoryRule),
      writeLimits: Schema.optionalKey(Schema.Array(ProjectWriteLimit)),
      currentRead: Schema.Array(ProjectDirectoryRule),
      currentWrite: Schema.Array(ProjectDirectoryRule),
    }),
  ),
});
export type InstalledProjectChangeResult = typeof InstalledProjectChangeResult.Type;
export const InstalledAppListResult = Schema.Struct({
  projectApps: Schema.optionalKey(Schema.Array(InstalledProjectSummary)),
  apps: Schema.Array(InstalledAppSummary),
});
export type InstalledAppListResult = typeof InstalledAppListResult.Type;

export const InstalledAppPreviewInput = Schema.Struct({
  packageId: InstalledAppPackageId,
  version: Schema.optionalKey(InstalledAppVersion),
});
export type InstalledAppPreviewInput = typeof InstalledAppPreviewInput.Type;

export const InstalledAppInstallInput = Schema.Struct({
  packageId: InstalledAppPackageId,
  version: Schema.optionalKey(InstalledAppVersion),
  expectedSha256: InstalledAppSha256,
  expectNotInstalled: Schema.optionalKey(Schema.Boolean),
  expectedInstallationId: Schema.optionalKey(InstalledAppId),
  expectedSnapshotId: Schema.optionalKey(InstalledAppSnapshotId),
  expectedDataId: Schema.optionalKey(AppDataId),
  dataId: Schema.optionalKey(AppDataId),
  createNewData: Schema.optionalKey(Schema.Boolean),
  embedOrigin: Schema.optionalKey(InstalledAppEmbedOrigin),
});
export type InstalledAppInstallInput = typeof InstalledAppInstallInput.Type;

export const InstalledAppGetInput = Schema.Struct({
  installationId: InstalledAppId,
  embedOrigin: Schema.optionalKey(InstalledAppEmbedOrigin),
  renewAssetMount: Schema.optionalKey(bounded(1, 2_000)),
});
export type InstalledAppGetInput = typeof InstalledAppGetInput.Type;

export const InstalledAppCheckUpdateInput = Schema.Struct({
  installationId: InstalledAppId,
});
export type InstalledAppCheckUpdateInput = typeof InstalledAppCheckUpdateInput.Type;

export const InstalledAppRollbackInput = Schema.Struct({
  installationId: InstalledAppId,
  snapshotId: InstalledAppSnapshotId,
  embedOrigin: Schema.optionalKey(InstalledAppEmbedOrigin),
});
export type InstalledAppRollbackInput = typeof InstalledAppRollbackInput.Type;

export const InstalledAppPinInput = Schema.Struct({
  installationId: InstalledAppId,
  pinned: Schema.Boolean,
});
export type InstalledAppPinInput = typeof InstalledAppPinInput.Type;

export const InstalledAppPinResult = Schema.Struct({
  installationId: InstalledAppId,
  pinned: Schema.Boolean,
});
export type InstalledAppPinResult = typeof InstalledAppPinResult.Type;

export const InstalledAppUninstallInput = Schema.Struct({
  installationId: InstalledAppId,
});
export type InstalledAppUninstallInput = typeof InstalledAppUninstallInput.Type;

export const InstalledAppUninstallResult = Schema.Struct({
  installationId: InstalledAppId,
  packageId: InstalledAppPackageId,
  preservedDataId: AppDataId,
});
export type InstalledAppUninstallResult = typeof InstalledAppUninstallResult.Type;

export const InstalledAppChanged = Schema.Struct({
  kind: Schema.Literals(["installed", "updated", "rolled_back", "pinned", "uninstalled"]),
  installationId: Schema.optionalKey(InstalledAppId),
  packageId: Schema.optionalKey(InstalledAppPackageId),
  at: IsoDateTime,
});
export type InstalledAppChanged = typeof InstalledAppChanged.Type;
