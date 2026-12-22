/**
 * [INPUT]: Effect Schema, shared base identifiers, project metadata, project settings overrides, and Open Artifact type IDs.
 * [OUTPUT]: Shared wire constants, manifest, preflight, capabilities, status, proposal, RPC, Peer HTTP, origin/moved-out notices, closed settings whitelist, and errors for Bottega project move.
 * [POS]: Bottega project move contracts exported via packages/contracts/src/bottega.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import {
  EnvironmentId,
  IsoDateTime,
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "./baseSchemas.ts";
import { OPEN_ARTIFACT_TYPE_IDS } from "./openArtifactTypes.ts";
import { ProjectScript, StoredProjectIcon } from "./project.ts";
import { ProjectSettingsOverrides } from "./settings.ts";

/** Maximum total archive payload accepted by v1 project move (200 MiB). */
export const PROJECT_MOVE_MAX_BYTES = 200 * 1024 * 1024;
/** @public Fixed transfer chunk size for A -> B PeerLink uploads (8 MiB). */
export const PROJECT_MOVE_CHUNK_BYTES = 8 * 1024 * 1024;
/** @public Maximum entry count accepted in a single project move archive. */
export const PROJECT_MOVE_MAX_ENTRIES = 100_000;
/** Route prefix for A -> B dedicated peer HTTP endpoints. */
export const PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX = "/api/peer-link/project-move";
/** MCP tool name exposed to agents for proposing a project move (never starts a move). */
export const BOTTEGA_PROJECT_MOVE_TOOLS = {
  propose: "bottega_project_move_propose",
} as const;

export const ProjectMoveId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u),
).pipe(Schema.brand("ProjectMoveId"));
export type ProjectMoveId = typeof ProjectMoveId.Type;

const Sha256Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
const ProjectMoveAppId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{1,39}$/));
const ProjectMoveOpenArtifactId = Schema.String.check(Schema.isPattern(/^art_[0-9a-z]{10,40}$/));
const ProjectMoveOpenArtifactTypeId = Schema.Literals(OPEN_ARTIFACT_TYPE_IDS);

/** Normalized relative POSIX path inside a project workspace (cross-platform safe, preserves edge spaces). */
export const ProjectMoveRelativePath = NonBlankString.check(
  Schema.isMaxLength(4_096),
  Schema.makeFilter(
    (value) => {
      if (
        value.startsWith("/") ||
        value.endsWith("/") ||
        value.includes("\\") ||
        value.includes(":") ||
        value.includes("\0")
      ) {
        return false;
      }
      return value
        .split("/")
        .every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
    },
    { expected: "a normalized cross-platform relative POSIX path" },
  ),
);
export type ProjectMoveRelativePath = typeof ProjectMoveRelativePath.Type;

const ProjectMoveArtifactRelativeRoot = ProjectMoveRelativePath.check(
  Schema.makeFilter((value) => value.startsWith(".bottega/artifacts/"), {
    expected: "a relative path inside .bottega/artifacts/",
  }),
);

const ProjectMoveFileMode = NonNegativeInt.check(
  Schema.isLessThanOrEqualTo(0o777),
  Schema.makeFilter((mode) => (mode & 0o7000) === 0, {
    expected: "a regular file permission mode without setuid, setgid, or sticky bits",
  }),
);

/** Active outgoing lease phases persisted in `bottega_project_move_outgoing.phase`. */
export const ProjectMoveOutgoingPhase = Schema.Literals([
  "fencing",
  "staging",
  "uploading",
  "commit_pending",
  "cancelling",
  "finalizing",
]);
export type ProjectMoveOutgoingPhase = typeof ProjectMoveOutgoingPhase.Type;

/** Client-visible move lifecycle phases (active outgoing phases plus terminal outcomes). */
export const ProjectMovePhase = Schema.Literals([
  "fencing",
  "staging",
  "uploading",
  "commit_pending",
  "cancelling",
  "finalizing",
  "completed",
  "cancelled",
  "failed",
]);
export type ProjectMovePhase = typeof ProjectMovePhase.Type;

