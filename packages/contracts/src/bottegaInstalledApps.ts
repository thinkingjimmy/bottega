/**
 * [INPUT]: Effect Schema, shared Bottega primitives, AppManifest, and AppDataId.
 * [OUTPUT]: Shared schemas and RPC payload/result contracts for installable external Apps (`installedApps.*`), official allowlist preview, version rollback, and uninstall lifecycle.
 * [POS]: Shared wire contract between server InstalledAppService, AppAssets, client-runtime, and desktop/web clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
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
  "not_in_allowlist",
  "invalid_link",
  "repo_mismatch",
  "release_not_immutable",
  "release_not_found",
  "asset_not_found",
  "checksum_mismatch",
  "bundle_invalid",
  "client_version_too_old",
  "schema_incompatible",
  "data_unavailable",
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
  packageId: InstalledAppPackageId,
  displayName: TrimmedNonEmptyString,
  description: Schema.String,
  icon: Schema.String,
  publisher: TrimmedNonEmptyString,
  repo: TrimmedNonEmptyString,
  repoId: NonNegativeInt,
  repoUrl: TrimmedNonEmptyString,
  version: InstalledAppVersion,
  releaseTag: TrimmedNonEmptyString,
  releaseUrl: TrimmedNonEmptyString,
  releaseNotes: Schema.String,
  assetId: NonNegativeInt,
  assetName: TrimmedNonEmptyString,
  assetSize: NonNegativeInt,
  sha256: InstalledAppSha256,
  immutable: Schema.Boolean,
  minClientVersion: TrimmedNonEmptyString,
  clientCompatible: Schema.Boolean,
  browserOrigin: Schema.NullOr(Schema.String),
  observePaths: Schema.Array(Schema.String),
  datasetLabel: TrimmedNonEmptyString,
  alreadyInstalled: Schema.optionalKey(InstalledAppAlreadyInstalledInfo),
  existingDataCandidates: Schema.Array(InstalledAppDatasetCandidate),
});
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

export const InstalledAppListResult = Schema.Struct({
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
