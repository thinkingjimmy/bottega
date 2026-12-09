/**
 * [INPUT]: Thread row base status, host availability issue, approval wait flag, delayed stale-row state, and pending local sync flag.
 * [OUTPUT]: Unified row display status, unseen-completion suppression, gentle syncing dimming flag, and explicit host indicator for thread and pending rows.
 * [POS]: Enforces a single offline/approval > syncing (180ms delayed) > normal priority so mobile thread and draft rows transition cleanly without 0ms connect flicker or stale timers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";

import type { ThreadListV2Status } from "../../threads/threadListV2";
import type { MobileRowHostIndicator } from "./ThreadRowConnectionIndicator";

export interface ThreadRowSyncStateInput {
  readonly variant: "card" | "slim";
  /** Row status after resolveThreadListV2RowStatus and normalizeConnectionRowStatus. */
  readonly baseStatus: ThreadListV2Status;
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
  readonly status: ThreadListV2Status;
  readonly suppressUnseenCompletion: boolean;
  readonly syncDimmed: boolean;
  readonly environmentIndicator: MobileRowHostIndicator | null;
}

function isTransientConnectionStatus(status: ThreadListV2Status): boolean {
  return status === "connecting" || status === "reconnecting";
}

function isStaleRuntimeStatus(status: ThreadListV2Status): boolean {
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
  if (input.environmentAvailability === "offline") return "offline";
  if (input.awaitingApproval === true) return "awaitingApproval";
  return null;
}

/**
 * Priority: offline / awaitingApproval (immediate, suppressing cached working/waiting timers) >
 * transient connect & >180ms stale syncing (no 0ms "Connecting", dim row) > normal.
 */
export function resolveThreadRowSyncPresentation(
  input: ThreadRowSyncStateInput,
): ThreadRowSyncPresentation {
  const isOffline = input.environmentAvailability === "offline" || input.baseStatus === "offline";

  // Priority 1a: Offline hosts surface immediately and never keep stale working/waiting timers.
  if (isOffline) {
    const status: ThreadListV2Status =
      isTransientConnectionStatus(input.baseStatus) || isStaleRuntimeStatus(input.baseStatus)
        ? "offline"
        : input.baseStatus;
    return {
      status,
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator:
        input.variant === "slim" ? "offline" : status === "offline" ? null : "offline",
    };
  }

  // Priority 1b: Approval-pending hosts surface explicitly as "Waiting for approval" without stale timers or stale Done badges.
  if (input.awaitingApproval === true) {
    const status: ThreadListV2Status =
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
  const status: ThreadListV2Status =
    isTransientConnectionStatus(input.baseStatus) ||
    (input.staleEnvironment && isStaleRuntimeStatus(input.baseStatus))
      ? "ready"
      : input.baseStatus;

  // Transient connecting/reconnecting subtitle indicators stay hidden; the D1 top banner owns sync status.
  const environmentIndicator = null;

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