/** Target-side incoming states persisted in `bottega_project_move_incoming.state`. */
export const ProjectMoveIncomingState = Schema.Literals([
  "receiving",
  "committing",
  "dir_moved",
  "committed",
  "aborted",
]);
export type ProjectMoveIncomingState = typeof ProjectMoveIncomingState.Type;

export const ProjectMoveBlockerCode = Schema.Literals([
  "target_unsupported_version",
  "target_offline",
  "target_disconnected",
  "target_read_only",
  "target_permission_denied",
  "move_in_progress",
  "already_moved_out",
  "scratch_project",
  "missing_database",
  "active_threads",
  "external_tracked_folders",
  "nested_bottega_project",
  "git_worktrees_present",
  "git_incomplete_operation",
  "git_corrupt_repository",
  "external_open_artifact",
  "too_large",
  "too_many_entries",
  "unsafe_paths",
  "case_collision",
  "target_insufficient_space",
  "workspace_not_found",
]);
export type ProjectMoveBlockerCode = typeof ProjectMoveBlockerCode.Type;

export const ProjectMoveBlocker = Schema.Struct({
  code: ProjectMoveBlockerCode,
  message: TrimmedNonEmptyString,
  /** Relative or offending paths relevant to the blocker (never file contents). */
  paths: Schema.optionalKey(Schema.Array(NonBlankString)),
  actualBytes: Schema.optionalKey(NonNegativeInt),
  limitBytes: Schema.optionalKey(NonNegativeInt),
  count: Schema.optionalKey(NonNegativeInt),
});
export type ProjectMoveBlocker = typeof ProjectMoveBlocker.Type;

export const ProjectMoveSkippedReason = Schema.Literals([
  "cache_directory",
  "env_file",
  "local_agent_config",
  "symlink",
  "hardlink",
  "special_file",
  "runtime_temp",
  "git_hooks",
]);
export type ProjectMoveSkippedReason = typeof ProjectMoveSkippedReason.Type;

export const ProjectMoveSkippedItem = Schema.Struct({
  /** Relative POSIX path inside the workspace root (paths only, never contents). */
  path: NonBlankString,
  reason: ProjectMoveSkippedReason,
  /** True when the skipped path lives inside `.bottega/apps/` and may affect an App. */
  insideApp: Schema.optionalKey(Schema.Boolean),
  sizeBytes: Schema.optionalKey(NonNegativeInt),
});
export type ProjectMoveSkippedItem = typeof ProjectMoveSkippedItem.Type;

export const ProjectMoveLargestEntry = Schema.Struct({
  path: NonBlankString,
  kind: Schema.Literals(["file", "directory"]),
  sizeBytes: NonNegativeInt,
});
export type ProjectMoveLargestEntry = typeof ProjectMoveLargestEntry.Type;

/**
 * Desensitized Open Artifact metadata carried in `ProjectMoveManifest`.
 * Strips source-machine absolute paths, `owner`, `createdBy`, and `share`.
 */
export const SanitizedOpenArtifactRecord = Schema.Struct({
  id: ProjectMoveOpenArtifactId,
  type: ProjectMoveOpenArtifactTypeId,
  typeSource: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  typeRelease: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  relativeRoot: ProjectMoveArtifactRelativeRoot,
  title: Schema.String.check(Schema.isMaxLength(500)),
  pinnedAt: Schema.NullOr(IsoDateTime),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  agentSeenAt: Schema.optionalKey(Schema.NullOr(IsoDateTime)),
  lastUserEditAt: Schema.optionalKey(Schema.NullOr(IsoDateTime)),
});
export type SanitizedOpenArtifactRecord = typeof SanitizedOpenArtifactRecord.Type;

/**
 * Closed whitelist of project-scoped server settings safe to copy across machines.
 * Strictly excludes permissions (`defaultRuntimeMode`, `enableAgentBrowserAccess`,
 * `enableAgentDeviceAccess`), all model selections, `providerInstances`, `mcpServers`,
 * `disabledSkills`, `defaultAutoPull`, and `defaultProjectScripts`.
 */
