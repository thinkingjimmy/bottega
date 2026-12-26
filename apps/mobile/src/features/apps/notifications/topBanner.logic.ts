/**
 * [INPUT]: Workspace connection state, environment summaries, host availability, delayed syncing environment IDs, server configs, active top notice registrations, and the message resolver.
 * [OUTPUT]: Pure connection and syncing banner derivations, slot-aware syncing banner anti-flicker state machine, and single-slot window-wide top notification priority arbitration.
 * [POS]: Decides what appears in the mobile top push notification slot without coupling to React views.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import { resolveSteadyShellAlwaysOn } from "@t3tools/client-runtime/bottega/steady-shell-always-on";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../../i18n/messages";
import type {
  ServerConfigByEnvironmentId,
  WorkspaceEnvironment,
  WorkspaceState,
} from "../../../state/workspaceModel";
import { runtimeConnectionErrorText } from "../../connection/environmentStatusText";

export type WorkspaceConnectionBanner =
  | {
      readonly kind: "offline";
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "error";
      readonly title: string;
      readonly description: string;
    };

export interface WorkspaceSyncBanner {
  readonly kind: "syncing";
  readonly title: string;
  readonly description: string;
}

export type TopNoticeKind =
  | "device"
  | "undo"
  | "copy"
  | "git"
  | "connection"
  | "hostPressure"
  | "syncing";

export interface ActiveTopNotice {
  readonly id: string;
  readonly kind: TopNoticeKind;
  readonly seq: number;
}

const TOP_NOTICE_PRIORITY: Record<TopNoticeKind, number> = {
  undo: 0,
  copy: 1,
  git: 2,
  device: 3,
  connection: 4,
  hostPressure: 5,
  syncing: 6,
};

/**
 * Extra delay after `syncingThreadsEnvironmentIdsAtom`'s 180ms gate (~450ms total from foreground
 * return) before claiming the full-width syncing banner slot so quick reconnects never flash.
 * Tune against real-device dev-build timing logs after P0 lands.
 */
export const SYNC_BANNER_SHOW_DELAY_MS = 270;

/**
 * Minimum duration the full-width syncing banner stays visible once it actually takes the slot.
 * Manual swipe-to-dismiss and higher-priority notices bypass this immediately.
 * Tune against real-device dev-build timing logs after P0 lands.
 */
export const SYNC_BANNER_MIN_VISIBLE_MS = 600;

/**
 * Connection-slot notices stay reserved for device-wide offline and fatal connection failures.
 * Rule update: foreground thread syncing now surfaces separately via `deriveWorkspaceSyncBanner`
 * in the lowest-priority `"syncing"` top-banner slot on Home and the split sidebar because
 * transient inline "Connecting" row labels are suppressed during reconnects.
 */
export function deriveWorkspaceConnectionBanner(
  state: WorkspaceState,
  environments: ReadonlyArray<WorkspaceEnvironment> = [],
  resolve: MessageResolver = mSource,
  availabilityById: ReadonlyMap<EnvironmentId, EnvironmentListIssue> = new Map(),
): WorkspaceConnectionBanner | null {
  if (state.isLoadingConnections || !state.hasConnections) return null;

  if (state.networkStatus === "offline") {
    return {
      kind: "offline",
      title: resolve(msg("This device is offline")),
      description: resolve(msg("Showing cached threads until you reconnect.")),
    };
  }

  if (state.hasReadyEnvironment) return null;
  if (state.hasConnectingEnvironment || state.connectingEnvironments.length > 0) return null;
  if (state.hasPendingShellSnapshot) return null;

  const failedEnvironments = environments.filter(
    (environment) => environment.isEnabled && environment.connectionError !== null,
  );
  // A paused computer is no failure to announce: its rows say so, and the phone cannot fix
  // it. The banner names the next computer that failed, if any.
  const failedEnvironment = failedEnvironments.find(
    (environment) => availabilityById.get(environment.environmentId) !== "remoteControlPaused",
  );
  if (failedEnvironment === undefined && failedEnvironments.length > 0) return null;
  const connectionError = runtimeConnectionErrorText(failedEnvironment ?? state, resolve);
  if (connectionError !== null) {
    return {
      kind: "error",
      title:
        failedEnvironment !== undefined
          ? resolve(
              msg`Could not connect to ${{ environment: failedEnvironment.environmentLabel }}`,
            )
          : resolve(msg("Connection failed")),
      description: connectionError,
    };
  }

  if (state.hasLoadedShellSnapshot) {
    return {
      kind: "error",
      title: resolve(msg("Not connected")),
      description: resolve(msg("Check your environment connections in Settings.")),
    };
  }

  return null;
}

export interface DeriveWorkspaceSyncBannerInput {
  readonly state: WorkspaceState;
  readonly environments: ReadonlyArray<WorkspaceEnvironment>;
  readonly syncingEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly availabilityById?: ReadonlyMap<EnvironmentId, EnvironmentListIssue>;
  readonly serverConfigs?: ServerConfigByEnvironmentId | undefined;
}

