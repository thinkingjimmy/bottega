/**
 * [INPUT]: Hand-driven ports: a counter for the asks, a clock and one-shot timers the test moves, and the window's visibility.
 * [OUTPUT]: Proof of when a not-ready tunnel or a visible composer bar asks the relay again, and when each watch stops.
 * [POS]: Unit test of connectRelisting.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";

import {
  COMPOSER_BAR_RECHECK_FAST_BUDGET_MS,
  COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS,
  COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS,
  RECOVERY_REWATCH_RESUME_MS,
  TUNNEL_READINESS_RECHECK_BUDGET_MS,
  TUNNEL_READINESS_RECHECK_INTERVAL_MS,
  createRecoveryRelisting,
  createTunnelReadinessRelisting,
} from "./connectRelisting.logic";

function makePorts() {
  const state = {
    asks: 0,
    now: 0,
    visible: true,
    timers: [] as Array<{ readonly fireAt: number; readonly run: () => void }>,
    visibleListeners: [] as Array<(visible: boolean) => void>,
  };
  const ports = {
    ask: () => {
      state.asks += 1;
    },
    now: () => state.now,
    after: (delayMs: number, run: () => void) => {
      const timer = { fireAt: state.now + delayMs, run };
      state.timers.push(timer);
      return () => void state.timers.splice(state.timers.indexOf(timer), 1);
    },
    windowVisible: () => state.visible,
    onWindowVisibleChange: (listener: (visible: boolean) => void) => {
      state.visibleListeners.push(listener);
      return () => void state.visibleListeners.splice(state.visibleListeners.indexOf(listener), 1);
    },
  };
  /** Moves the clock and fires every timer whose time came, including ones armed in between. */
  const wait = (milliseconds: number) => {
    const target = state.now + milliseconds;
    for (;;) {
      const next = state.timers
        .filter((timer) => timer.fireAt <= target)
        .sort((a, b) => a.fireAt - b.fireAt)[0];
      if (next === undefined) break;
      state.timers.splice(state.timers.indexOf(next), 1);
      state.now = next.fireAt;
      next.run();
    }
    state.now = target;
  };
  const setVisible = (visible: boolean) => {
    state.visible = visible;
    for (const listener of state.visibleListeners) listener(visible);
  };
  return { state, ports, wait, setVisible };
}

