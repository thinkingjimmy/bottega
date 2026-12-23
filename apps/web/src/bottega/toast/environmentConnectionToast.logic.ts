/**
 * [INPUT]: Enabled environment availability snapshots, active thread environment ID, route pathname, and visibility deadlines.
 * [OUTPUT]: Pure background reconnect/offline toast selection and anti-flicker state machine for desktop/web notifications.
 * [POS]: Coordinates bottom-right connection toasts so background host drops stay visible without colliding with the active composer or flashing on brief blips.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isOfflineLikeAvailability,
  type EnvironmentListAvailability,
} from "@t3tools/client-runtime/bottega/environment-availability";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

export const BACKGROUND_CONNECTION_TOAST_SHOW_DELAY_MS = 2_000;

export interface BackgroundConnectionHost {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly availability: EnvironmentListAvailability;
  readonly enabled: boolean;
  readonly awaitingApproval?: boolean;
}

export interface BackgroundToastHostRef {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export interface BackgroundConnectionToastNotice {
  readonly kind: "reconnecting" | "offline";
  readonly hosts: ReadonlyArray<BackgroundToastHostRef>;
}

export type BackgroundConnectionToastState =
  | { readonly phase: "idle" }
  | {
      readonly phase: "waiting";
      readonly deadlineMs: number;
      readonly notice: BackgroundConnectionToastNotice;
    }
  | {
      readonly phase: "visible";
      readonly notice: BackgroundConnectionToastNotice;
      readonly trackedHosts: ReadonlyArray<BackgroundToastHostRef>;
    }
  | {
      readonly phase: "yielded";
      readonly trackedHosts: ReadonlyArray<BackgroundToastHostRef>;
    };

export const INITIAL_BACKGROUND_CONNECTION_TOAST_STATE: BackgroundConnectionToastState = {
  phase: "idle",
};

/** Routes where a background connection toast would duplicate or interrupt the screen itself. */
export function shouldSuppressBackgroundConnectionToastRoute(pathname: string): boolean {
  return (
    pathname === "/welcome" ||
    pathname === "/settings/access" ||
    pathname.startsWith("/settings/access/") ||
    pathname === "/settings/connections" ||
    pathname.startsWith("/settings/connections/")
  );
}

/**
 * Tracks enabled hosts that have been live or actively connecting during this session so a
 * secondary computer that was already asleep at app launch does not trigger a cold-start toast.
 */
export function updateObservedActiveHosts(
  current: ReadonlySet<EnvironmentId>,
  hosts: ReadonlyArray<BackgroundConnectionHost>,
): ReadonlySet<EnvironmentId> {
  const activeIds = new Set<EnvironmentId>();
  let changed = false;

  for (const host of hosts) {
    if (!host.enabled || host.awaitingApproval === true) continue;
    if (!isOfflineLikeAvailability(host.availability)) {
      activeIds.add(host.environmentId);
      if (!current.has(host.environmentId)) {
        changed = true;
      }
    } else if (current.has(host.environmentId)) {
      activeIds.add(host.environmentId);
    }
  }

  if (!changed && activeIds.size === current.size) {
    return current;
  }
  return activeIds;
}

/**
 * Retains dismissed host IDs only while each dismissed host remains unavailable, so a dismissed
 * host re-arms after recovery and never suppresses a different host that drops later.
 */
export function pruneDismissedHostIds(
  dismissedHostIds: ReadonlySet<EnvironmentId>,
  hosts: ReadonlyArray<BackgroundConnectionHost>,
): ReadonlySet<EnvironmentId> {
  if (dismissedHostIds.size === 0) return dismissedHostIds;
  const hostById = new Map(hosts.map((host) => [host.environmentId, host] as const));
  let changed = false;
  const next = new Set<EnvironmentId>();

  for (const environmentId of dismissedHostIds) {
    const host = hostById.get(environmentId);
    const stillUnavailable =
      host !== undefined &&
      host.enabled &&
      host.awaitingApproval !== true &&
      host.availability !== "online";
    if (stillUnavailable) {
      next.add(environmentId);
    } else {
      changed = true;
    }
  }

  return changed ? next : dismissedHostIds;
}

export interface BackgroundConnectionEvaluation {
  readonly notice: BackgroundConnectionToastNotice | null;
  readonly unavailableHostIds: ReadonlySet<EnvironmentId>;
  readonly hostById: ReadonlyMap<EnvironmentId, BackgroundConnectionHost>;
}

