/**
 * [INPUT]: Phases of one connection at chosen times.
 * [OUTPUT]: Coverage for what counts as a drop that a proxy can cause.
 * [POS]: Keeps the hint away from sleep, local routes, lost networks and computers that were off.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { createUnsteadyConnectionTracker, isConnectTunnel } from "./unsteadyConnection.logic";

const MINUTE = 60_000;
const mini = EnvironmentId.make("mini");

function watch(overTunnel = true) {
  const tracker = createUnsteadyConnectionTracker();
  tracker.observe(mini, "connected", overTunnel, 0);
  /** One drop at `at` that ends after `seconds`. */
  const drop = (at: number, seconds = 20, through: "reconnecting" | "offline" = "reconnecting") => {
    tracker.observe(mini, "connected", null, at);
    tracker.observe(mini, through, null, at);
    tracker.observe(mini, "connecting", null, at + 1_000);
    return tracker.observe(mini, "connected", overTunnel, at + seconds * 1_000);
  };
  return { tracker, drop };
}

it("reports the third short drop within 15 minutes, and each one after it", () => {
  const { drop } = watch();
  expect([5, 8, 11, 13].map((minute) => drop(minute * MINUTE))).toEqual([null, null, 3, 4]);
  // Only the drops of the last 15 minutes count.
  expect(drop(27 * MINUTE)).toBeNull();
});

it.each([
  { gap: "on another route", overTunnel: false },
  { gap: "of a computer that was off", seconds: 180 },
  { gap: "without any network", through: "offline" as const },
])("ignores drops $gap", ({ overTunnel, seconds, through }) => {
  const { drop } = watch(overTunnel);
  for (const minute of [5, 9, 13, 17]) expect(drop(minute * MINUTE, seconds, through)).toBeNull();
});

it("ignores the drops around sleep", () => {
  const { tracker, drop } = watch();
  drop(5 * MINUTE);
  drop(6 * MINUTE);
  // The lid closes: the connection breaks before the sleep and is back after the wake.
  tracker.observe(mini, "reconnecting", null, 8 * MINUTE);
  tracker.systemWoke(9 * MINUTE);
  expect(tracker.observe(mini, "connected", true, 9 * MINUTE + 5_000)).toBeNull();
  expect(drop(9 * MINUTE + 30_000)).toBeNull();
  expect(drop(12 * MINUTE)).toBe(3);
});

it("knows a tunnel from the routes that the rules do not cover", () => {
  expect(isConnectTunnel("https://prod-1.bottegarelay.com")).toBe(true);
  for (const other of ["http://mini.lan:3773", "https://desk.example.com", "http://127.0.0.1:9000"])
    expect(isConnectTunnel(other)).toBe(false);
});
