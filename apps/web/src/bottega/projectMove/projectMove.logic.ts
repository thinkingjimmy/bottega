/**
 * [INPUT]: Environment presentations, verified Connect same-account IDs, peer link summaries, preflight results, move statuses, stream events, and RPC failures.
 * [OUTPUT]: Pure logic for strict same-account target eligibility, Step 2 blocker classification, three-stage chunk-accurate progress mapping, recovery vs healthy-verification classification, stream event reduction, localized error mapping, and moved-out error extraction.
 * [POS]: Unit-tested domain logic behind all Web/Desktop project move views, controllers, and stream subscriptions.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentPresentation } from "~/state/environments";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  MovedOutProjectNotice,
  ProjectMoveBlocker,
  ProjectMoveBlockerCode,
  ProjectMoveErrorCode,
  ProjectMovePhase,
  ProjectMovePreflightResult,
  ProjectMoveSkippedItem,
  ProjectMoveStatus,
  ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { msg, type M } from "gt-react";

export type ProjectMoveTargetAvailability =
  | "ready"
  | "offline"
  | "read_only"
  | "disconnected"
  | "unsupported_version";

export interface ProjectMoveTargetCandidate {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly availability: ProjectMoveTargetAvailability;
  readonly selectable: boolean;
  readonly isThisWindow: boolean;
  readonly readOnlyBySourceLink: boolean;
}

export interface ProjectMoveTargetEnvironmentInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly entry: {
    readonly enabled: boolean;
    readonly target?: EnvironmentPresentation["entry"]["target"];
    readonly profile?: EnvironmentPresentation["entry"]["profile"];
    readonly alternateRoutes?: EnvironmentPresentation["entry"]["alternateRoutes"];
  };
  readonly connection: Pick<EnvironmentPresentation["connection"], "phase">;
  readonly serverConfig: EnvironmentPresentation["serverConfig"];
  readonly relayManaged?: boolean | undefined;
}

export interface ProjectMoveDiscoveryMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly online?: boolean | undefined;
  readonly machine?: EnvironmentMachineKind | undefined;
}

const AVAILABILITY_ORDER: Record<ProjectMoveTargetAvailability, number> = {
  ready: 0,
  offline: 1,
  read_only: 2,
  disconnected: 3,
  unsupported_version: 4,
};

/**
 * Resolves eligible and disabled targets requiring verified same-account Connect membership,
 * direct write access, non-read-only source links, and confirmed `capabilities.projectMove === true`.
 */
