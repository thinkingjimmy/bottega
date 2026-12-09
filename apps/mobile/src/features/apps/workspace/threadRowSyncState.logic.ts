/**
 * [INPUT]: Thread row base status, host availability issue, approval wait flag, delayed stale-row state, and pending local sync flag.
 * [OUTPUT]: Unified row display status, unseen-completion suppression, gentle syncing dimming flag, and host availability indicator.
 * [POS]: Enforces a single offline/approval > syncing (180ms delayed) > normal priority so mobile thread rows transition in one step.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  resolveRowAvailabilityIndicator,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";

import type { ThreadListV2Status } from "../../threads/threadListV2";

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
  readonly environmentIndicator: EnvironmentListIssue | null;
}

function isTransientConnectionStatus(status: ThreadListV2Status): boolean {
  return status === "connecting" || status === "reconnecting";
}

function isStaleRuntimeStatus(status: ThreadListV2Status): boolean {
  return status === "working" || status === "waiting";
}

function resolveImmediateAvailabilityIndicator(input: {
  readonly variant: "card" | "slim";
  readonly status: ThreadListV2Status;
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
}): EnvironmentListIssue | null {
  if (input.variant === "slim") return input.environmentAvailability ?? null;
  return resolveRowAvailabilityIndicator(input.status, input.environmentAvailability);
}

/**
 * Priority: offline / awaitingApproval (immediate) > transient connect & >180ms stale syncing
 * (suppress 0ms "Connecting", hide stale working/waiting timers and old "Done", dim row) > normal.
 */
export function resolveThreadRowSyncPresentation(
  input: ThreadRowSyncStateInput,
): ThreadRowSyncPresentation {
  const isOffline = input.environmentAvailability === "offline" || input.baseStatus === "offline";

  // Priority 1: Offline and approval-pending hosts bypass the 180ms sync hold.
  if (isOffline || input.awaitingApproval === true) {
    return {
      status: input.baseStatus,
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: resolveImmediateAvailabilityIndicator({
        variant: input.variant,
        status: input.baseStatus,
        environmentAvailability: input.environmentAvailability,
      }),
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
