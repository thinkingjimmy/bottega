/**
 * [INPUT]: Hand-driven ports: a counter for the asks, a clock and a timer the test moves, and the app's foreground state.
 * [OUTPUT]: Proof of when a visible explanation of a pause asks the relay again and when the watch stops.
 * [POS]: Unit test of remoteControlPausedRecheck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";

import {
  PAUSED_RECHECK_INTERVAL_MS,
  PAUSED_RECHECK_MIN_GAP_MS,
  createPausedRecheckWatch,
} from "./remoteControlPausedRecheck.logic";

function makeWatch() {
  const state = {
    asks: 0,
    now: 0,
    inForeground: true,
    timers: [] as Array<{ readonly intervalMs: number; readonly tick: () => void }>,
    foregroundListeners: [] as Array<(inForeground: boolean) => void>,
  };
  const show = createPausedRecheckWatch({
    ask: () => {
      state.asks += 1;
    },
    now: () => state.now,
    every: (intervalMs, tick) => {
      const timer = { intervalMs, tick };
      state.timers.push(timer);
      return () => void state.timers.splice(state.timers.indexOf(timer), 1);
    },
    appInForeground: () => state.inForeground,
    onAppForegroundChange: (listener) => {
      state.foregroundListeners.push(listener);
      return () =>
        void state.foregroundListeners.splice(state.foregroundListeners.indexOf(listener), 1);
    },
  });
  const setForeground = (inForeground: boolean) => {
    state.inForeground = inForeground;
    for (const listener of state.foregroundListeners) listener(inForeground);
  };
  /** Moves the clock and fires the timer once for each whole interval. */
  const wait = (milliseconds: number) => {
    const ticks = Math.floor(milliseconds / PAUSED_RECHECK_INTERVAL_MS);
    state.now += milliseconds;
    for (let tick = 0; tick < ticks; tick += 1) state.timers[0]?.tick();
  };
  return { state, show, setForeground, wait };
}

it("asks at once when an explanation becomes visible, then every minute", () => {
  const { state, show, wait } = makeWatch();
  expect(state.asks).toBe(0);

  const hide = show();
  expect(state.asks).toBe(1);
  expect(state.timers.map((timer) => timer.intervalMs)).toEqual([PAUSED_RECHECK_INTERVAL_MS]);
  wait(2 * PAUSED_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(3);

  hide();
  expect(state.timers).toEqual([]);
  expect(state.foregroundListeners).toEqual([]);
});

it("counts only visible explanations: one watch for two, none after the last is hidden", () => {
  const { state, show, wait } = makeWatch();
  const hideLine = show();
  const hideSheet = show();
  expect(state.asks).toBe(1);
  expect(state.timers).toHaveLength(1);

  hideSheet();
  // Hiding one twice does not end the watch of the other.
  hideSheet();
  expect(state.timers).toHaveLength(1);
  hideLine();
  expect(state.timers).toEqual([]);

  // The screen comes back into view much later: a new watch, and it asks at once.
  wait(PAUSED_RECHECK_MIN_GAP_MS);
  show();
  expect(state.asks).toBe(2);
  expect(state.timers).toHaveLength(1);
});

it("runs no timer in the background, and asks at once on the return to the foreground", () => {
  const { state, show, setForeground, wait } = makeWatch();
  show();
  expect(state.asks).toBe(1);

  setForeground(false);
  expect(state.timers).toEqual([]);
  wait(10 * PAUSED_RECHECK_INTERVAL_MS);
  expect(state.asks).toBe(1);

  setForeground(true);
  expect(state.asks).toBe(2);
  expect(state.timers).toHaveLength(1);
});

it("does not start in the background, and starts when the app comes to the foreground", () => {
  const { state, show, setForeground } = makeWatch();
  state.inForeground = false;
  show();
  expect(state.asks).toBe(0);
  expect(state.timers).toEqual([]);

  setForeground(true);
  expect(state.asks).toBe(1);
  expect(state.timers).toHaveLength(1);
});

it("lets an ask of the last seconds answer an explanation that appears again", () => {
  const { state, show, wait } = makeWatch();
  show()();
  expect(state.asks).toBe(1);

  // The explanation flickers: its ask a moment ago is still the answer.
  wait(PAUSED_RECHECK_MIN_GAP_MS - 1);
  const hide = show();
  expect(state.asks).toBe(1);
  // The watch still runs, so the next ask comes with the timer.
  expect(state.timers).toHaveLength(1);
  hide();

  wait(1);
  show();
  expect(state.asks).toBe(2);
});