export function resolveProjectMoveTargets(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environments: ReadonlyArray<ProjectMoveTargetEnvironmentInput>;
  readonly writableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly sameAccountEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly discoveredConnectMachines?: ReadonlyArray<ProjectMoveDiscoveryMachine> | undefined;
  readonly sourcePeerLinks?: ReadonlyArray<PeerLinkSummary> | undefined;
}): ReadonlyArray<ProjectMoveTargetCandidate> {
  const {
    sourceEnvironmentId,
    primaryEnvironmentId,
    environments,
    writableEnvironmentIds,
    sameAccountEnvironmentIds,
    discoveredConnectMachines = [],
    sourcePeerLinks = [],
  } = input;

  if (!sameAccountEnvironmentIds.has(sourceEnvironmentId)) {
    return [];
  }

  const peerLinkById = new Map<EnvironmentId, PeerLinkSummary>(
    sourcePeerLinks.map((link) => [link.environmentId, link]),
  );
  const envById = new Map<EnvironmentId, ProjectMoveTargetEnvironmentInput>(
    environments.map((env) => [env.environmentId, env]),
  );

  const candidates: ProjectMoveTargetCandidate[] = [];
  const seen = new Set<EnvironmentId>();

  for (const env of environments) {
    if (env.environmentId === sourceEnvironmentId) continue;
    if (!sameAccountEnvironmentIds.has(env.environmentId)) continue;
    seen.add(env.environmentId);

    const machine = resolveEnvironmentMachineKind(env.serverConfig ?? null);
    const isThisWindow = env.environmentId === primaryEnvironmentId;
    const sourceLink = peerLinkById.get(env.environmentId);

    let availability: ProjectMoveTargetAvailability;
    let readOnlyBySourceLink = false;

    if (!env.entry.enabled) {
      availability = "disconnected";
    } else if (env.connection.phase !== "connected" || env.serverConfig === null) {
      availability = "offline";
    } else if (!writableEnvironmentIds.has(env.environmentId)) {
      availability = "read_only";
    } else if (sourceLink !== undefined && sourceLink.access !== "full-access") {
      availability = "read_only";
      readOnlyBySourceLink = true;
    } else if (env.serverConfig.environment.capabilities.projectMove !== true) {
      availability = "unsupported_version";
    } else {
      availability = "ready";
    }

    candidates.push({
      environmentId: env.environmentId,
      label: env.label,
      machine,
      availability,
      selectable: availability === "ready",
      isThisWindow,
      readOnlyBySourceLink,
    });
  }

  // Same-account machines discovered in Connect that are not currently enabled in the client catalog
  // appear as disconnected/offline rather than being silently connected or traversed.
  for (const discovered of discoveredConnectMachines) {
    if (discovered.environmentId === sourceEnvironmentId) continue;
    if (!sameAccountEnvironmentIds.has(discovered.environmentId)) continue;
    if (seen.has(discovered.environmentId) || envById.has(discovered.environmentId)) continue;
    seen.add(discovered.environmentId);
    candidates.push({
      environmentId: discovered.environmentId,
      label: discovered.label,
      machine: discovered.machine ?? "server",
      availability: discovered.online === false ? "offline" : "disconnected",
      selectable: false,
      isThisWindow: false,
      readOnlyBySourceLink: false,
    });
  }

  candidates.sort((left, right) => {
    const orderDiff =
      AVAILABILITY_ORDER[left.availability] - AVAILABILITY_ORDER[right.availability];
    if (orderDiff !== 0) return orderDiff;
    if (left.availability === "ready" && right.availability === "ready") {
      if (left.isThisWindow && !right.isThisWindow) return -1;
      if (right.isThisWindow && !left.isThisWindow) return 1;
    }
    return left.label.localeCompare(right.label);
  });

  return candidates;
}

function isProjectMovable(project: { readonly isScratch?: boolean | undefined }): boolean {
  return project.isScratch !== true;
}

export function filterMovableProjects<T extends { readonly isScratch?: boolean | undefined }>(
  projects: ReadonlyArray<T>,
): ReadonlyArray<T> {
  return projects.filter(isProjectMovable);
}

export type ProjectMoveStep2Kind =
  | "gitless"
  | "too_large"
  | "too_many_entries"
  | "missing_database"
  | "active_threads"
  | "structure"
  | "source_unavailable"
  | "connection";

const STRUCTURE_BLOCKER_CODES: ReadonlySet<ProjectMoveBlockerCode> = new Set([
  "external_tracked_folders",
  "nested_bottega_project",
  "git_worktrees_present",
  "git_incomplete_operation",
  "git_corrupt_repository",
  "external_open_artifact",
  "unsafe_paths",
  "case_collision",
]);

const SOURCE_UNAVAILABLE_BLOCKER_CODES: ReadonlySet<ProjectMoveBlockerCode> = new Set([
  "workspace_not_found",
  "already_moved_out",
  "scratch_project",
  "move_in_progress",
]);

export interface ClassifiedPreflightStep2 {
  readonly kind: ProjectMoveStep2Kind;
  readonly blockers: ReadonlyArray<ProjectMoveBlocker>;
  readonly requiresConnectSettings: boolean;
}

/**
 * Determines whether clicking the primary action in Step 1 should advance to Step 2
 * (No Git choice or one of the pre-flight blocker screens) instead of starting immediately.
 */