export const PROJECT_MOVE_SETTINGS_WHITELIST_KEYS = [
  "defaultThreadEnvMode",
  "threadTitleInstructions",
  "reviewGuideInstructions",
  "sourceControlWritingStyle",
  "removeAgentCreditsOnMerge",
  "branchNamingMode",
  "branchNamePrefix",
  "branchNameInstructions",
  "pullRequestMergeMethod",
  "sidebarAutoSettleOnMerge",
  "sidebarAutoSettleAfterDays",
  "sidebarAutoSettleKeepPullRequests",
  "speechProjectCustomWords",
] as const;
export type ProjectMoveSettingsWhitelistKey = (typeof PROJECT_MOVE_SETTINGS_WHITELIST_KEYS)[number];

const projectMoveSettingsWhitelistFields = {
  defaultThreadEnvMode: ProjectSettingsOverrides.fields.defaultThreadEnvMode,
  threadTitleInstructions: ProjectSettingsOverrides.fields.threadTitleInstructions,
  reviewGuideInstructions: ProjectSettingsOverrides.fields.reviewGuideInstructions,
  sourceControlWritingStyle: ProjectSettingsOverrides.fields.sourceControlWritingStyle,
  removeAgentCreditsOnMerge: ProjectSettingsOverrides.fields.removeAgentCreditsOnMerge,
  branchNamingMode: ProjectSettingsOverrides.fields.branchNamingMode,
  branchNamePrefix: ProjectSettingsOverrides.fields.branchNamePrefix,
  branchNameInstructions: ProjectSettingsOverrides.fields.branchNameInstructions,
  pullRequestMergeMethod: ProjectSettingsOverrides.fields.pullRequestMergeMethod,
  sidebarAutoSettleOnMerge: ProjectSettingsOverrides.fields.sidebarAutoSettleOnMerge,
  sidebarAutoSettleAfterDays: ProjectSettingsOverrides.fields.sidebarAutoSettleAfterDays,
  sidebarAutoSettleKeepPullRequests:
    ProjectSettingsOverrides.fields.sidebarAutoSettleKeepPullRequests,
  speechProjectCustomWords: ProjectSettingsOverrides.fields.speechProjectCustomWords,
} satisfies Record<ProjectMoveSettingsWhitelistKey, unknown>;

export const ProjectMoveSettingsWhitelist = Schema.Struct(projectMoveSettingsWhitelistFields);
export type ProjectMoveSettingsWhitelist = typeof ProjectMoveSettingsWhitelist.Type;

/** Extracts only explicitly set whitelisted keys from a project's server setting overrides. */
export function pickProjectMoveSettingsWhitelist(
  overrides: ProjectSettingsOverrides | undefined,
): ProjectMoveSettingsWhitelist {
  if (overrides === undefined) return {};
  const result: Record<string, unknown> = {};
  for (const key of PROJECT_MOVE_SETTINGS_WHITELIST_KEYS) {
    if (Object.hasOwn(overrides, key) && overrides[key] !== undefined) {
      result[key] = overrides[key];
    }
  }
  return result as ProjectMoveSettingsWhitelist;
}

const ProjectMoveManifestDatabase = Schema.Struct({
  hasDatabase: Schema.Boolean,
  sha256: Schema.optionalKey(Sha256Hex),
  sizeBytes: Schema.optionalKey(NonNegativeInt),
  pinnedTables: Schema.Array(
    Schema.Struct({
      name: NonBlankString,
      tableId: Schema.optionalKey(TrimmedNonEmptyString),
    }),
  ),
}).check(
  Schema.makeFilter(
    (database) =>
      database.hasDatabase
        ? database.sha256 !== undefined && database.sizeBytes !== undefined
        : database.sha256 === undefined && database.sizeBytes === undefined,
    {
      expected: "database sha256 and sizeBytes present if and only if hasDatabase is true",
    },
  ),
);