/**
 * Derives the Scheme D1 syncing banner from `syncingThreadsEnvironmentIdsAtom` using the same host
 * filter as `steadyShells.ts` `activeConnection`, with an all-laptop fallback when every enabled
 * host is non-always-on.
 */
export function deriveWorkspaceSyncBanner(
  input: DeriveWorkspaceSyncBannerInput,
  resolve: MessageResolver = mSource,
): WorkspaceSyncBanner | null {
  if (
    input.state.isLoadingConnections ||
    !input.state.hasConnections ||
    input.state.networkStatus === "offline" ||
    input.syncingEnvironmentIds.size === 0
  ) {
    return null;
  }

  const enabledEnvironments = input.environments.filter((environment) => environment.isEnabled);
  if (enabledEnvironments.length === 0) return null;

  const isAlwaysOn = (environment: WorkspaceEnvironment) =>
    resolveSteadyShellAlwaysOn(input.serverConfigs?.get(environment.environmentId)?.environment) !==
    false;
  const allEnabledAreNonAlwaysOn = enabledEnvironments.every(
    (environment) => !isAlwaysOn(environment),
  );

  const eligibleEnvironments = enabledEnvironments.filter((environment) => {
    if (!input.syncingEnvironmentIds.has(environment.environmentId)) return false;
    if (environment.connectionState === "connected") return true;
    const issue = input.availabilityById?.get(environment.environmentId);
    if (issue === "syncing") return true;
    if (issue !== undefined && issue !== "connecting") return false;
    if (environment.connectionState !== "connecting") return false;
    return isAlwaysOn(environment) || allEnabledAreNonAlwaysOn;
  });

  if (eligibleEnvironments.length === 0) return null;

  const description = resolve(msg("Updating to the latest state."));
  if (eligibleEnvironments.length === 1) {
    const computer = eligibleEnvironments[0]!.environmentLabel;
    return {
      kind: "syncing",
      title: resolve(msg`Syncing ${{ computer }}`),
      description,
    };
  }

  const count = eligibleEnvironments.length;
  return {
    kind: "syncing",
    title: resolve(msg`Syncing ${{ count }} computers`),
    description,
  };
}

export interface SyncCycleTrackerState {
  readonly cycleId: number;
  readonly active: boolean;
}

export const INITIAL_SYNC_CYCLE_TRACKER: SyncCycleTrackerState = {
  cycleId: 0,
  active: false,
};

/**
 * Advances a monotonic cycle ID whenever the underlying syncing environment set transitions from
 * empty to non-empty, independent of overlay mount state or transient banner filtering.
 */
export function stepSyncCycleTracker(
  state: SyncCycleTrackerState,
  isSyncing: boolean,
): SyncCycleTrackerState {
  if (isSyncing === state.active) return state;
  return isSyncing ? { cycleId: state.cycleId + 1, active: true } : { ...state, active: false };
}

export function activeSyncCycleId(state: SyncCycleTrackerState): number | null {
  return state.active ? state.cycleId : null;
}

export interface SyncBannerVisibilityState {
  readonly phase: "idle" | "waiting" | "ready" | "visible" | "lingering";
  readonly deadlineMs: number | null;
  readonly shownAtMs: number | null;
  readonly banner: WorkspaceSyncBanner | null;
}

export const IDLE_SYNC_BANNER_VISIBILITY: SyncBannerVisibilityState = {
  phase: "idle",
  deadlineMs: null,
  shownAtMs: null,
  banner: null,
};

function sameSyncBanner(
  left: WorkspaceSyncBanner | null,
  right: WorkspaceSyncBanner | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return left.title === right.title && left.description === right.description;
}

export function wantsSyncBannerSlot(state: SyncBannerVisibilityState): boolean {
  return state.phase === "ready" || state.phase === "visible" || state.phase === "lingering";
}

export function needsSyncBannerVisibilityStep(
  state: SyncBannerVisibilityState,
  banner: WorkspaceSyncBanner | null,
  options: {
    readonly deadlinePassed: boolean;
    readonly suppressed: boolean;
    readonly dismissed: boolean;
    readonly ownsSlot: boolean;
  },
): boolean {
  if (options.dismissed) {
    return state.phase !== "idle";
  }
  switch (state.phase) {
    case "idle":
      return banner !== null && !options.suppressed;
    case "waiting":
      return (
        banner === null ||
        options.suppressed ||
        options.deadlinePassed ||
        !sameSyncBanner(state.banner, banner)
      );
    case "ready":
      return (
        banner === null ||
        options.suppressed ||
        options.ownsSlot ||
        !sameSyncBanner(state.banner, banner)
      );
    case "visible":
      return (
        banner === null ||
        options.suppressed ||
        !options.ownsSlot ||
        !sameSyncBanner(state.banner, banner)
      );
    case "lingering":
      return banner !== null || options.suppressed || !options.ownsSlot || options.deadlinePassed;
  }
}

