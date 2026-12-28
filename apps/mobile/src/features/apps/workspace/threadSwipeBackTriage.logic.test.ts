/**
 * [INPUT]: Synthetic swipe-back finger coordinates, screen bounds, RTL flags, navigation stacks, and thread eligibility inputs.
 * [OUTPUT]: Unit test coverage for bottom-right stacked pill hit zones, hysteresis, RTL mirroring, route guards, eligibility, and release actions.
 * [POS]: Verifies pure swipe-back triage rules shared across iOS and Android without rendering native stacks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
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

    // bottomAnchorY = 844 - 34 - 18 = 792; visible pills span y = 682..792.
    // Straight horizontal swipes across the middle, above/below pills, or even through pill rows
    // must never trigger triage when there is no deliberate vertical travel into the targets.
    for (const y of [420, 660, 705, 768, 805]) {
      const result = evaluateSwipeBackTriage({
        ...PHONE,
        x: 310,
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

    // Even a curved swipe from mid-screen stays neutral if it finishes outside the visible pill bounds.
    for (const y of [660, 805]) {
      expect(
        evaluateSwipeBackTriage({
          ...PHONE,
          x: 310,
          y,
          startY: 420,
          dx: 260,
          hasSnooze: true,
          hasPrimary: true,
          previousArmed: null,
        }).armed,
      ).toBeNull();
    }
  });

  it("arms Snooze in the upper bottom-right pill and Settle in the lower bottom-right corner pill", () => {
    // lower pill (primary): 742..792, gap: 732..742 (splitY = 737), upper pill (snooze): 682..732
    const snoozeHit = evaluateSwipeBackTriage({
      ...PHONE,
      x: 310,
      y: 705,
      startY: 460,
      dx: 260,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(snoozeHit.armed).toBe("snooze");

    const primaryHit = evaluateSwipeBackTriage({
      ...PHONE,
      x: 310,
      y: 768,
      startY: 460,
      dx: 260,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(primaryHit.armed).toBe("primary");
  });

  it("applies vertical hysteresis across the split boundary and disarm hysteresis when retreating", () => {
    // splitY = 737, hysteresis = ±6 -> stays "snooze" at y = 741, switches to "primary" at y = 744
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 300,
        y: 741,
        startY: 460,
        dx: 220,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "snooze",
      }).armed,
    ).toBe("snooze");

    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 300,
        y: 744,
        startY: 460,
        dx: 220,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "snooze",
      }).armed,
    ).toBe("primary");

    // Retreating slightly left into the hysteresis band (0.40..0.48 of width = 156..187) keeps lock.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 170,
        y: 760,
        startY: 460,
        dx: 140,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "primary",
      }).armed,
    ).toBe("primary");

    // Retreating past disarmMinX (156) or past disarmBottomY (816) cleanly disarms.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 145,
        y: 760,
        startY: 460,
        dx: 120,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "primary",
      }).armed,
    ).toBeNull();

    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 300,
        y: 822,
        startY: 460,
        dx: 220,
        hasSnooze: true,
        hasPrimary: true,
        previousArmed: "primary",
      }).armed,
    ).toBeNull();
  });

  it("degrades cleanly to a single pill when snooze is unavailable", () => {
    // Single pill sits at 742..792.
    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 310,
        y: 720,
        startY: 460,
        dx: 240,
        hasSnooze: false,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBeNull();

    expect(
      evaluateSwipeBackTriage({
        ...PHONE,
        x: 310,
        y: 760,
        startY: 460,
        dx: 240,
        hasSnooze: false,
        hasPrimary: true,
        previousArmed: null,
      }).armed,
    ).toBe("primary");
  });

  it("mirrors the drop zone to the bottom-left in RTL layouts", () => {
    const rtlHit = evaluateSwipeBackTriage({
      ...PHONE,
      x: 70,
      y: 765,
      startY: 460,
      dx: 240,
      isRTL: true,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(rtlHit.armed).toBe("primary");

    const rtlRightSideMiss = evaluateSwipeBackTriage({
      ...PHONE,
      x: 320,
      y: 765,
      startY: 460,
      dx: 240,
      isRTL: true,
      hasSnooze: true,
      hasPrimary: true,
      previousArmed: null,
    });
    expect(rtlRightSideMiss.armed).toBeNull();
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
  it("opens the snooze sheet on snooze release and avoids double-popping on primary release", () => {
    expect(resolveSwipeBackReleaseOutcome({ armed: "snooze", popped: false })).toEqual({
      kind: "open-snooze-sheet",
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