const ProjectMoveManifestGit = Schema.Struct({
  included: Schema.Boolean,
  strippedForGitlessTarget: Schema.Boolean,
  strippedCheckpointRefs: NonNegativeInt,
}).check(
  Schema.makeFilter((git) => !(git.included && git.strippedForGitlessTarget), {
    expected: "git cannot be both included and strippedForGitlessTarget",
  }),
);

const FORBIDDEN_SQLITE_SIDECAR_PATHS: ReadonlySet<string> = new Set([
  ".bottega/data.db-wal",
  ".bottega/data.db-shm",
  ".bottega/data.db-journal",
]);

export const ProjectMoveManifest = Schema.Struct({
  version: Schema.Literal(1),
  moveId: ProjectMoveId,
  sourceEnvironmentId: EnvironmentId,
  sourceLabel: TrimmedNonEmptyString,
  sourceProjectId: ProjectId,
  project: Schema.Struct({
    title: TrimmedNonEmptyString,
    hasCustomTitle: Schema.Boolean,
    projectIcon: Schema.NullOr(StoredProjectIcon),
    pinnedAt: Schema.NullOr(IsoDateTime),
  }),
  database: ProjectMoveManifestDatabase,
  git: ProjectMoveManifestGit,
  publishedApps: Schema.Array(
    Schema.Struct({
      appId: ProjectMoveAppId,
      currentLabel: TrimmedNonEmptyString,
      entry: ProjectMoveRelativePath,
      manifestSha256: Sha256Hex,
      entrySha256: Sha256Hex,
    }),
  ),
  openArtifacts: Schema.Array(SanitizedOpenArtifactRecord),
  settingsWhitelist: ProjectMoveSettingsWhitelist,
  deferredConfirmation: Schema.Struct({
    disabledScripts: Schema.Array(ProjectScript),
    hadAutoPull: Schema.Boolean,
    sharedAgentConfigPaths: Schema.Array(ProjectMoveRelativePath),
  }),
  files: Schema.Array(
    Schema.Struct({
      path: ProjectMoveRelativePath,
      sizeBytes: NonNegativeInt,
      sha256: Sha256Hex,
      mode: ProjectMoveFileMode,
    }),
  ).check(Schema.isMaxLength(PROJECT_MOVE_MAX_ENTRIES)),
  totalArchiveBytes: NonNegativeInt.check(Schema.isLessThanOrEqualTo(PROJECT_MOVE_MAX_BYTES)),
}).check(
  Schema.makeFilter((manifest) => {
    let dbFileMatches = 0;
    let dbFileSha256: string | undefined;
    let dbFileSizeBytes: number | undefined;
    for (const file of manifest.files) {
      if (FORBIDDEN_SQLITE_SIDECAR_PATHS.has(file.path)) {
        return `files must not include SQLite sidecar ${file.path}`;
      }
      if (file.path === ".bottega/data.db") {
        dbFileMatches += 1;
        dbFileSha256 = file.sha256;
        dbFileSizeBytes = file.sizeBytes;
      }
    }
    if (manifest.database.hasDatabase) {
      if (dbFileMatches !== 1) {
        return "files must include exactly one .bottega/data.db entry when database.hasDatabase is true";
      }
      if (
        dbFileSha256 !== manifest.database.sha256 ||
        dbFileSizeBytes !== manifest.database.sizeBytes
      ) {
        return "database metadata must match the .bottega/data.db entry in files";
      }
      return true;
    }
    if (dbFileMatches > 0) {
      return "files must not include .bottega/data.db when database.hasDatabase is false";
    }
    return true;
  }),
);
export type ProjectMoveManifest = typeof ProjectMoveManifest.Type;

export const ProjectMoveCapabilitiesResult = Schema.Struct({
  maxBytes: PositiveInt,
  chunkSize: PositiveInt,
  maxEntries: Schema.optionalKey(PositiveInt),
  gitAvailable: Schema.Boolean,
  existingProjectTitles: Schema.Array(TrimmedNonEmptyString),
  existingRepositoryCanonicalKeys: Schema.Array(TrimmedNonEmptyString),
});
export type ProjectMoveCapabilitiesResult = typeof ProjectMoveCapabilitiesResult.Type;

