/**
 * [INPUT]: Hand-driven ports: a counter for the asks, a timer the test ticks, and a foreground event the test fires.
 * [OUTPUT]: Proof of when a paused explanation asks the relay again and when it stops.
 * [POS]: Unit test of remoteControlPausedRecheck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";

import {
  PAUSED_RECHECK_INTERVAL_MS,
  createPausedRecheckWatch,
} from "./remoteControlPausedRecheck.logic";

function makePorts() {
  const state = {
    asks: 0,
    timers: [] as Array<{ readonly intervalMs: number; readonly tick: () => void }>,
    foreground: [] as Array<() => void>,
  };
  const show = createPausedRecheckWatch({
    ask: () => {
      state.asks += 1;
    },
    every: (intervalMs, tick) => {
      const timer = { intervalMs, tick };
      state.timers.push(timer);
      return () => void state.timers.splice(state.timers.indexOf(timer), 1);
    },
    onForeground: (listener) => {
      state.foreground.push(listener);
      return () => void state.foreground.splice(state.foreground.indexOf(listener), 1);
    },
  });
  return { state, show };
}

it("asks when the explanation appears, every minute, and on each return to the foreground", () => {
  const { state, show } = makePorts();
  expect(state.asks).toBe(0);

  const hide = show();
  expect(state.asks).toBe(1);
  expect(state.timers.map((timer) => timer.intervalMs)).toEqual([PAUSED_RECHECK_INTERVAL_MS]);

  state.timers[0]!.tick();
  state.timers[0]!.tick();
  expect(state.asks).toBe(3);
  state.foreground[0]!();
  expect(state.asks).toBe(4);

  hide();
  expect(state.timers).toEqual([]);
  expect(state.foreground).toEqual([]);
});

it("keeps one watch for two explanations and stops with the last one", () => {
  const { state, show } = makePorts();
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

  // The next explanation starts a new watch and asks at once.
  show();
  expect(state.asks).toBe(2);
  expect(state.timers).toHaveLength(1);
});
