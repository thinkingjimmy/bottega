/**
 * [INPUT]: Synthetic mobile thread and pending row statuses, host availability issues, approval flags, and stale-sync states.
 * [OUTPUT]: Unit test coverage for the offline/approval > syncing > normal mobile row state priority and pending-row indicator policy.
 * [POS]: Verifies one-step row transitions with zero 0ms "Connecting" flicker, explicit offline/approval states, and suppressed stale timers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { connectionFloatingStatus } from "../../threads/floating-working-status";

import {
  resolvePendingRowEnvironmentIndicator,
  resolveThreadRowSyncPresentation,
} from "./threadRowSyncState.logic";

it("does not duplicate a device-wide outage as a reconnect action inside a thread", () => {
  expect(
    connectionFloatingStatus({
      connectionState: "offline",
      connectionError: null,
      environmentLabel: "Mini",
      onReconnect: () => {},
    }),
  ).toBeNull();
});

describe("resolveThreadRowSyncPresentation", () => {
  it("replaces reconnecting with a single confirmed progress label on a stale row", () => {
    const result = resolveThreadRowSyncPresentation({
      baseStatus: "reconnecting",
      variant: "slim",
      environmentAvailability: "syncing",
      staleEnvironment: true,
      pendingSync: false,
    });
    expect(result).toMatchObject({ status: "ready", environmentIndicator: "syncing" });
  });

  it("suppresses 0ms connecting and reconnecting row labels and indicators before the 180ms stale delay", () => {
    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "connecting",
        environmentAvailability: "connecting",
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });

    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "ready",
        environmentAvailability: "reconnecting",
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });

    expect(
      resolveThreadRowSyncPresentation({
        variant: "slim",
        baseStatus: "ready",
        environmentAvailability: "connecting",
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });
  });

  it("uses one identical syncing appearance across Stage 1 (connecting) and Stage 2 (held working/waiting/done) after 180ms", () => {
    const stage1Connecting = resolveThreadRowSyncPresentation({
      variant: "card",
      baseStatus: "connecting",
      environmentAvailability: "connecting",
      staleEnvironment: true,
      pendingSync: false,
    });
    const stage2Working = resolveThreadRowSyncPresentation({
      variant: "card",
      baseStatus: "working",
      environmentAvailability: undefined,
      staleEnvironment: true,
      pendingSync: false,
    });
    const stage2Waiting = resolveThreadRowSyncPresentation({
      variant: "card",
      baseStatus: "waiting",
      environmentAvailability: undefined,
      staleEnvironment: true,
      pendingSync: false,
    });
    const stage2Ready = resolveThreadRowSyncPresentation({
      variant: "card",
      baseStatus: "ready",
      environmentAvailability: undefined,
      staleEnvironment: true,
      pendingSync: false,
    });

    const expected = {
      status: "ready",
      suppressUnseenCompletion: true,
      syncDimmed: true,
      environmentIndicator: null,
    };
    expect(stage1Connecting).toEqual(expected);
    expect(stage2Working).toEqual(expected);
    expect(stage2Waiting).toEqual(expected);
    expect(stage2Ready).toEqual(expected);
  });

  it("keeps actionable, error, and pending-sync rows clear while syncing", () => {
    for (const status of ["approval", "input", "request", "failed", "limited"] as const) {
      expect(
        resolveThreadRowSyncPresentation({
          variant: "card",
          baseStatus: status,
          staleEnvironment: true,
          pendingSync: false,
        }),
      ).toEqual({
        status,
        suppressUnseenCompletion: true,
        syncDimmed: false,
        environmentIndicator: null,
      });
    }

    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "ready",
        staleEnvironment: true,
        pendingSync: true,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: true,
      syncDimmed: false,
      environmentIndicator: null,
    });
  });

  it("surfaces offline hosts immediately and suppresses cached working and waiting timers", () => {
    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "offline",
        environmentAvailability: "offline",
        staleEnvironment: true,
        pendingSync: false,
      }),
    ).toEqual({
      status: "offline",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });

    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "waiting",
        environmentAvailability: "offline",
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "offline",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });

    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "ready",
        environmentAvailability: "offline",
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: "offline",
    });

    expect(
      resolveThreadRowSyncPresentation({
        variant: "slim",
        baseStatus: "ready",
        environmentAvailability: "offline",
        staleEnvironment: true,
        pendingSync: false,
      }),
    ).toEqual({
      status: "ready",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: "offline",
    });

    // A remote-control-off host suppresses stale working/waiting timers exactly like offline;
    // only the indicator tells the two apart.
    for (const baseStatus of ["working", "waiting", "connecting", "reconnecting"] as const) {
      const result = resolveThreadRowSyncPresentation({
        variant: "slim",
        baseStatus,
        environmentAvailability: "remoteControlOff",
        staleEnvironment: true,
        pendingSync: false,
      });
      expect(result.status).toBe("offline");
      expect(result.environmentIndicator).toBe("remoteControlOff");
    }
  });

  it("surfaces awaiting-approval hosts explicitly and suppresses cached timers, Done badges, and Connecting/Reconnecting labels", () => {
    for (const baseStatus of [
      "connecting",
      "reconnecting",
      "working",
      "waiting",
      "ready",
    ] as const) {
      expect(
        resolveThreadRowSyncPresentation({
          variant: "card",
          baseStatus,
          environmentAvailability: "connecting",
          awaitingApproval: true,
          staleEnvironment: false,
          pendingSync: false,
        }),
      ).toEqual({
        status: "ready",
        suppressUnseenCompletion: true,
        syncDimmed: false,
        environmentIndicator: "awaitingApproval",
      });
    }
  });

  it("restores live status and timers unchanged once the environment is no longer stale", () => {
    expect(
      resolveThreadRowSyncPresentation({
        variant: "card",
        baseStatus: "working",
        environmentAvailability: undefined,
        staleEnvironment: false,
        pendingSync: false,
      }),
    ).toEqual({
      status: "working",
      suppressUnseenCompletion: false,
      syncDimmed: false,
      environmentIndicator: null,
    });
  });
});

describe("resolvePendingRowEnvironmentIndicator", () => {
  it("suppresses transient connecting/reconnecting indicators on draft and unsent rows while keeping offline and approval", () => {
    expect(
      resolvePendingRowEnvironmentIndicator({ environmentAvailability: "connecting" }),
    ).toBeNull();
    expect(
      resolvePendingRowEnvironmentIndicator({ environmentAvailability: "reconnecting" }),
    ).toBeNull();
    expect(resolvePendingRowEnvironmentIndicator({ environmentAvailability: "offline" })).toBe(
      "offline",
    );
    expect(
      resolvePendingRowEnvironmentIndicator({ environmentAvailability: "remoteControlOff" }),
    ).toBe("remoteControlOff");
    expect(
      resolvePendingRowEnvironmentIndicator({
        environmentAvailability: "connecting",
        awaitingApproval: true,
      }),
    ).toBe("awaitingApproval");
  });
});
