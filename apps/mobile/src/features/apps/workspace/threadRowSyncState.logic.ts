/**
 * [INPUT]: Thread row base status, host availability issue, approval wait flag, delayed stale-row state, and pending local sync flag.
 * [OUTPUT]: Unified row display status, unseen-completion suppression, gentle syncing dimming flag, and explicit host indicator for thread and pending rows.
 * [POS]: Enforces a single offline-like/approval > syncing (180ms delayed) > normal priority so mobile thread and draft rows transition cleanly without 0ms connect flicker or stale timers.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isOfflineLikeAvailability,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";

import type { ThreadListStatus } from "../../threads/threadList";
import type { MobileRowHostIndicator } from "./ThreadRowConnectionIndicator";

export interface ThreadRowSyncStateInput {
  readonly variant: "card" | "slim";
  /** Row status after resolveThreadListRowStatus and normalizeConnectionRowStatus. */
  readonly baseStatus: ThreadListStatus;
  /** Host availability issue (connecting / reconnecting / offline), or undefined when online. */
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  /** True when the host is waiting for pairing approval and must surface immediately. */
  readonly awaitingApproval?: boolean | undefined;
  /** True once staleThreadRowEnvironmentIdsAtom marks this host stale (after 180ms). */
  readonly staleEnvironment: boolean;
  /** True when this thread has local edits waiting to sync back to the host. */
  readonly pendingSync: boolean;
}

export interface ThreadRowSyncPresentation {
  readonly status: ThreadListStatus;
  readonly suppressUnseenCompletion: boolean;
  readonly syncDimmed: boolean;
  readonly environmentIndicator: MobileRowHostIndicator | null;
}

function isTransientConnectionStatus(status: ThreadListStatus): boolean {
  return status === "connecting" || status === "reconnecting";
}

function isStaleRuntimeStatus(status: ThreadListStatus): boolean {
  return status === "working" || status === "waiting";
}

/**
 * Shared host indicator policy for draft and unsent rows: surface offline and awaiting-approval
 * immediately while suppressing transient 0ms Connecting/Reconnecting indicators.
 */
export function resolvePendingRowEnvironmentIndicator(input: {
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  readonly awaitingApproval?: boolean | undefined;
}): MobileRowHostIndicator | null {
  if (isOfflineLikeAvailability(input.environmentAvailability)) {
    return input.environmentAvailability;
  }
  if (input.awaitingApproval === true) return "awaitingApproval";
  if (input.environmentAvailability === "authorization") return "authorization";
  return null;
}

/**
 * Priority: offline / awaitingApproval (immediate, suppressing cached working/waiting timers) >
 * transient connect & >180ms stale syncing (no 0ms "Connecting", dim row) > normal.
 */
export function resolveThreadRowSyncPresentation(
  input: ThreadRowSyncStateInput,
): ThreadRowSyncPresentation {
  const offlineLikeAvailability = isOfflineLikeAvailability(input.environmentAvailability)
    ? input.environmentAvailability
    : undefined;
  const isOffline = offlineLikeAvailability !== undefined || input.baseStatus === "offline";

  // Priority 1a: Offline hosts surface immediately and never keep stale working/waiting timers.
  if (isOffline) {
    const status: ThreadListStatus =
      isTransientConnectionStatus(input.baseStatus) || isStaleRuntimeStatus(input.baseStatus)
        ? "offline"
        : input.baseStatus;
    const indicator: MobileRowHostIndicator = offlineLikeAvailability ?? "offline";
    return {
      status,
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator:
        input.variant === "slim" ? indicator : status === "offline" ? null : indicator,
    };
  }

  // Priority 1b: Approval-pending hosts surface explicitly as "Waiting for approval" without stale timers or stale Done badges.
  if (input.awaitingApproval === true) {
    const status: ThreadListStatus =
      isTransientConnectionStatus(input.baseStatus) || isStaleRuntimeStatus(input.baseStatus)
        ? "ready"
        : input.baseStatus;
    return {
      status,
      suppressUnseenCompletion: true,
      syncDimmed: false,
      environmentIndicator: "awaitingApproval",
    };
  }

  // Priority 2: Unify initial connect and snapshot-hold syncing into one calm presentation.
  const status: ThreadListStatus =
    isTransientConnectionStatus(input.baseStatus) ||
    (input.staleEnvironment && isStaleRuntimeStatus(input.baseStatus))
      ? "ready"
      : input.baseStatus;

  // A live socket can be catching up while the row still has cached work.
  const environmentIndicator =
    input.environmentAvailability === "authorization" ||
    (input.staleEnvironment && input.environmentAvailability === "syncing")
      ? input.environmentAvailability
      : null;

  if (input.staleEnvironment) {
    return {
      status,
      suppressUnseenCompletion: true,
      syncDimmed: status === "ready" && !input.pendingSync,
      environmentIndicator,
    };
  }

  // Priority 3: Live rows and the 0-180ms quiet window stay crisp with no transient connect labels.
  return {
    status,
    suppressUnseenCompletion: false,
    syncDimmed: false,
    environmentIndicator,
  };
}