export const ProjectMoveErrorCode = Schema.Literals([
  "origin_not_allowed",
  "unauthorized",
  "link_revoked",
  "read_only_link",
  "move_tombstoned",
  "incomplete_chunks",
  "commit_in_progress",
  "move_in_progress",
  "chunk_hash_mismatch",
  "too_large",
  "insufficient_space",
  "invalid_archive",
  "invalid_manifest",
  "not_found",
  "project_not_found",
  "project_move_in_progress",
  "project_moved_out",
  "preflight_stale",
  "preflight_blocked",
  "mcp_forbidden",
  "workspace_modified",
  "target_unsupported_version",
  "target_unreachable",
  "invalid_state",
  "invalid_request",
  "internal_error",
]);
export type ProjectMoveErrorCode = typeof ProjectMoveErrorCode.Type;

export const ProjectMoveStatus = Schema.Struct({
  moveId: ProjectMoveId,
  projectId: ProjectId,
  projectTitle: TrimmedNonEmptyString,
  sourceEnvironmentId: EnvironmentId,
  sourceLabel: TrimmedNonEmptyString,
  targetEnvironmentId: EnvironmentId,
  targetLabel: TrimmedNonEmptyString,
  phase: ProjectMovePhase,
  cancelRequested: Schema.Boolean,
  stripGit: Schema.Boolean,
  totalBytes: NonNegativeInt,
  chunkSize: PositiveInt,
  uploadedChunks: NonNegativeInt,
  totalChunks: NonNegativeInt,
  targetProjectId: Schema.NullOr(ProjectId),
  lastErrorCode: Schema.optionalKey(Schema.NullOr(ProjectMoveErrorCode)),
  lastError: Schema.NullOr(Schema.String),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ProjectMoveStatus = typeof ProjectMoveStatus.Type;

export const ProjectMovePreflightResult = Schema.Struct({
  projectId: ProjectId,
  sourceEnvironmentId: EnvironmentId,
  sourceLabel: TrimmedNonEmptyString,
  projectTitle: TrimmedNonEmptyString,
  targetEnvironmentId: EnvironmentId,
  targetLabel: TrimmedNonEmptyString,
  canProceed: Schema.Boolean,
  preflightFingerprint: TrimmedNonEmptyString,
  blockers: Schema.Array(ProjectMoveBlocker),
  estimatedBytes: NonNegativeInt,
  maxBytes: PositiveInt,
  entryCount: NonNegativeInt,
  largestEntries: Schema.Array(ProjectMoveLargestEntry),
  skippedItems: Schema.Array(ProjectMoveSkippedItem),
  sharedAgentConfigPaths: Schema.Array(ProjectMoveRelativePath),
  hasDatabase: Schema.Boolean,
  hasGit: Schema.Boolean,
  gitAvailable: Schema.Boolean,
  requiresGitChoice: Schema.Boolean,
  sameTitleOnTarget: Schema.Boolean,
  sameRepositoryOnTarget: Schema.Boolean,
  affectedScheduledTaskCount: NonNegativeInt,
  publishedAppCount: NonNegativeInt,
  openArtifactCount: NonNegativeInt,
  openArtifactExternalDependencyNotice: Schema.optionalKey(Schema.Boolean),
  hadAutoPull: Schema.Boolean,
  disabledScriptCount: NonNegativeInt,
  activeMove: Schema.optionalKey(ProjectMoveStatus),
});
export type ProjectMovePreflightResult = typeof ProjectMovePreflightResult.Type;

/** Source-side read-only archive record persisted in `bottega_project_move_moved_out`. */
export const MovedOutProjectNotice = Schema.Struct({
  projectId: ProjectId,
  workspaceRoot: NonBlankString,
  moveId: ProjectMoveId,
  targetEnvironmentId: EnvironmentId,
  targetLabel: TrimmedNonEmptyString,
  targetProjectId: ProjectId,
  movedAt: IsoDateTime,
});
export type MovedOutProjectNotice = typeof MovedOutProjectNotice.Type;

/** Target-side bidirectional origin mapping persisted in `bottega_project_move_origin`. */
export const ProjectMoveOriginMapping = Schema.Struct({
  projectId: ProjectId,
  moveId: ProjectMoveId,
  sourceEnvironmentId: EnvironmentId,
  sourceLabel: TrimmedNonEmptyString,
  sourceProjectId: ProjectId,
  movedAt: IsoDateTime,
  deferredConfirmation: Schema.optionalKey(
    Schema.Struct({
      disabledScripts: Schema.Array(ProjectScript),
      hadAutoPull: Schema.Boolean,
      sharedAgentConfigPaths: Schema.Array(ProjectMoveRelativePath),
    }),
  ),
});
export type ProjectMoveOriginMapping = typeof ProjectMoveOriginMapping.Type;

export const ProjectMoveProposalStatus = Schema.Literals([
  "pending",
  "waiting_turn_end",
  "started",
  "declined",
  "expired",
]);
export type ProjectMoveProposalStatus = typeof ProjectMoveProposalStatus.Type;

export const ProjectMovePreflightInput = Schema.Struct({
  projectId: ProjectId,
  targetEnvironmentId: EnvironmentId,
  stripGit: Schema.optionalKey(Schema.Boolean),
});
export type ProjectMovePreflightInput = typeof ProjectMovePreflightInput.Type;

export const ProjectMoveStartInput = Schema.Struct({
  projectId: ProjectId,
  targetEnvironmentId: EnvironmentId,
  stripGit: Schema.optionalKey(Schema.Boolean),
  preflightFingerprint: TrimmedNonEmptyString,
});
export type ProjectMoveStartInput = typeof ProjectMoveStartInput.Type;

export const ProjectMoveCancelInput = Schema.Struct({
  projectId: ProjectId,
  moveId: Schema.optionalKey(ProjectMoveId),
});
export type ProjectMoveCancelInput = typeof ProjectMoveCancelInput.Type;

export const ProjectMoveRecheckInput = Schema.Struct({
  projectId: ProjectId,
  moveId: Schema.optionalKey(ProjectMoveId),
});
export type ProjectMoveRecheckInput = typeof ProjectMoveRecheckInput.Type;

export const ProjectMoveGetStatusInput = Schema.Struct({
  projectId: ProjectId,
});
export type ProjectMoveGetStatusInput = typeof ProjectMoveGetStatusInput.Type;

export const ProjectMoveStreamEvent = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("snapshot"),
    moves: Schema.Array(ProjectMoveStatus),
    movedOut: Schema.Array(MovedOutProjectNotice),
  }),
  Schema.Struct({
    kind: Schema.Literal("status"),
    status: ProjectMoveStatus,
  }),
  Schema.Struct({
    kind: Schema.Literal("moved_out"),
    notice: MovedOutProjectNotice,
  }),
]);
export type ProjectMoveStreamEvent = typeof ProjectMoveStreamEvent.Type;

