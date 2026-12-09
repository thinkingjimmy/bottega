/**
 * [INPUT]: Workspace connection state fixtures, server config fixtures, syncing environment sets, and active top-slot notice registrations.
 * [OUTPUT]: Unit test coverage for connection/syncing banner gating, anti-flicker visibility transitions, and window-wide top-slot arbitration.
 * [POS]: Verifies D1 syncing banner host filtering, Copy Option 1, per-cycle dismissal, and priority ordering behind undo/copy/git/connection/hostPressure.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ServerConfig } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type {
  ServerConfigByEnvironmentId,
  WorkspaceEnvironment,
  WorkspaceState,
} from "../../../state/workspaceModel";
import {
  IDLE_SYNC_BANNER_VISIBILITY,
  SYNC_BANNER_MIN_VISIBLE_MS,
  SYNC_BANNER_SHOW_DELAY_MS,
  activeSyncBannerFromVisibility,
  deriveWorkspaceConnectionBanner,
  deriveWorkspaceSyncBanner,
  dismissSyncBannerVisibility,
  needsSyncBannerVisibilityStep,
  selectWinningTopNoticeId,
  stepSyncBannerVisibility,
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
      title: "You are offline",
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
    });
    expect(waiting.phase).toBe("waiting");
    expect(waiting.deadlineMs).toBe(1_000 + SYNC_BANNER_SHOW_DELAY_MS);
    expect(activeSyncBannerFromVisibility(waiting)).toBeNull();

    const finishedEarly = stepSyncBannerVisibility(waiting, null, {
      nowMs: 1_100,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(finishedEarly).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
    expect(activeSyncBannerFromVisibility(finishedEarly)).toBeNull();
  });

  it("shows after the delay, updates copy in place, and lingers for SYNC_BANNER_MIN_VISIBLE_MS", () => {
    let state = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, twoHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
    });
    state = stepSyncBannerVisibility(state, twoHostBanner, {
      nowMs: 1_000 + SYNC_BANNER_SHOW_DELAY_MS,
      deadlinePassed: true,
      suppressed: false,
    });
    expect(state.phase).toBe("visible");
    expect(activeSyncBannerFromVisibility(state)).toEqual(twoHostBanner);

    const shownAt = state.shownAtMs!;
    state = stepSyncBannerVisibility(state, oneHostBanner, {
      nowMs: shownAt + 100,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(state.phase).toBe("visible");
    expect(state.shownAtMs).toBe(shownAt);
    expect(activeSyncBannerFromVisibility(state)).toEqual(oneHostBanner);

    state = stepSyncBannerVisibility(state, null, {
      nowMs: shownAt + 150,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(state.phase).toBe("lingering");
    expect(state.deadlineMs).toBe(shownAt + SYNC_BANNER_MIN_VISIBLE_MS);
    expect(activeSyncBannerFromVisibility(state)).toEqual(oneHostBanner);

    state = stepSyncBannerVisibility(state, null, {
      nowMs: shownAt + SYNC_BANNER_MIN_VISIBLE_MS,
      deadlinePassed: true,
      suppressed: false,
    });
    expect(state).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
    expect(activeSyncBannerFromVisibility(state)).toBeNull();
  });

  it("remembers manual swipe dismissal for the current sync cycle and resets once sync finishes", () => {
    let state = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, twoHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
      showDelayMs: 0,
    });
    expect(state.phase).toBe("visible");

    state = dismissSyncBannerVisibility(true);
    expect(state.phase).toBe("dismissed");
    expect(activeSyncBannerFromVisibility(state)).toBeNull();

    // Host count changing within the same sync cycle does not reopen the banner.
    expect(
      needsSyncBannerVisibilityStep(state, oneHostBanner, {
        deadlinePassed: false,
        suppressed: false,
      }),
    ).toBe(false);

    // Once syncing finishes, dismissal clears so the next foreground sync shows normally.
    state = stepSyncBannerVisibility(state, null, {
      nowMs: 2_000,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(state).toEqual(IDLE_SYNC_BANNER_VISIBILITY);

    const nextCycle = stepSyncBannerVisibility(state, oneHostBanner, {
      nowMs: 3_000,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(nextCycle.phase).toBe("waiting");
  });

  it("clears lingering immediately on manual dismissal or offline suppression", () => {
    const visible = stepSyncBannerVisibility(IDLE_SYNC_BANNER_VISIBILITY, oneHostBanner, {
      nowMs: 1_000,
      deadlinePassed: false,
      suppressed: false,
      showDelayMs: 0,
    });
    const lingering = stepSyncBannerVisibility(visible, null, {
      nowMs: 1_100,
      deadlinePassed: false,
      suppressed: false,
    });
    expect(lingering.phase).toBe("lingering");

    expect(dismissSyncBannerVisibility(false)).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
    expect(
      stepSyncBannerVisibility(lingering, null, {
        nowMs: 1_200,
        deadlinePassed: false,
        suppressed: true,
      }),
    ).toEqual(IDLE_SYNC_BANNER_VISIBILITY);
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