export function classifyPreflightStep2(
  preflight: Pick<ProjectMovePreflightResult, "blockers" | "requiresGitChoice">,
): ClassifiedPreflightStep2 | null {
  const { blockers, requiresGitChoice } = preflight;
  if (blockers.length > 0) {
    const sourceUnavailable = blockers.filter((blocker) =>
      SOURCE_UNAVAILABLE_BLOCKER_CODES.has(blocker.code),
    );
    if (sourceUnavailable.length > 0) {
      return {
        kind: "source_unavailable",
        blockers: sourceUnavailable,
        requiresConnectSettings: false,
      };
    }
    const tooLarge = blockers.filter((blocker) => blocker.code === "too_large");
    if (tooLarge.length > 0) {
      return { kind: "too_large", blockers: tooLarge, requiresConnectSettings: false };
    }
    const tooManyEntries = blockers.filter((blocker) => blocker.code === "too_many_entries");
    if (tooManyEntries.length > 0) {
      return {
        kind: "too_many_entries",
        blockers: tooManyEntries,
        requiresConnectSettings: false,
      };
    }
    const missingDb = blockers.filter((blocker) => blocker.code === "missing_database");
    if (missingDb.length > 0) {
      return { kind: "missing_database", blockers: missingDb, requiresConnectSettings: false };
    }
    const activeThreads = blockers.filter((blocker) => blocker.code === "active_threads");
    if (activeThreads.length > 0) {
      return { kind: "active_threads", blockers: activeThreads, requiresConnectSettings: false };
    }
    const structure = blockers.filter((blocker) => STRUCTURE_BLOCKER_CODES.has(blocker.code));
    if (structure.length > 0) {
      return { kind: "structure", blockers: structure, requiresConnectSettings: false };
    }
    const requiresConnectSettings = blockers.some(
      (blocker) =>
        blocker.code === "target_disconnected" ||
        blocker.code === "target_read_only" ||
        blocker.code === "target_permission_denied",
    );
    return { kind: "connection", blockers, requiresConnectSettings };
  }

  if (requiresGitChoice) {
    return { kind: "gitless", blockers: [], requiresConnectSettings: false };
  }

  return null;
}

export interface SkippedItemsSummary {
  readonly localConfigPaths: ReadonlyArray<ProjectMoveSkippedItem>;
  readonly cacheDirectoryCount: number;
  readonly hasAppEnvWarning: boolean;
}

/**
 * Splits skipped items into user-visible relative paths (never file contents) vs excluded build/dependency caches.
 */
export function summarizeSkippedItems(
  items: ReadonlyArray<ProjectMoveSkippedItem>,
): SkippedItemsSummary {
  const localConfigPaths: ProjectMoveSkippedItem[] = [];
  let cacheDirectoryCount = 0;
  let hasAppEnvWarning = false;

  for (const item of items) {
    if (item.reason === "cache_directory") {
      cacheDirectoryCount += 1;
      continue;
    }
    if (item.reason === "runtime_temp") {
      continue;
    }
    localConfigPaths.push(item);
    if (item.reason === "env_file" && item.insideApp === true) {
      hasAppEnvWarning = true;
    }
  }

  return {
    localConfigPaths,
    cacheDirectoryCount,
    hasAppEnvWarning,
  };
}

export type ProjectMoveStepperState = {
  readonly activeIndex: 0 | 1 | 2;
  readonly percent: number;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
};

/**
 * Maps a live `ProjectMoveStatus` to the 3-step vertical timeline:
 * 0: Checking data and preparing snapshot (`fencing` | `staging`)
 * 1: Sending to target (`uploading`)
 * 2: Verifying files and opening project (`commit_pending` | `cancelling` | `finalizing` | `completed`)
 */
export function mapProjectMovePhaseToStepper(
  status: Pick<
    ProjectMoveStatus,
    "phase" | "totalBytes" | "chunkSize" | "uploadedChunks" | "totalChunks"
  >,
): ProjectMoveStepperState {
  const totalBytes = status.totalBytes;
  switch (status.phase) {
    case "fencing":
      return { activeIndex: 0, percent: 25, uploadedBytes: 0, totalBytes };
    case "staging":
      return { activeIndex: 0, percent: 60, uploadedBytes: 0, totalBytes };
    case "uploading": {
      const uploadedBytes = Math.min(
        totalBytes,
        Math.max(0, status.uploadedChunks) * status.chunkSize,
      );
      const ratio =
        totalBytes > 0
          ? Math.min(1, Math.max(0, uploadedBytes / totalBytes))
          : Math.min(1, Math.max(0, status.uploadedChunks / Math.max(1, status.totalChunks)));
      const percent = Math.min(99, Math.max(5, Math.round(ratio * 100)));
      return { activeIndex: 1, percent, uploadedBytes, totalBytes };
    }
    case "commit_pending":
    case "cancelling":
      return { activeIndex: 2, percent: 65, uploadedBytes: totalBytes, totalBytes };
    case "finalizing":
      return { activeIndex: 2, percent: 90, uploadedBytes: totalBytes, totalBytes };
    case "completed":
      return { activeIndex: 2, percent: 100, uploadedBytes: totalBytes, totalBytes };
    case "cancelled":
    case "failed":
      return { activeIndex: 0, percent: 0, uploadedBytes: 0, totalBytes };
  }
}