/**
 * Selects background hosts that should appear in the desktop notification slot, excluding the
 * active thread's environment (whose composer strip owns its status) and individually dismissed
 * hosts. Offline hosts take priority over reconnecting ones so their recovery action stays visible.
 */
export function evaluateBackgroundConnectionHosts(input: {
  readonly hosts: ReadonlyArray<BackgroundConnectionHost>;
  readonly observedActiveIds: ReadonlySet<EnvironmentId>;
  readonly dismissedHostIds: ReadonlySet<EnvironmentId>;
  readonly activeThreadEnvironmentId: EnvironmentId | null;
  readonly suppressedByRoute: boolean;
}): BackgroundConnectionEvaluation {
  const hostById = new Map<EnvironmentId, BackgroundConnectionHost>();
  const unavailableHostIds = new Set<EnvironmentId>();
  const reconnecting: BackgroundToastHostRef[] = [];
  const offline: BackgroundToastHostRef[] = [];

  for (const host of input.hosts) {
    hostById.set(host.environmentId, host);
    if (!host.enabled || host.awaitingApproval === true) continue;

    const isReconnecting =
      host.availability === "connecting" || host.availability === "reconnecting";
    // bottega: A computer whose remote control is off is not a connection problem and gets no
    // toast; only a genuinely offline host reports.
    const isDroppedOffline =
      host.availability === "offline" && input.observedActiveIds.has(host.environmentId);

    if (!isReconnecting && !isDroppedOffline) continue;
    unavailableHostIds.add(host.environmentId);

    if (input.suppressedByRoute) continue;
    if (host.environmentId === input.activeThreadEnvironmentId) continue;
    if (input.dismissedHostIds.has(host.environmentId)) continue;

    const ref: BackgroundToastHostRef = {
      environmentId: host.environmentId,
      label: host.label,
    };
    if (isDroppedOffline) {
      offline.push(ref);
    } else {
      reconnecting.push(ref);
    }
  }

  if (offline.length > 0) {
    return {
      notice: { kind: "offline", hosts: offline },
      unavailableHostIds,
      hostById,
    };
  }
  if (reconnecting.length > 0) {
    return {
      notice: { kind: "reconnecting", hosts: reconnecting },
      unavailableHostIds,
      hostById,
    };
  }
  return { notice: null, unavailableHostIds, hostById };
}

function sameHostRefs(
  left: ReadonlyArray<BackgroundToastHostRef>,
  right: ReadonlyArray<BackgroundToastHostRef>,
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i]!.environmentId !== right[i]!.environmentId || left[i]!.label !== right[i]!.label) {
      return false;
    }
  }
  return true;
}

function sameNotice(
  left: BackgroundConnectionToastNotice,
  right: BackgroundConnectionToastNotice,
): boolean {
  return left.kind === right.kind && sameHostRefs(left.hosts, right.hosts);
}

function mergeTrackedHosts(
  existing: ReadonlyArray<BackgroundToastHostRef>,
  incoming: ReadonlyArray<BackgroundToastHostRef>,
  hostById: ReadonlyMap<EnvironmentId, BackgroundConnectionHost>,
  unavailableHostIds: ReadonlySet<EnvironmentId>,
): ReadonlyArray<BackgroundToastHostRef> {
  const byId = new Map<EnvironmentId, BackgroundToastHostRef>();
  for (const host of existing) {
    const live = hostById.get(host.environmentId);
    if (live?.enabled && unavailableHostIds.has(host.environmentId)) {
      byId.set(host.environmentId, { environmentId: host.environmentId, label: live.label });
    }
  }
  for (const host of incoming) {
    byId.set(host.environmentId, host);
  }
  return [...byId.values()];
}

function anyHostStillUnavailable(
  trackedHosts: ReadonlyArray<BackgroundToastHostRef>,
  unavailableHostIds: ReadonlySet<EnvironmentId>,
): boolean {
  return trackedHosts.some((host) => unavailableHostIds.has(host.environmentId));
}

/**
 * Checks whether the visibility state machine needs a transition without reading the wall clock.
 * Keeps `Date.now()` inside the React state updater so React Compiler never caches a stale clock.
 */
