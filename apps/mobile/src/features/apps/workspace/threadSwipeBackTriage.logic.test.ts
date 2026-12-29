/**
 * [INPUT]: Synthetic swipe-back finger coordinates, screen bounds, RTL flags, navigation stacks, and thread eligibility inputs.
 * [OUTPUT]: Unit test coverage for bottom-trailing quarter-arc orb placement, radial hysteresis, RTL mirroring, route guards, and release handoff.
 * [POS]: Verifies pure swipe-back triage rules shared across iOS and Android without rendering native stacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  computeSwipeBackOrbLayout,
  evaluateSwipeBackTriage,
  isFocusedThreadRoute,
  isSwipeBackToHomeRoute,
  resolveSwipeBackReleaseOutcome,
  resolveSwipeBackTriageActions,
} from "./threadSwipeBackTriage.logic";

const PHONE = {
  width: 390,
  height: 844,
  safeBottom: 34,
};

describe("computeSwipeBackOrbLayout", () => {
  it("places two orbs along a tight quarter-circle arc near the bottom-trailing corner", () => {
    const layout = computeSwipeBackOrbLayout({
      ...PHONE,
      hasSnooze: true,
      hasPrimary: true,
    });
    expect(layout.snooze).not.toBeNull();
    expect(layout.primary).not.toBeNull();
    // Snooze sits upper-right (70°), primary sits lower-bottom-right (20°).
    expect(layout.snooze!.x).toBeCloseTo(343, 0);
    expect(layout.snooze!.y).toBeCloseTo(687, 0);
    expect(layout.primary!.x).toBeCloseTo(275, 0);
    expect(layout.primary!.y).toBeCloseTo(755, 0);
    // Centers stay ~96pt apart (> 56pt orb size + 40pt open air).
    const dist = Math.hypot(
      layout.snooze!.x - layout.primary!.x,
      layout.snooze!.y - layout.primary!.y,
    );
    expect(dist).toBeGreaterThan(94);
    expect(dist).toBeLessThan(98);
  });

  it("tucks a single orb at 45° when snooze is unavailable and mirrors in RTL", () => {
    const single = computeSwipeBackOrbLayout({
      ...PHONE,
      hasSnooze: false,
      hasPrimary: true,
    });
    expect(single.snooze).toBeNull();
    expect(single.primary!.x).toBeCloseTo(328, 0);
    expect(single.primary!.y).toBeCloseTo(740, 0);

    const rtl = computeSwipeBackOrbLayout({
      ...PHONE,
      isRTL: true,
      hasSnooze: true,
      hasPrimary: true,
    });
    expect(rtl.snooze!.x).toBeCloseTo(47, 0);
    expect(rtl.primary!.x).toBeCloseTo(115, 0);
  });
});

describe("evaluateSwipeBackTriage", () => {
  it("ramps reveal smoothly and stays neutral during straight horizontal swipes at any height", () => {
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 40,
        y: 420,
        startY: 420,
        dx: 20,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      }),
    ).toEqual({ reveal: 0, armed: null });

    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 64,
        y: 420,
        startY: 420,
        dx: 44,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      }).reveal,
    ).toBeCloseTo(0.5, 2);

    // Straight horizontal swipes across middle or even straight through orb rows stay neutral.
    for (const [x, y] of [
      [310, 420],
      [343, 687],
      [275, 755],
      [310, 805],
    ] as const) {
      const result = evaluateSwipeBackTriage({
        ...PHONE,
        x,
        y,
        startY: y,
        dx: 260,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      });
      expect(result.reveal).toBe(1);
      expect(result.armed).toBeNull();
    }

    // Even a curved swipe stays neutral when landing in the open gap between the two orbs.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 309,
        y: 721,
        startY: 440,
        dx: 260,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBeNull();
  });

  it("arms upper-right Snooze and lower-bottom-right primary orbs on a curved thumb swipe", () => {
    const snoozeHit = evaluateSwipeBackTriage({
      ...PHONE,
      x: 340,
      y: 690,
      startY: 440,
      dx: 260,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(snoozeHit.armed).toBe("snooze");

    const primaryHit = evaluateSwipeBackTriage({
      ...PHONE,
      x: 278,
      y: 752,
      startY: 440,
      dx: 260,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(primaryHit.armed).toBe("primary");
  });

  it("holds sticky lock against liftoff drift and requires entering the other orb to switch", () => {
    // Armed on Snooze (343, 687): drifting 45pt toward primary (310, 720) still stays locked on Snooze.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 310,
        y: 720,
        startY: 440,
        dx: 240,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "snooze",
      }).armed,
    ).toBe("snooze");

    // Gliding within switchRadius (42pt) of primary (275, 755) cleanly switches to primary.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 285,
        y: 745,
        startY: 440,
        dx: 220,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "snooze",
      }).armed,
    ).toBe("primary");

    // Pulling well outside keepRadius (70pt) cleanly disarms back to neutral.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 200,
        y: 660,
        startY: 440,
        dx: 160,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "primary",
      }).armed,
    ).toBeNull();
  });

  it("degrades to a single bottom-right orb when snooze is unavailable and mirrors in RTL", () => {
    // Single orb sits at (328, 740).
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 325,
        y: 742,
        startY: 440,
        dx: 240,
        hasSnooze: false,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBe("primary");

    // RTL primary orb sits at (115, 755).
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 112,
        y: 752,
        startY: 440,
        dx: 240,
        isRTL: true,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBe("primary");

    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 320,
        y: 752,
        startY: 440,
        dx: 240,
        isRTL: true,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBeNull();
  });
});

describe("swipe-back route guards", () => {
  it("enables triage only when the focused Thread returns directly to Home", () => {
    expect(
      isSwipeBackToHomeRoute({
        index: 1,
        routes: [
          { name: "Home" },
          { name: "Thread", params: { environmentId: "e1", threadId: "t1" } },
        ],
      }),
    ).toBe(true);

    expect(
      isSwipeBackToHomeRoute({
        index: 2,
        routes: [{ name: "Home" }, { name: "PullRequest" }, { name: "Thread" }],
      }),
    ).toBe(false);

    expect(
      isSwipeBackToHomeRoute({
        index: 2,
        routes: [{ name: "Home" }, { name: "Thread" }, { name: "Thread" }],
      }),
    ).toBe(false);

    expect(
      isSwipeBackToHomeRoute({
        index: 0,
        routes: [{ name: "Thread" }],
      }),
    ).toBe(false);
  });

  it("verifies focused thread identity before post-mutation navigation", () => {
    const state = {
      index: 1,
      routes: [
        { name: "Home" },
        { name: "Thread", params: { environmentId: "env-1", threadId: "t-2" } },
      ],
    };
    expect(isFocusedThreadRoute(state, { environmentId: "env-1", threadId: "t-2" })).toBe(true);
    expect(isFocusedThreadRoute(state, { environmentId: "env-1", threadId: "t-1" })).toBe(false);
    expect(isFocusedThreadRoute(state, { environmentId: "env-2", threadId: "t-2" })).toBe(false);
  });
});

describe("resolveSwipeBackReleaseOutcome", () => {
  it("opens on the thread when pop was cancelled and hands off to Home if the pop already committed", () => {
    expect(resolveSwipeBackReleaseOutcome({ armed: "snooze", popped: false })).toEqual({
      kind: "open-snooze-sheet",
    });
    expect(resolveSwipeBackReleaseOutcome({ armed: "snooze", popped: true })).toEqual({
      kind: "handoff-snooze-to-home",
    });
    expect(resolveSwipeBackReleaseOutcome({ armed: "primary", popped: true })).toEqual({
      kind: "run-primary",
      shouldGoBack: false,
    });
    expect(resolveSwipeBackReleaseOutcome({ armed: "primary", popped: false })).toEqual({
      kind: "run-primary",
      shouldGoBack: true,
    });
    expect(resolveSwipeBackReleaseOutcome({ armed: null, popped: true })).toEqual({
      kind: "none",
    });
  });
});

describe("resolveSwipeBackTriageActions", () => {
  it("returns no actions when disabled or missing title menu actions", () => {
    expect(
      resolveSwipeBackTriageActions({
        enabled: false,
        menu: { snooze: true, primary: "settleThread" },
      }),
    ).toEqual({ snooze: false, primary: null });
    expect(resolveSwipeBackTriageActions({ enabled: true, menu: null })).toEqual({
      snooze: false,
      primary: null,
    });
  });

  it("maps standard thread and grouped thread states cleanly", () => {
    expect(
      resolveSwipeBackTriageActions({
        enabled: true,
        menu: { snooze: true, primary: "settleThread" },
      }),
    ).toEqual({ snooze: true, primary: "settleThread" });

    expect(
      resolveSwipeBackTriageActions({
        enabled: true,
        menu: { snooze: false, primary: "unsnoozeThread" },
      }),
    ).toEqual({ snooze: false, primary: "unsnoozeThread" });

    expect(
      resolveSwipeBackTriageActions({
        enabled: true,
        menu: null,
        group: {
          canSnoozeGroup: true,
          canWakeGroup: false,
          canSettleCurrent: true,
          canReopenCurrent: false,
        },
      }),
    ).toEqual({ snooze: true, primary: "settleThread" });
  });
});