export function isActiveMovePhase(phase: ProjectMovePhase): boolean {
  return (
    phase === "fencing" ||
    phase === "staging" ||
    phase === "uploading" ||
    phase === "commit_pending" ||
    phase === "cancelling" ||
    phase === "finalizing"
  );
}

/**
 * True only when an active move has genuinely entered recovery (post-commit cancellation or an
 * error while verifying commit). A healthy `commit_pending` move without error stays in normal
 * Step 3 verification instead of immediately triggering a dropped-connection toast.
 */
export function isMoveInRecovery(
  status: Pick<ProjectMoveStatus, "phase" | "cancelRequested" | "lastError" | "lastErrorCode">,
): boolean {
  if (status.phase === "cancelling") return true;
  if (status.phase !== "commit_pending") return false;
  return (
    status.cancelRequested ||
    status.lastErrorCode != null ||
    (typeof status.lastError === "string" && status.lastError.trim().length > 0)
  );
}

export type ProjectMoveRecoveryKind =
  | "unknown"
  | "cancelling"
  | "revoked"
  | "aborted"
  | "committed"
  | "failed";

export function classifyRecoveryKind(
  status: Pick<ProjectMoveStatus, "phase" | "cancelRequested" | "lastError" | "lastErrorCode">,
): ProjectMoveRecoveryKind | null {
  if (status.phase === "completed") {
    return status.cancelRequested ? "committed" : null;
  }
  if (status.phase === "cancelled") {
    return "aborted";
  }
  if (status.phase === "failed") {
    return "failed";
  }
  if (!isMoveInRecovery(status)) {
    return null;
  }
  if (
    status.lastErrorCode === "link_revoked" ||
    status.lastErrorCode === "unauthorized" ||
    status.lastErrorCode === "read_only_link"
  ) {
    return "revoked";
  }
  if (status.phase === "cancelling" || status.cancelRequested) {
    return "cancelling";
  }
  return "unknown";
}

export function formatMiB(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  const amount =
    mib < 0.1 && bytes > 0 ? "<0.1" : mib >= 100 ? String(Math.round(mib)) : mib.toFixed(1);
  return `${amount} MiB`;
}

/**
 * Accumulated per-environment stream state reduced directly inside the Effect stream (`Stream.scan`)
 * so synchronous multi-event batches (such as `status(completed)` followed by `moved_out`) never drop
 * the earlier terminal event before React renders.
 */
export interface ReducedEnvironmentProjectMoveState {
  readonly activeMovesByProject: Record<string, ProjectMoveStatus>;
  readonly movedOutByProject: Record<string, MovedOutProjectNotice>;
  readonly terminalByMoveId: Record<string, ProjectMoveStatus>;
  readonly cancelRequestedByMoveId: Record<string, true>;
  readonly snapshotToken: number;
}

export const EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE: ReducedEnvironmentProjectMoveState = {
  activeMovesByProject: {},
  movedOutByProject: {},
  terminalByMoveId: {},
  cancelRequestedByMoveId: {},
  snapshotToken: 0,
};

let nextSnapshotToken = 1;

