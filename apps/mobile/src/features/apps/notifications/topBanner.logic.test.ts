/**
 * [INPUT]: Workspace connection state fixtures and active top-slot notice registrations.
 * [OUTPUT]: Unit test coverage for connection banner gating and window-wide top-slot arbitration.
 * [POS]: Verifies reconnecting stays silent while undo, copy, Git, connection, and host pressure share one slot.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceEnvironment, WorkspaceState } from "../../../state/workspaceModel";
import { deriveWorkspaceConnectionBanner, selectWinningTopNoticeId } from "./topBanner.logic";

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

describe("selectWinningTopNoticeId", () => {
  it("enforces undo > copy > git > connection > hostPressure across split surfaces", () => {
    expect(
      selectWinningTopNoticeId([
        { id: "pressure", kind: "hostPressure", seq: 1 },
        { id: "connection", kind: "connection", seq: 2 },
        { id: "git", kind: "git", seq: 3 },
        { id: "copy", kind: "copy", seq: 4 },
        { id: "undo", kind: "undo", seq: 5 },
      ]),
    ).toBe("undo");

    expect(
      selectWinningTopNoticeId([
        { id: "pressure", kind: "hostPressure", seq: 1 },
        { id: "git", kind: "git", seq: 2 },
        { id: "copy", kind: "copy", seq: 3 },
      ]),
    ).toBe("copy");

    expect(
      selectWinningTopNoticeId([
        { id: "pressure", kind: "hostPressure", seq: 10 },
        { id: "connection", kind: "connection", seq: 11 },
        { id: "git", kind: "git", seq: 2 },
      ]),
    ).toBe("git");

    expect(
      selectWinningTopNoticeId([
        { id: "pressure", kind: "hostPressure", seq: 10 },
        { id: "connection", kind: "connection", seq: 3 },
      ]),
    ).toBe("connection");

    expect(selectWinningTopNoticeId([{ id: "pressure", kind: "hostPressure", seq: 1 }])).toBe(
      "pressure",
    );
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