export function needsBackgroundConnectionToastStep(
  state: BackgroundConnectionToastState,
  evaluation: BackgroundConnectionEvaluation,
  deadlinePassed: boolean,
): boolean {
  const { notice, unavailableHostIds, hostById } = evaluation;
  switch (state.phase) {
    case "idle":
      return notice !== null;
    case "waiting":
      return notice === null || deadlinePassed || !sameNotice(state.notice, notice);
    case "visible": {
      if (notice === null) return true;
      const nextTracked = mergeTrackedHosts(
        state.trackedHosts,
        notice.hosts,
        hostById,
        unavailableHostIds,
      );
      return !sameNotice(state.notice, notice) || !sameHostRefs(state.trackedHosts, nextTracked);
    }
    case "yielded":
      return notice !== null || !anyHostStillUnavailable(state.trackedHosts, unavailableHostIds);
  }
}

/**
 * Advances the anti-flicker toast visibility state machine.
 * Returns the exact same reference when no transition is needed so render-phase reconciliation stays
 * idempotent.
 */
export function stepBackgroundConnectionToast(
  state: BackgroundConnectionToastState,
  evaluation: BackgroundConnectionEvaluation,
  options: {
    readonly nowMs: number;
    readonly deadlinePassed: boolean;
    readonly showDelayMs?: number;
  },
): BackgroundConnectionToastState {
  const showDelayMs = options.showDelayMs ?? BACKGROUND_CONNECTION_TOAST_SHOW_DELAY_MS;
  const { notice, unavailableHostIds, hostById } = evaluation;

  switch (state.phase) {
    case "idle": {
      if (notice === null) return state;
      if (showDelayMs <= 0) {
        return {
          phase: "visible",
          notice,
          trackedHosts: notice.hosts,
        };
      }
      return {
        phase: "waiting",
        deadlineMs: options.nowMs + showDelayMs,
        notice,
      };
    }

    case "waiting": {
      if (notice === null) {
        return INITIAL_BACKGROUND_CONNECTION_TOAST_STATE;
      }
      if (options.deadlinePassed || options.nowMs >= state.deadlineMs) {
        return {
          phase: "visible",
          notice,
          trackedHosts: notice.hosts,
        };
      }
      return sameNotice(state.notice, notice) ? state : { ...state, notice };
    }

    case "visible": {
      if (notice !== null) {
        const nextTracked = mergeTrackedHosts(
          state.trackedHosts,
          notice.hosts,
          hostById,
          unavailableHostIds,
        );
        if (sameNotice(state.notice, notice) && sameHostRefs(state.trackedHosts, nextTracked)) {
          return state;
        }
        return {
          phase: "visible",
          notice,
          trackedHosts: nextTracked,
        };
      }

      if (anyHostStillUnavailable(state.trackedHosts, unavailableHostIds)) {
        return {
          phase: "yielded",
          trackedHosts: state.trackedHosts,
        };
      }

      return INITIAL_BACKGROUND_CONNECTION_TOAST_STATE;
    }

    case "yielded": {
      if (notice !== null) {
        const nextTracked = mergeTrackedHosts(
          state.trackedHosts,
          notice.hosts,
          hostById,
          unavailableHostIds,
        );
        return {
          phase: "visible",
          notice,
          trackedHosts: nextTracked,
        };
      }
      if (!anyHostStillUnavailable(state.trackedHosts, unavailableHostIds)) {
        return INITIAL_BACKGROUND_CONNECTION_TOAST_STATE;
      }
      return state;
    }
  }
}

/** Adds currently visible toast hosts to the per-host dismissal set and resets the visible slot. */
export function dismissBackgroundConnectionToast(
  state: BackgroundConnectionToastState,
  dismissedHostIds: ReadonlySet<EnvironmentId>,
): {
  readonly state: BackgroundConnectionToastState;
  readonly dismissedHostIds: ReadonlySet<EnvironmentId>;
} {
  if (state.phase !== "visible") {
    return { state, dismissedHostIds };
  }
  const nextDismissed = new Set(dismissedHostIds);
  for (const host of state.notice.hosts) {
    nextDismissed.add(host.environmentId);
  }
  return {
    state: INITIAL_BACKGROUND_CONNECTION_TOAST_STATE,
    dismissedHostIds: nextDismissed,
  };
}

export function activeBackgroundConnectionToastNotice(
  state: BackgroundConnectionToastState,
): BackgroundConnectionToastNotice | null {
  return state.phase === "visible" ? state.notice : null;
}

export function backgroundConnectionToastDeadlineMs(
  state: BackgroundConnectionToastState,
): number | null {
  return state.phase === "waiting" ? state.deadlineMs : null;
}