export function reduceProjectMoveStreamEvent(
  state: ReducedEnvironmentProjectMoveState,
  event: ProjectMoveStreamEvent,
): ReducedEnvironmentProjectMoveState {
  if (event.kind === "snapshot") {
    const activeMovesByProject: Record<string, ProjectMoveStatus> = {};
    const cancelRequestedByMoveId: Record<string, true> = { ...state.cancelRequestedByMoveId };
    for (const move of event.moves) {
      if (move.cancelRequested || move.phase === "cancelling") {
        cancelRequestedByMoveId[move.moveId] = true;
      }
      if (isActiveMovePhase(move.phase)) {
        activeMovesByProject[move.projectId] = move;
      }
    }
    const movedOutByProject: Record<string, MovedOutProjectNotice> = {};
    for (const notice of event.movedOut) {
      movedOutByProject[notice.projectId] = notice;
    }
    const terminalByMoveId: Record<string, ProjectMoveStatus> = {};
    for (const [moveId, terminal] of Object.entries(state.terminalByMoveId)) {
      if (terminal.projectId in activeMovesByProject) continue;
      const movedOut = movedOutByProject[terminal.projectId];
      if (movedOut !== undefined && movedOut.moveId !== moveId) continue;
      terminalByMoveId[moveId] = terminal;
    }
    return {
      activeMovesByProject,
      movedOutByProject,
      terminalByMoveId,
      cancelRequestedByMoveId,
      snapshotToken: nextSnapshotToken++,
    };
  }

  if (event.kind === "status") {
    const { status } = event;
    const activeMovesByProject = { ...state.activeMovesByProject };
    const terminalByMoveId: Record<string, ProjectMoveStatus> = {};
    for (const [moveId, terminal] of Object.entries(state.terminalByMoveId)) {
      if (terminal.projectId !== status.projectId) {
        terminalByMoveId[moveId] = terminal;
      }
    }
    if (isActiveMovePhase(status.phase)) {
      activeMovesByProject[status.projectId] = status;
    } else {
      delete activeMovesByProject[status.projectId];
      terminalByMoveId[status.moveId] = status;
    }
    const cancelRequestedByMoveId =
      (status.cancelRequested || status.phase === "cancelling") &&
      !(status.moveId in state.cancelRequestedByMoveId)
        ? { ...state.cancelRequestedByMoveId, [status.moveId]: true as const }
        : state.cancelRequestedByMoveId;
    return {
      activeMovesByProject,
      movedOutByProject: state.movedOutByProject,
      terminalByMoveId,
      cancelRequestedByMoveId,
      snapshotToken: state.snapshotToken,
    };
  }

  // event.kind === "moved_out" — keep any terminal status emitted in the same batch intact,
  // while retiring older terminal statuses for the same project.
  const { notice } = event;
  const activeMovesByProject = { ...state.activeMovesByProject };
  delete activeMovesByProject[notice.projectId];
  const terminalByMoveId: Record<string, ProjectMoveStatus> = {};
  for (const [moveId, terminal] of Object.entries(state.terminalByMoveId)) {
    if (terminal.projectId === notice.projectId && moveId !== notice.moveId) continue;
    terminalByMoveId[moveId] = terminal;
  }
  return {
    activeMovesByProject,
    movedOutByProject: {
      ...state.movedOutByProject,
      [notice.projectId]: notice,
    },
    terminalByMoveId,
    cancelRequestedByMoveId: state.cancelRequestedByMoveId,
    snapshotToken: state.snapshotToken,
  };
}

/**
 * Extracts a structured `MovedOutProjectNotice` from an RPC/Atom command failure
 * when the server rejects re-opening a moved-out directory with `ProjectMovedOutError`.
 */
export function extractProjectMovedOutNotice(error: unknown): MovedOutProjectNotice | null {
  const visited = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && current !== undefined && typeof current === "object") {
    if (visited.has(current)) break;
    visited.add(current);
    const candidate = current as {
      readonly _tag?: unknown;
      readonly notice?: unknown;
      readonly cause?: unknown;
      readonly error?: unknown;
    };
    if (
      candidate._tag === "ProjectMovedOutError" &&
      candidate.notice !== null &&
      typeof candidate.notice === "object"
    ) {
      const notice = candidate.notice as Partial<MovedOutProjectNotice>;
      if (
        typeof notice.projectId === "string" &&
        typeof notice.workspaceRoot === "string" &&
        typeof notice.targetEnvironmentId === "string" &&
        typeof notice.targetLabel === "string" &&
        typeof notice.targetProjectId === "string"
      ) {
        return notice as MovedOutProjectNotice;
      }
    }
    current = candidate.cause ?? candidate.error ?? null;
  }
  return null;
}

export interface ExtractedProjectMoveError {
  readonly code: ProjectMoveErrorCode;
  readonly blockers?: ReadonlyArray<ProjectMoveBlocker> | undefined;
}

