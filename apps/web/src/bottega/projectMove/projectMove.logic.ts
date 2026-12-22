/**
 * [INPUT]: Environment presentations, Connect same-account scope, peer link summaries, preflight results, move statuses, and thread shells.
 * [OUTPUT]: Pure logic for target computer eligibility (strict Connect non-passthrough), blocker classification, three-stage progress mapping, recovery state classification, skipped path summaries, moved-out error extraction, and dangling thread-link checks.
 * [POS]: Unit-tested domain logic behind all Web/Desktop project move views and controllers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentPresentation } from "~/state/environments";
import { connectionRouteKind } from "@t3tools/client-runtime/connection";
import type {
  EnvironmentId,
  EnvironmentMachineKind,
  MovedOutProjectNotice,
  PeerLinkSummary,
  ProjectId,
  ProjectMoveBlocker,
  ProjectMoveBlockerCode,
  ProjectMovePhase,
  ProjectMovePreflightResult,
  ProjectMoveSkippedItem,
  ProjectMoveStatus,
  ThreadId,
} from "@t3tools/contracts";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts";

export type ProjectMoveTargetAvailability =
  | "ready"
  | "offline"
  | "read_only"
  | "disconnected"
  | "unsupported_version";

export type ProjectMoveRouteTransport = "local_network" | "connect_tunnel";

export interface ProjectMoveTargetCandidate {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly availability: ProjectMoveTargetAvailability;
  readonly selectable: boolean;
  readonly routeTransport: ProjectMoveRouteTransport | null;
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

function detectTargetTransport(env: ProjectMoveTargetEnvironmentInput): ProjectMoveRouteTransport {
  const routes = [
    ...(env.entry.target && env.entry.profile
      ? [{ target: env.entry.target, profile: env.entry.profile }]
      : []),
    ...(env.entry.alternateRoutes ?? []),
  ];
  for (const route of routes) {
    const kind = connectionRouteKind(route);
    if (kind === "loopback" || kind === "lan") {
      return "local_network";
    }
  }
  return env.relayManaged ? "connect_tunnel" : "local_network";
}

const AVAILABILITY_ORDER: Record<ProjectMoveTargetAvailability, number> = {
  ready: 0,
  offline: 1,
  read_only: 2,
  disconnected: 3,
  unsupported_version: 4,
};

/**
 * Resolves eligible and disabled targets under strict Connect non-passthrough rules:
 * initiator must have direct write access, disconnected hosts stay disabled, and old hosts require update.
 */