it("asks every 3 seconds while a tunnel is not ready, and stops when it comes online", () => {
  const { state, ports, wait } = makePorts();
  const relisting = createTunnelReadinessRelisting(ports);
  expect(state.asks).toBe(0);

  relisting.update(new Set(["computer-b"]));
  expect(state.timers).toHaveLength(1);
  wait(TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(1);
  wait(2 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(3);

  // The chain continues when the listing answers the same, because it re-arms at the fire.
  relisting.update(new Set(["computer-b"]));
  wait(TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(4);

  relisting.update(new Set());
  expect(state.timers).toHaveLength(0);
  wait(10 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(4);
  relisting.stop();
});

it("stops asking 2 minutes after the computer first read as not-ready", () => {
  const { state, ports, wait } = makePorts();
  const relisting = createTunnelReadinessRelisting(ports);
  relisting.update(new Set(["computer-b"]));

  wait(TUNNEL_READINESS_RECHECK_BUDGET_MS - 1);
  const beforeEnd = state.asks;
  expect(beforeEnd).toBeGreaterThan(0);
  wait(TUNNEL_READINESS_RECHECK_INTERVAL_MS * 3);
  // No ask is newer than the budget, even though the listing still reads as not-ready.
  expect(state.asks).toBeLessThanOrEqual(beforeEnd + 1);
  const settled = state.asks;
  relisting.update(new Set(["computer-b"]));
  wait(10 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(settled);
  relisting.stop();
});

it("the budget survives an intermediate refresh that publishes an empty list and checking entries", () => {
  const { state, ports, wait } = makePorts();
  const relisting = createTunnelReadinessRelisting(ports);
  relisting.update(new Set(["computer-b"]));

  wait(TUNNEL_READINESS_RECHECK_BUDGET_MS - 20_000);
  const beforeRefresh = state.asks;
  expect(beforeRefresh).toBeGreaterThan(0);
  // A full refresh publishes an empty list, then checking entries: neither is an answer,
  // so neither may restart the computer's 2 minutes.
  relisting.update(null);
  relisting.update(null);
  // The answer reads the same pending computer as before the refresh.
  relisting.update(new Set(["computer-b"]));
  wait(20_000 + 4 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  const settled = state.asks;
  // The original deadline, not the refresh's: one more interval asks nothing.
  relisting.update(new Set(["computer-b"]));
  wait(4 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(settled);
  relisting.stop();
});

it("tracks each computer's own 2 minutes", () => {
  const { state, ports, wait } = makePorts();
  const relisting = createTunnelReadinessRelisting(ports);
  relisting.update(new Set(["computer-b"]));
  wait(TUNNEL_READINESS_RECHECK_BUDGET_MS - 10_000);
  relisting.update(new Set(["computer-b", "computer-c"]));
  wait(10_000);
  const asksAtFirstBudgetEnd = state.asks;
  // computer-b is out of budget; computer-c still asks.
  wait(4 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBeGreaterThan(asksAtFirstBudgetEnd);
  relisting.stop();
});

it("asks nothing while the window is hidden, and re-arms when it is visible again", () => {
  const { state, ports, wait, setVisible } = makePorts();
  const relisting = createTunnelReadinessRelisting(ports);
  relisting.update(new Set(["computer-b"]));
  wait(TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(1);

  setVisible(false);
  wait(4 * TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(1);

  setVisible(true);
  wait(TUNNEL_READINESS_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(2);
  relisting.stop();
});

it("the composer bar asks every 10 seconds for 2 minutes, then every 60 seconds", () => {
  const { state, ports, wait } = makePorts();
  const show = createRecoveryRelisting(ports);
  const hide = show();
  // The listing that showed the computer off is still fresh: no ask at once.
  expect(state.asks).toBe(0);

  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(1);
  wait(2 * COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(3);

  wait(COMPOSER_BAR_RECHECK_FAST_BUDGET_MS);
  const asksAtFastEnd = state.asks;
  const gaps: number[] = [];
  let previous = state.asks;
  for (let round = 0; round < 3; round += 1) {
    wait(COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS);
    gaps.push(state.asks - previous);
    previous = state.asks;
  }
  // After the fast budget the asks come one to a minute, not six.
  expect(gaps).toEqual([1, 1, 1]);
  expect(state.asks - asksAtFastEnd).toBe(3);

  hide();
  expect(state.timers).toHaveLength(0);

  // A retry lifts the refusal for a moment and the watcher leaves; one that comes back
  // within fifteen seconds continues the old start time, so repeated refusals cannot
  // keep the fast cadence forever.
  wait(10_000);
  const backSoon = show();
  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  // The slow cadence of the original start time: no fast ask ten seconds in.
  expect(state.asks).toBe(previous);
  wait(COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS - COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(previous + 1);
  backSoon();

  // A watcher that comes back after more than fifteen seconds starts a fresh fast budget.
  wait(RECOVERY_REWATCH_RESUME_MS + 1_000);
  const backLate = show();
  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(previous + 2);
  backLate();

  expect(state.timers).toHaveLength(0);
  wait(3 * COMPOSER_BAR_RECHECK_SLOW_INTERVAL_MS);
  expect(state.asks).toBe(previous + 2);
});

it("counts only visible bars: one watch for two, none after the last is hidden", () => {
  const { state, ports, wait } = makePorts();
  const show = createRecoveryRelisting(ports);
  const hideOne = show();
  const hideTwo = show();
  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(1);

  hideTwo();
  hideTwo();
  expect(state.timers).toHaveLength(1);
  hideOne();
  expect(state.timers).toHaveLength(0);

  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(1);
});

it("the composer bar asks nothing while the window is hidden, and re-arms on the return", () => {
  const { state, ports, wait, setVisible } = makePorts();
  const show = createRecoveryRelisting(ports);
  show();
  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(1);

  setVisible(false);
  wait(5 * COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(1);

  setVisible(true);
  wait(COMPOSER_BAR_RECHECK_FAST_INTERVAL_MS);
  expect(state.asks).toBe(2);
});
