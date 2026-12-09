/**
 * [INPUT]: ExecutionEnvironmentDescriptor fixtures and connection phase combinations.
 * [OUTPUT]: Unit test coverage for laptop steady-shell alwaysOn resolution and sync banner host filtering.
 * [POS]: Guarantees steady shells and the mobile D1 syncing banner share one consistent host eligibility rule.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveSteadyShellAlwaysOn, shouldIncludeInSyncBanner } from "./steadyShellAlwaysOn.ts";

describe("resolveSteadyShellAlwaysOn", () => {
  it("defaults laptops to false when server alwaysOn is absent and honors explicit server values", () => {
    expect(
      resolveSteadyShellAlwaysOn({
        platform: { os: "darwin", arch: "arm64", machine: "laptop" },
      }),
    ).toBe(false);

    expect(
      resolveSteadyShellAlwaysOn({
        alwaysOn: true,
        platform: { os: "darwin", arch: "arm64", machine: "laptop" },
      }),
    ).toBe(true);

    expect(
      resolveSteadyShellAlwaysOn({
        alwaysOn: false,
        platform: { os: "darwin", arch: "arm64", machine: "desktop" },
      }),
    ).toBe(false);

    expect(
      resolveSteadyShellAlwaysOn({
        platform: { os: "darwin", arch: "arm64", machine: "desktop" },
      }),
    ).toBeUndefined();

    expect(resolveSteadyShellAlwaysOn(null)).toBeUndefined();
  });
});

describe("shouldIncludeInSyncBanner", () => {
  it("counts connected hosts regardless of alwaysOn and skips connecting laptops in mixed fleets", () => {
    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "connected",
        alwaysOn: false,
        allNonAlwaysOn: false,
      }),
    ).toBe(true);

    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "connecting",
        alwaysOn: false,
        allNonAlwaysOn: false,
      }),
    ).toBe(false);

    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "connecting",
        alwaysOn: true,
        allNonAlwaysOn: false,
      }),
    ).toBe(true);

    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "connecting",
        alwaysOn: undefined,
        allNonAlwaysOn: false,
      }),
    ).toBe(true);
  });

  it("includes connecting laptops when every enabled host is non-always-on", () => {
    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "connecting",
        alwaysOn: false,
        allNonAlwaysOn: true,
      }),
    ).toBe(true);

    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "reconnecting",
        alwaysOn: false,
        allNonAlwaysOn: true,
      }),
    ).toBe(false);

    expect(
      shouldIncludeInSyncBanner({
        connectionPhase: "offline",
        alwaysOn: true,
        allNonAlwaysOn: false,
      }),
    ).toBe(false);
  });
});
