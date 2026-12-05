/**
 * [INPUT]: Workspace connection state fixtures and top-slot priority candidate combinations.
 * [OUTPUT]: Unit test coverage for connection banner gating and P0/P1/P2 top slot arbitration.
 * [POS]: Verifies reconnecting stays silent while offline, fatal errors, and undo obey priority rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceEnvironment, WorkspaceState } from "../../../state/workspaceModel";
import { deriveWorkspaceConnectionBanner, selectTopNoticeSlot } from "./topBanner.logic";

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
    environmentId: "env-1" as never,
    environmentLabel: "Work Laptop",
    displayUrl: "https://example.test",
    isRelayManaged: true,
    isEnabled: true,
    connectionState: "connected",
    connectionError: null,
    connectionErrorTraceId: null,
    ...overrides,
  };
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

describe("selectTopNoticeSlot", () => {
  it("enforces P0 undo > P1 connection > P2 host pressure", () => {
    expect(selectTopNoticeSlot({ hasUndo: true, hasConnection: true, hasHostPressure: true })).toBe(
      "undo",
    );
    expect(
      selectTopNoticeSlot({ hasUndo: false, hasConnection: true, hasHostPressure: true }),
    ).toBe("connection");
    expect(
      selectTopNoticeSlot({ hasUndo: false, hasConnection: false, hasHostPressure: true }),
    ).toBe("hostPressure");
    expect(
      selectTopNoticeSlot({ hasUndo: false, hasConnection: false, hasHostPressure: false }),
    ).toBeNull();
  });
});
