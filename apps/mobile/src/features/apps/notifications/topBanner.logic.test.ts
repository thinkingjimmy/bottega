/**
 * [INPUT]: Workspace connection state fixtures, server config fixtures, syncing environment sets, shared dismissal helpers, and active top-slot notice registrations.
 * [OUTPUT]: Unit test coverage for connection/syncing banner gating, slot-aware anti-flicker visibility transitions, shared cycle dismissal, and window-wide top-slot arbitration.
 * [POS]: Verifies D1 syncing banner host filtering, Copy Option 1, shared dismissal, slot-aware min-visible timing, and priority ordering.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import type {
  ServerConfigByEnvironmentId,
  WorkspaceEnvironment,
  WorkspaceState,
} from "../../../state/workspaceModel";
import {
  IDLE_SYNC_BANNER_VISIBILITY,
  INITIAL_SYNC_CYCLE_TRACKER,
  SYNC_BANNER_MIN_VISIBLE_MS,
  SYNC_BANNER_SHOW_DELAY_MS,
  activeSyncBannerFromVisibility,
  activeSyncCycleId,
  deriveWorkspaceConnectionBanner,
  deriveWorkspaceSyncBanner,
  selectWinningTopNoticeId,
  stepSyncBannerVisibility,
  stepSyncCycleTracker,
  wantsSyncBannerSlot,
} from "./topBanner.logic";

const ENV_MINI = "env-mini" as EnvironmentId;
const ENV_LAPTOP = "env-laptop" as EnvironmentId;
const ENV_STUDIO = "env-studio" as EnvironmentId;

function workspaceState(overrides: Partial<WorkspaceState> = {}): WorkspaceState {
  return {
    isLoadingConnections: false,
    hasConnections: true,
    hasLoadedShellSnapshot: true,
    hasPendingShellSnapshot: false,
    hasSyncingConnectedEnvironment: false,
    hasReadyEnvironment: true,
    hasConnectingEnvironment: false,
    connectingEnvironments: [],
    connectionState: "connected",
    connectionError: null,
    shellSnapshotError: null,
    networkStatus: "online",
    ...overrides,
  };
}

function environment(overrides: Partial<WorkspaceEnvironment> = {}): WorkspaceEnvironment {
  return {
    environmentId: ENV_MINI,
    environmentLabel: "JimmyWong's Mac mini",
    displayUrl: "https://example.test",
    isRelayManaged: true,
    isEnabled: true,
    connectionState: "connected",
    connectionError: null,
    connectionErrorTraceId: null,
    ...overrides,
  };
}

function serverConfigs(
  entries: ReadonlyArray<
    readonly [
      EnvironmentId,
      {
        readonly machine: "desktop" | "laptop" | "server" | "unknown";
        readonly alwaysOn?: boolean;
      },
    ]
  >,
): ServerConfigByEnvironmentId {
  return new Map(
    entries.map(([id, descriptor]) => [
      id,
      {
        environment: {
          environmentId: id,
          label: id,
          platform: { os: "darwin", arch: "arm64", machine: descriptor.machine },
          serverVersion: "0.1.15",
          capabilities: {},
          ...(descriptor.alwaysOn === undefined ? {} : { alwaysOn: descriptor.alwaysOn }),
        },
      } as unknown as ServerConfig,
    ]),
  );
}

describe("deriveWorkspaceConnectionBanner", () => {
  it("stays silent while environments are reconnecting or syncing in the background", () => {
    const reconnectingEnv = environment({
      connectionState: "reconnecting",
      connectionError: "Could not reach host",
    });

    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({
          hasReadyEnvironment: false,
          hasConnectingEnvironment: true,
          connectingEnvironments: [reconnectingEnv],
          connectionState: "reconnecting",
          connectionError: "Could not reach host",
        }),
        [reconnectingEnv],
      ),
    ).toBeNull();

    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({
          hasReadyEnvironment: true,
          hasSyncingConnectedEnvironment: true,
          hasPendingShellSnapshot: true,
        }),
      ),
    ).toBeNull();
  });

  it("stays silent before connections load or when no environment is paired", () => {
    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({ isLoadingConnections: true, hasReadyEnvironment: false }),
      ),
    ).toBeNull();
    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({
          hasConnections: false,
          hasReadyEnvironment: false,
          networkStatus: "offline",
        }),
      ),
    ).toBeNull();
  });

  it("returns an offline banner when the device itself loses connectivity", () => {
    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({
          hasReadyEnvironment: false,
          networkStatus: "offline",
          connectionState: "offline",
        }),
      ),
    ).toEqual({
      kind: "offline",
      title: "This device is offline",
      description: "Showing cached threads until you reconnect.",
    });
  });

  it("returns a connection error banner naming the failing host when no environment can connect", () => {
    const failedEnv = environment({
      environmentLabel: "MacBook Pro",
      connectionState: "error",
      connectionError: "Pairing credential expired",
    });

    expect(
      deriveWorkspaceConnectionBanner(
        workspaceState({
          hasReadyEnvironment: false,
          hasConnectingEnvironment: false,
          connectionState: "error",
          connectionError: "Pairing credential expired",
        }),
        [failedEnv],
      ),
    ).toEqual({
      kind: "error",
      title: "Could not connect to MacBook Pro",
      description: "Pairing credential expired",
    });
  });

  it("announces no failure for a paused computer, and names the next computer that failed", () => {
    const pausedEnv = environment({
      environmentId: ENV_MINI,
      connectionState: "error",
      connectionError: "Remote control is paused.",
    });
    const failedEnv = environment({
      environmentId: ENV_LAPTOP,
      environmentLabel: "MacBook Pro",
      connectionState: "error",
      connectionError: "Pairing credential expired",
    });
    const state = workspaceState({
      hasReadyEnvironment: false,
      connectionState: "error",
      connectionError: "Remote control is paused.",
    });
    const paused = new Map([[ENV_MINI, "remoteControlPaused" as const]]);

    expect(deriveWorkspaceConnectionBanner(state, [pausedEnv], undefined, paused)).toBeNull();
    expect(
      deriveWorkspaceConnectionBanner(state, [pausedEnv, failedEnv], undefined, paused),
    ).toEqual({
      kind: "error",
      title: "Could not connect to MacBook Pro",
      description: "Pairing credential expired",
    });
  });
});

describe("deriveWorkspaceSyncBanner", () => {
  it("returns null when offline, loading, empty, or when hosts are retrying with errors", () => {
    const mini = environment({ environmentId: ENV_MINI, connectionState: "connected" });

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState({ networkStatus: "offline" }),
        environments: [mini],
        syncingEnvironmentIds: new Set([ENV_MINI]),
      }),
    ).toBeNull();

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [mini],
        syncingEnvironmentIds: new Set(),
      }),
    ).toBeNull();

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [
          environment({
            environmentId: ENV_MINI,
            connectionState: "reconnecting",
            connectionError: "Host offline",
          }),
        ],
        syncingEnvironmentIds: new Set([ENV_MINI]),
      }),
    ).toBeNull();
  });

  it("starts the sync banner only after the host answers and never while waiting for authorization", () => {
    const details = {
      state: workspaceState(),
      syncingEnvironmentIds: new Set([ENV_MINI]),
    };
    expect(
      deriveWorkspaceSyncBanner({
        ...details,
        environments: [environment({ environmentId: ENV_MINI, connectionState: "reconnecting" })],
        availabilityById: new Map([[ENV_MINI, "syncing"]]),
      })?.kind,
    ).toBe("syncing");
    expect(
      deriveWorkspaceSyncBanner({
        ...details,
        environments: [environment({ environmentId: ENV_MINI, connectionState: "connecting" })],
        availabilityById: new Map([[ENV_MINI, "authorization"]]),
      }),
    ).toBeNull();
  });

  it("never describes a disconnected session as already syncing", () => {
    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [
          environment({
            environmentId: ENV_MINI,
            connectionState: "reconnecting",
            connectionError: null,
          }),
        ],
        syncingEnvironmentIds: new Set([ENV_MINI]),
      }),
    ).toBeNull();
  });

  it("excludes connecting sleeping laptops when an always-on host exists, while still counting connected laptops", () => {
    const mini = environment({
      environmentId: ENV_MINI,
      environmentLabel: "JimmyWong's Mac mini",
      connectionState: "connecting",
    });
    const laptopConnecting = environment({
      environmentId: ENV_LAPTOP,
      environmentLabel: "Jimmy's MacBook Pro",
      connectionState: "connecting",
    });
    const configs = serverConfigs([
      [ENV_MINI, { machine: "desktop" }],
      [ENV_LAPTOP, { machine: "laptop" }],
    ]);

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [mini, laptopConnecting],
        syncingEnvironmentIds: new Set([ENV_MINI, ENV_LAPTOP]),
        serverConfigs: configs,
      }),
    ).toEqual({
      kind: "syncing",
      title: "Syncing JimmyWong's Mac mini",
      description: "Updating to the latest state.",
    });

    const laptopConnected = environment({
      environmentId: ENV_LAPTOP,
      environmentLabel: "Jimmy's MacBook Pro",
      connectionState: "connected",
    });
    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [
          environment({
            environmentId: ENV_MINI,
            environmentLabel: "JimmyWong's Mac mini",
            connectionState: "connected",
          }),
          laptopConnected,
        ],
        syncingEnvironmentIds: new Set([ENV_LAPTOP]),
        serverConfigs: configs,
      }),
    ).toEqual({
      kind: "syncing",
      title: "Syncing Jimmy's MacBook Pro",
      description: "Updating to the latest state.",
    });
  });

  it("includes connecting laptops under the all-laptop fallback when every enabled host is non-always-on", () => {
    const laptop = environment({
      environmentId: ENV_LAPTOP,
      environmentLabel: "Jimmy's MacBook Pro",
      connectionState: "connecting",
    });
    const disabledMini = environment({
      environmentId: ENV_MINI,
      environmentLabel: "Disabled Mac mini",
      isEnabled: false,
      connectionState: "available",
    });
    const configs = serverConfigs([
      [ENV_LAPTOP, { machine: "laptop", alwaysOn: false }],
      [ENV_MINI, { machine: "desktop", alwaysOn: true }],
    ]);

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [laptop, disabledMini],
        syncingEnvironmentIds: new Set([ENV_LAPTOP]),
        serverConfigs: configs,
      }),
    ).toEqual({
      kind: "syncing",
      title: "Syncing Jimmy's MacBook Pro",
      description: "Updating to the latest state.",
    });
  });

  it("formats multi-computer syncing using Copy Option 1", () => {
    const mini = environment({
      environmentId: ENV_MINI,
      environmentLabel: "Mac mini",
      connectionState: "connected",
    });
    const studio = environment({
      environmentId: ENV_STUDIO,
      environmentLabel: "Mac Studio",
      connectionState: "connected",
    });

    expect(
      deriveWorkspaceSyncBanner({
        state: workspaceState(),
        environments: [mini, studio],
        syncingEnvironmentIds: new Set([ENV_MINI, ENV_STUDIO]),
      }),
    ).toEqual({
      kind: "syncing",
      title: "Syncing 2 computers",
      description: "Updating to the latest state.",
    });
  });
});

describe("sync banner visibility state machine", () => {
  const oneHostBanner = {
    kind: "syncing" as const,
    title: "Syncing Mac mini",
    description: "Updating to the latest state.",
  };
  const twoHostBanner = {
    kind: "syncing" as const,
    title: "Syncing 2 computers",
    description: "Updating to the latest state.",
  };

  it("stays hidden when sync finishes before SYNC_BANNER_SHOW_DELAY_MS", () => {
    const waiting = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, oneHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    expect(waiting.phase).toBe("waiting");
    expect(waiting.deadlineMs).toBe(1_000 + SYNC_BANNER_SHOW_DELAY_MS);
    expect(wantsSyncBannerSlot(waiting)).toBe(false);
    expect(activeSyncBannerFromVisibility(waiting)).toBeNull();

    const finishedEarly = stepSyncBannerVisibility(waiting, null, {
      nowMs: 1_100,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    expect(finishedEarly).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
  });

  it("starts the minimum-visible timer only once the banner takes the slot and drops finished syncs that never took it", () => {
    let state = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, oneHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    // Delay elapses while a higher-priority notice owns the slot: becomes ready, not visible.
    state = stepSyncBannerVisibility(state, oneHostBanner, {
      nowMs: 1_000 + SYNC_BANNER_SHOW_DELAY_MS,
      deadlinePassed: true,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    expect(state.phase).toBe("ready");
    expect(state.shownAtMs).toBeNull();
    expect(wantsSyncBannerSlot(state)).toBe(true);
    expect(activeSyncBannerFromVisibility(state)).toBeNull();

    // If sync finishes while blocked by the higher-priority notice, it drops immediately without lingering.
    const dropped = stepSyncBannerVisibility(state, null, {
      nowMs: 1_400,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    expect(dropped).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
    expect(wantsSyncBannerSlot(dropped)).toBe(false);

    // If the higher-priority notice clears while sync is still running, min-visible starts from that moment.
    const shown = stepSyncBannerVisibility(state, oneHostBanner, {
      nowMs: 1_500,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
    });
    expect(shown.phase).toBe("visible");
    expect(shown.shownAtMs).toBe(1_500);
    expect(activeSyncBannerFromVisibility(shown)).toEqual(oneHostBanner);

    const lingering = stepSyncBannerVisibility(shown, null, {
      nowMs: 1_650,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
    });
    expect(lingering.phase).toBe("lingering");
    expect(lingering.deadlineMs).toBe(1_500 + SYNC_BANNER_MIN_VISIBLE_MS);

    // Preemption during lingering drops immediately so it cannot flash back after the higher notice clears.
    const preempted = stepSyncBannerVisibility(lingering, null, {
      nowMs: 1_700,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: false,
    });
    expect(preempted).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
  });

  it("updates copy in place while visible and clears after SYNC_BANNER_MIN_VISIBLE_MS", () => {
    let state = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, twoHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
      showDelayMs: 0,
    });
    expect(state.phase).toBe("visible");
    const shownAt = state.shownAtMs!;

    state = stepSyncBannerVisibility(state, oneHostBanner, {
      nowMs: shownAt + 100,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
    });
    expect(state.shownAtMs).toBe(shownAt);
    expect(activeSyncBannerFromVisibility(state)).toEqual(oneHostBanner);

    state = stepSyncBannerVisibility(state, null, {
      nowMs: shownAt + 150,
      deadlinePassed: false,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
    });
    expect(state.phase).toBe("lingering");

    state = stepSyncBannerVisibility(state, null, {
      nowMs: shownAt + SYNC_BANNER_MIN_VISIBLE_MS,
      deadlinePassed: true,
      suppressed: false,
      dismissed: false,
      ownsSlot: true,
    });
    expect(state).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
  });

  it("keys dismissal to the underlying syncing set cycle so temporary banner gaps keep dismissal and unmounted cycle ends still reset", () => {
    let tracker = stepSyncCycleTracker(INITIAL_SYNC_CYCLE_TRACKER, true);
    const cycle1 = activeSyncCycleId(tracker);
    expect(cycle1).toBe(1);
    const dismissedForCycle = cycle1;

    // Even if the eligible banner briefly becomes null while the syncing set stays active, cycleId does not change.
    tracker = stepSyncCycleTracker(tracker, true);
    expect(activeSyncCycleId(tracker)).toBe(1);
    const stillDismissed = activeSyncCycleId(tracker) === dismissedForCycle;
    expect(stillDismissed).toBe(true);
    expect(
      stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, oneHostBanner, {
        nowMs: 2_000,
        deadlinePassed: false,
        suppressed: false,
        dismissed: stillDismissed,
        ownsSlot: false,
      }),
    ).toEqual(IDLE_SYNC_BANNER_VISIBILITY);

    // Once the syncing set empties (even with all overlays unmounted), the next sync increments the cycle ID.
    tracker = stepSyncCycleTracker(tracker, false);
    expect(activeSyncCycleId(tracker)).toBeNull();
    tracker = stepSyncCycleTracker(tracker, true);
    const cycle2 = activeSyncCycleId(tracker);
    expect(cycle2).toBe(2);
    expect(cycle2 === dismissedForCycle).toBe(false);

    const nextCycle = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, oneHostBanner, {
      nowMs: 3_000,
      deadlinePassed: false,
      suppressed: false,
      dismissed: cycle2 === dismissedForCycle,
      ownsSlot: false,
    });
    expect(nextCycle.phase).toBe("waiting");
  });
});

describe("selectWinningTopNoticeId", () => {
  it("enforces undo > copy > git > connection > hostPressure > syncing across split surfaces", () => {
    expect(
      selectWinningTopNoticeId([
        { id: "syncing", kind: "syncing", seq: 6 },
        { id: "pressure", kind: "hostPressure", seq: 1 },
        { id: "connection", kind: "connection", seq: 2 },
        { id: "git", kind: "git", seq: 3 },
        { id: "copy", kind: "copy", seq: 4 },
        { id: "undo", kind: "undo", seq: 5 },
      ]),
    ).toBe("undo");

    expect(
      selectWinningTopNoticeId([
        { id: "syncing", kind: "syncing", seq: 10 },
        { id: "pressure", kind: "hostPressure", seq: 1 },
        { id: "git", kind: "git", seq: 2 },
        { id: "copy", kind: "copy", seq: 3 },
      ]),
    ).toBe("copy");

    expect(
      selectWinningTopNoticeId([
        { id: "syncing", kind: "syncing", seq: 12 },
        { id: "pressure", kind: "hostPressure", seq: 10 },
        { id: "connection", kind: "connection", seq: 11 },
        { id: "git", kind: "git", seq: 2 },
      ]),
    ).toBe("git");

    expect(
      selectWinningTopNoticeId([
        { id: "syncing", kind: "syncing", seq: 12 },
        { id: "pressure", kind: "hostPressure", seq: 10 },
        { id: "connection", kind: "connection", seq: 3 },
      ]),
    ).toBe("connection");

    expect(
      selectWinningTopNoticeId([
        { id: "syncing", kind: "syncing", seq: 10 },
        { id: "pressure", kind: "hostPressure", seq: 1 },
      ]),
    ).toBe("pressure");

    expect(selectWinningTopNoticeId([{ id: "syncing", kind: "syncing", seq: 1 }])).toBe("syncing");
    expect(selectWinningTopNoticeId([])).toBeNull();
  });

  it("prefers the most recently registered notice within the same kind", () => {
    expect(
      selectWinningTopNoticeId([
        { id: "git-1", kind: "git", seq: 2 },
        { id: "git-2", kind: "git", seq: 5 },
      ]),
    ).toBe("git-2");
  });
});

it("shows that the phone is offline before a login warning, which stays until it is answered", () => {
  const warning = { kind: "device", id: "login", seq: 2 } as const;
  expect(selectWinningTopNoticeId([{ kind: "connection", id: "offline", seq: 1 }, warning])).toBe(
    "offline",
  );
  expect(selectWinningTopNoticeId([{ kind: "syncing", id: "sync", seq: 3 }, warning])).toBe(
    "login",
  );
  expect(selectWinningTopNoticeId([warning, { kind: "undo", id: "undo", seq: 2 }])).toBe("undo");
});