export function resolveProjectMoveTargets(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environments: ReadonlyArray<ProjectMoveTargetEnvironmentInput>;
  readonly writableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly sameAccountEnvironmentIds?: ReadonlySet<EnvironmentId> | null | undefined;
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

  const peerLinkById = new Map<EnvironmentId, PeerLinkSummary>(
    sourcePeerLinks.map((link) => [link.environmentId, link]),
  );
  const envById = new Map<EnvironmentId, ProjectMoveTargetEnvironmentInput>(
    environments.map((env) => [env.environmentId, env]),
  );

  const candidates: ProjectMoveTargetCandidate[] = [];
  const seen = new Set<EnvironmentId>();

  const restrictToSameAccount =
    sameAccountEnvironmentIds != null && sameAccountEnvironmentIds.size > 0;

  for (const env of environments) {
    if (env.environmentId === sourceEnvironmentId) continue;
    if (
      restrictToSameAccount &&
      !sameAccountEnvironmentIds.has(env.environmentId) &&
      env.relayManaged
    ) {
      continue;
    }
    seen.add(env.environmentId);

    const machine = resolveEnvironmentMachineKind(env.serverConfig ?? null);
    const isThisWindow = env.environmentId === primaryEnvironmentId;
    const sourceLink = peerLinkById.get(env.environmentId);

    let availability: ProjectMoveTargetAvailability;
    let readOnlyBySourceLink = false;

    if (!env.entry.enabled) {
      availability = "disconnected";
    } else if (env.connection.phase !== "connected") {
      availability = "offline";
    } else if (!writableEnvironmentIds.has(env.environmentId)) {
      availability = "read_only";
    } else if (sourceLink !== undefined && sourceLink.access !== "full-access") {
      availability = "read_only";
      readOnlyBySourceLink = true;
    } else if (
      env.serverConfig !== null &&
      env.serverConfig.environment.capabilities.projectMove !== true
    ) {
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
      routeTransport: availability === "ready" ? detectTargetTransport(env) : null,
      isThisWindow,
      readOnlyBySourceLink,
    });
  }

  // Same-account machines discovered in Connect that are not currently enabled in the client catalog
  // appear as disconnected/offline rather than being silently connected or traversed.
  for (const discovered of discoveredConnectMachines) {
    if (discovered.environmentId === sourceEnvironmentId) continue;
    if (seen.has(discovered.environmentId) || envById.has(discovered.environmentId)) continue;
    seen.add(discovered.environmentId);
    candidates.push({
      environmentId: discovered.environmentId,
      label: discovered.label,
      machine: discovered.machine ?? "server",
      availability: discovered.online === false ? "offline" : "disconnected",
      selectable: false,
      routeTransport: null,
      isThisWindow: false,
      readOnlyBySourceLink: false,
    });
  }

  candidates.sort((left, right) => {
    const orderDiff =
      AVAILABILITY_ORDER[left.availability] - AVAILABILITY_ORDER[right.availability];
    if (orderDiff !== 0) return orderDiff;
    if (left.availability === "ready" && right.availability === "ready") {
      if (left.routeTransport === "local_network" && right.routeTransport !== "local_network") {
        return -1;
      }
      if (right.routeTransport === "local_network" && left.routeTransport !== "local_network") {
        return 1;
      }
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
  | "missing_database"
  | "active_threads"
  | "structure"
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
    const tooLarge = blockers.filter(
      (blocker) => blocker.code === "too_large" || blocker.code === "too_many_entries",
    );
    if (tooLarge.length > 0) {
      return { kind: "too_large", blockers: tooLarge, requiresConnectSettings: false };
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
 * 2: Verifying files and opening project (`commit_pending` | `finalizing` | `completed`)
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
      const totalChunks = Math.max(1, status.totalChunks);
      const ratio = Math.min(1, Math.max(0, status.uploadedChunks / totalChunks));
      const uploadedBytes = Math.min(totalBytes, Math.round(totalBytes * ratio));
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

export function isRecoveryLockedPhase(phase: ProjectMovePhase): boolean {
  return phase === "commit_pending" || phase === "cancelling";
}

export type ProjectMoveRecoveryKind =
  | "unknown"
  | "cancelling"
  | "revoked"
  | "aborted"
  | "committed";

export function classifyRecoveryKind(
  status: Pick<ProjectMoveStatus, "phase" | "cancelRequested" | "lastErrorCode">,
): ProjectMoveRecoveryKind | null {
  if (status.phase === "completed") return "committed";
  if (status.phase === "cancelled") return "aborted";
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
  if (status.phase === "commit_pending") {
    return "unknown";
  }
  return null;
}

export function formatMiB(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  const amount =
    mib < 0.1 && bytes > 0 ? "<0.1" : mib >= 100 ? String(Math.round(mib)) : mib.toFixed(1);
  return `${amount} MiB`;
}

/**
 * Checks whether `threadId` exists and is not deleted inside `environmentId`.
 * Prevents dangling conversation links on Base tables (`created_by_thread`) and migrated App versions (`sourceThreadId`).
 */
export function hasLiveThreadInEnvironment(
  environmentId: EnvironmentId,
  threadId: ThreadId | null | undefined,
  shells: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ThreadId;
    readonly deletedAt: string | null;
  }>,
): boolean {
  if (!threadId) return false;
  return shells.some(
    (shell) =>
      shell.environmentId === environmentId && shell.id === threadId && shell.deletedAt === null,
  );
}

export function resolveLiveThreadId(
  environmentId: EnvironmentId,
  threadId: ThreadId | null | undefined,
  shells: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ThreadId;
    readonly deletedAt: string | null;
  }>,
): ThreadId | null {
  return hasLiveThreadInEnvironment(environmentId, threadId, shells) ? threadId! : null;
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

export function projectMoveScopeKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

export function projectMoveWorkspaceKey(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): string {
  return `${environmentId}:${workspaceRoot.replace(/\/+$/, "")}`;
}

/**
 * Forbidden internal engineering terms that must never appear in user-facing project move copy.
 */
const PROJECT_MOVE_FORBIDDEN_COPY_TERMS = [
  "WAL",
  "PeerLink",
  "moveId",
  "tableId",
  "workspaceRoot",
  "SQLite",
  "repositoryIdentity",
  "canonicalKey",
] as const;

export function findForbiddenCopyTerms(text: string): ReadonlyArray<string> {
  return PROJECT_MOVE_FORBIDDEN_COPY_TERMS.filter((term) => {
    const pattern = new RegExp(`\\b${term}\\b`, "i");
    return pattern.test(text);
  });
}