const KNOWN_PROJECT_MOVE_ERROR_CODES: ReadonlySet<string> = new Set<ProjectMoveErrorCode>([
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

/**
 * Extracts structured `ProjectMoveError` code and blockers (if any) from direct or wrapped failures.
 */
export function extractProjectMoveError(error: unknown): ExtractedProjectMoveError | null {
  const visited = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && current !== undefined && typeof current === "object") {
    if (visited.has(current)) break;
    visited.add(current);
    const candidate = current as {
      readonly _tag?: unknown;
      readonly code?: unknown;
      readonly blockers?: unknown;
      readonly cause?: unknown;
      readonly error?: unknown;
    };
    if (
      candidate._tag === "ProjectMoveInProgressError" ||
      candidate.code === "project_move_in_progress"
    ) {
      return { code: "project_move_in_progress" };
    }
    if (candidate._tag === "ProjectMovedOutError" || candidate.code === "project_moved_out") {
      return { code: "project_moved_out" };
    }
    if (typeof candidate.code === "string" && KNOWN_PROJECT_MOVE_ERROR_CODES.has(candidate.code)) {
      return {
        code: candidate.code as ProjectMoveErrorCode,
        ...(Array.isArray(candidate.blockers)
          ? { blockers: candidate.blockers as ReadonlyArray<ProjectMoveBlocker> }
          : {}),
      };
    }
    current = candidate.cause ?? candidate.error ?? null;
  }
  return null;
}

export function isPermissionErrorCode(code: ProjectMoveErrorCode | null | undefined): boolean {
  return code === "link_revoked" || code === "unauthorized" || code === "read_only_link";
}

/**
 * Maps a structured `ProjectMoveErrorCode` to clean, translated, non-technical user copy.
 */
export function formatProjectMoveErrorCode(code: ProjectMoveErrorCode, m: M): string {
  switch (code) {
    case "link_revoked":
    case "unauthorized":
      return m(
        msg(
          "The connection to the other computer was turned off or expired. Reconnect in Connect settings and try again.",
        ),
      );
    case "read_only_link":
      return m(
        msg(
          "This connection only has read-only access to the other computer. Update access in Connect settings and try again.",
        ),
      );
    case "target_unreachable":
      return m(
        msg("Could not reach the other computer right now. Check that it is online and try again."),
      );
    case "target_unsupported_version":
      return m(
        msg("Bottega on the other computer needs an update before it can receive projects."),
      );
    case "too_large":
      return m(msg("This project exceeds the maximum transfer size."));
    case "insufficient_space":
      return m(msg("The other computer does not have enough free disk space for this project."));
    case "workspace_modified":
      return m(
        msg("Files in this project changed during the transfer, so the move stopped safely."),
      );
    case "preflight_stale":
      return m(
        msg("Project files or connection status changed. Review the details and confirm again."),
      );
    case "preflight_blocked":
      return m(msg("This project cannot be moved until the listed items are resolved."));
    case "move_in_progress":
    case "project_move_in_progress":
      return m(msg("This project is already being moved."));
    case "project_moved_out":
      return m(msg("This project has already moved to another computer."));
    case "commit_in_progress":
      return m(
        msg(
          "The other computer is still verifying the transferred files. Check again in a moment.",
        ),
      );
    case "move_tombstoned":
      return m(msg("The transfer did not complete on the other computer and was safely aborted."));
    case "incomplete_chunks":
    case "chunk_hash_mismatch":
    case "invalid_archive":
    case "invalid_manifest":
      return m(
        msg(
          "The transfer package could not be verified. No files were overwritten; try moving again.",
        ),
      );
    case "not_found":
    case "project_not_found":
      return m(msg("This project or transfer could not be found anymore."));
    case "mcp_forbidden":
      return m(msg("Only you can confirm starting a project move from Bottega."));
    case "origin_not_allowed":
    case "invalid_state":
    case "invalid_request":
    case "internal_error":
      return m(msg("Could not complete this request right now. Try again in a moment."));
  }
}

/**
 * Formats any RPC/command failure for user-facing display without leaking raw English server strings
 * or internal engineering terminology.
 */
export function formatProjectMoveErrorMessage(error: unknown, m: M, fallback: string): string {
  const extracted = extractProjectMoveError(error);
  if (extracted !== null) {
    return formatProjectMoveErrorCode(extracted.code, m);
  }
  return fallback;
}

export function projectMoveScopeKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}