export const ProjectMoveListMovedOutResult = Schema.Struct({
  projects: Schema.Array(MovedOutProjectNotice),
});
export type ProjectMoveListMovedOutResult = typeof ProjectMoveListMovedOutResult.Type;

export const ProjectMoveListOriginsResult = Schema.Struct({
  origins: Schema.Array(ProjectMoveOriginMapping),
});
export type ProjectMoveListOriginsResult = typeof ProjectMoveListOriginsResult.Type;

export const ProjectMoveExportReadOnlyArchiveInput = Schema.Struct({
  projectId: ProjectId,
  destinationPath: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ProjectMoveExportReadOnlyArchiveInput =
  typeof ProjectMoveExportReadOnlyArchiveInput.Type;

export const ProjectMoveExportReadOnlyArchiveResult = Schema.Struct({
  archivePath: NonBlankString,
  sizeBytes: NonNegativeInt,
  sha256: Sha256Hex,
  entryCount: NonNegativeInt,
});
export type ProjectMoveExportReadOnlyArchiveResult =
  typeof ProjectMoveExportReadOnlyArchiveResult.Type;

export const ProjectMoveAcceptProposalInput = Schema.Struct({
  threadId: ThreadId,
  turnItemId: TurnItemId,
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  stripGit: Schema.optionalKey(Schema.Boolean),
});
export type ProjectMoveAcceptProposalInput = typeof ProjectMoveAcceptProposalInput.Type;

export const ProjectMoveAcceptProposalResult = Schema.Struct({
  status: Schema.Literals(["waiting_turn_end", "started"]),
  move: Schema.optionalKey(ProjectMoveStatus),
});
export type ProjectMoveAcceptProposalResult = typeof ProjectMoveAcceptProposalResult.Type;

export const ProjectMoveDeclineProposalInput = Schema.Struct({
  threadId: ThreadId,
  turnItemId: TurnItemId,
});
export type ProjectMoveDeclineProposalInput = typeof ProjectMoveDeclineProposalInput.Type;

export const ProjectMovePeerInitRequest = Schema.Struct({
  moveId: ProjectMoveId,
  manifest: ProjectMoveManifest,
  chunkSize: PositiveInt,
  totalChunks: NonNegativeInt,
});
export type ProjectMovePeerInitRequest = typeof ProjectMovePeerInitRequest.Type;

export const ProjectMovePeerInitResponse = Schema.Struct({
  moveId: ProjectMoveId,
  state: ProjectMoveIncomingState,
  receivedChunks: Schema.Array(NonNegativeInt),
  targetProjectId: Schema.optionalKey(ProjectId),
});
export type ProjectMovePeerInitResponse = typeof ProjectMovePeerInitResponse.Type;

export const ProjectMovePeerChunkResponse = Schema.Struct({
  moveId: ProjectMoveId,
  index: NonNegativeInt,
  sha256: Sha256Hex,
  sizeBytes: NonNegativeInt,
});
export type ProjectMovePeerChunkResponse = typeof ProjectMovePeerChunkResponse.Type;

export const ProjectMovePeerCommitResponse = Schema.Struct({
  moveId: ProjectMoveId,
  state: Schema.Literals(["committing", "committed"]),
  targetProjectId: Schema.optionalKey(ProjectId),
});
export type ProjectMovePeerCommitResponse = typeof ProjectMovePeerCommitResponse.Type;

export const ProjectMovePeerStatusResponse = Schema.Struct({
  moveId: ProjectMoveId,
  state: Schema.Literals([
    "not_found",
    "receiving",
    "committing",
    "dir_moved",
    "committed",
    "aborted",
  ]),
  targetProjectId: Schema.optionalKey(ProjectId),
  receivedChunks: Schema.optionalKey(Schema.Array(NonNegativeInt)),
  errorCode: Schema.optionalKey(ProjectMoveErrorCode),
  errorMessage: Schema.optionalKey(Schema.String),
});
export type ProjectMovePeerStatusResponse = typeof ProjectMovePeerStatusResponse.Type;

export const ProjectMovePeerAbortResponse = Schema.Struct({
  moveId: ProjectMoveId,
  state: Schema.Literals(["aborted", "committed"]),
  targetProjectId: Schema.optionalKey(ProjectId),
});
export type ProjectMovePeerAbortResponse = typeof ProjectMovePeerAbortResponse.Type;

export class ProjectMoveError extends Schema.TaggedError<ProjectMoveError>()("ProjectMoveError", {
  code: ProjectMoveErrorCode,
  message: Schema.String,
  moveId: Schema.optionalKey(ProjectMoveId),
  blockers: Schema.optionalKey(Schema.Array(ProjectMoveBlocker)),
}) {}

export class ProjectMovedOutError extends Schema.TaggedError<ProjectMovedOutError>()(
  "ProjectMovedOutError",
  {
    notice: MovedOutProjectNotice,
    message: Schema.String,
  },
) {}

export class ProjectMoveInProgressError extends Schema.TaggedError<ProjectMoveInProgressError>()(
  "ProjectMoveInProgressError",
  {
    projectId: ProjectId,
    moveId: ProjectMoveId,
    targetLabel: TrimmedNonEmptyString,
    message: Schema.String,
  },
) {}