export function stepSyncBannerVisibility(
  state: SyncBannerVisibilityState,
  banner: WorkspaceSyncBanner | null,
  options: {
    readonly nowMs: number;
    readonly deadlinePassed: boolean;
    readonly suppressed: boolean;
    readonly dismissed: boolean;
    readonly ownsSlot: boolean;
    readonly showDelayMs?: number;
    readonly minVisibleMs?: number;
  },
): SyncBannerVisibilityState {
  if (options.dismissed) {
    return IDLE_SYNC_BANNER_VISIBILITY;
  }
  const showDelayMs = options.showDelayMs ?? SYNC_BANNER_SHOW_DELAY_MS;
  const minVisibleMs = options.minVisibleMs ?? SYNC_BANNER_MIN_VISIBLE_MS;
  switch (state.phase) {
    case "idle":
      if (banner === null || options.suppressed) return state;
      if (showDelayMs <= 0) {
        return options.ownsSlot
          ? { phase: "visible", deadlineMs: null, shownAtMs: options.nowMs, banner }
          : { phase: "ready", deadlineMs: null, shownAtMs: null, banner };
      }
      return {
        phase: "waiting",
        deadlineMs: options.nowMs + showDelayMs,
        shownAtMs: null,
        banner,
      };
    case "waiting":
      if (banner === null || options.suppressed) return IDLE_SYNC_BANNER_VISIBILITY;
      if (
        options.deadlinePassed ||
        (state.deadlineMs !== null && options.nowMs >= state.deadlineMs)
      ) {
        return options.ownsSlot
          ? { phase: "visible", deadlineMs: null, shownAtMs: options.nowMs, banner }
          : { phase: "ready", deadlineMs: null, shownAtMs: null, banner };
      }
      return sameSyncBanner(state.banner, banner) ? state : { ...state, banner };
    case "ready":
      // Sync finished before this notice ever owned the slot: drop immediately without lingering.
      if (banner === null || options.suppressed) return IDLE_SYNC_BANNER_VISIBILITY;
      if (options.ownsSlot) {
        return { phase: "visible", deadlineMs: null, shownAtMs: options.nowMs, banner };
      }
      return sameSyncBanner(state.banner, banner) ? state : { ...state, banner };
    case "visible":
      if (options.suppressed) return IDLE_SYNC_BANNER_VISIBILITY;
      if (!options.ownsSlot) {
        return banner === null
          ? IDLE_SYNC_BANNER_VISIBILITY
          : { phase: "ready", deadlineMs: null, shownAtMs: null, banner };
      }
      if (banner === null) {
        const shownAtMs = state.shownAtMs ?? options.nowMs;
        const lingerUntil = shownAtMs + minVisibleMs;
        if (options.nowMs < lingerUntil && state.banner !== null) {
          return {
            phase: "lingering",
            deadlineMs: lingerUntil,
            shownAtMs,
            banner: state.banner,
          };
        }
        return IDLE_SYNC_BANNER_VISIBILITY;
      }
      return sameSyncBanner(state.banner, banner) ? state : { ...state, banner };
    case "lingering":
      if (options.suppressed || !options.ownsSlot) return IDLE_SYNC_BANNER_VISIBILITY;
      if (banner !== null) {
        return {
          phase: "visible",
          deadlineMs: null,
          shownAtMs: state.shownAtMs ?? options.nowMs,
          banner,
        };
      }
      if (
        options.deadlinePassed ||
        (state.deadlineMs !== null && options.nowMs >= state.deadlineMs)
      ) {
        return IDLE_SYNC_BANNER_VISIBILITY;
      }
      return state;
  }
}

export function activeSyncBannerFromVisibility(
  state: SyncBannerVisibilityState,
): WorkspaceSyncBanner | null {
  return state.phase === "visible" || state.phase === "lingering" ? state.banner : null;
}

/**
 * Single-slot arbiter across all mounted surfaces (compact and split workspaces):
 * P0 undo > copy > git > P1 offline/connection error > P2 host pressure > P3 syncing.
 * Within the same kind, the most recently registered notice wins.
 */
export function selectWinningTopNoticeId(entries: ReadonlyArray<ActiveTopNotice>): string | null {
  let winner: ActiveTopNotice | null = null;
  for (const entry of entries) {
    if (
      winner === null ||
      TOP_NOTICE_PRIORITY[entry.kind] < TOP_NOTICE_PRIORITY[winner.kind] ||
      (TOP_NOTICE_PRIORITY[entry.kind] === TOP_NOTICE_PRIORITY[winner.kind] &&
        entry.seq > winner.seq)
    ) {
      winner = entry;
    }
  }
  return winner?.id ?? null;
}
