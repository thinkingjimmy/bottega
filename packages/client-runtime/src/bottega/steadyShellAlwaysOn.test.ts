/**
 * [INPUT]: ExecutionEnvironmentDescriptor fixtures across laptop/desktop machine kinds and server alwaysOn flags.
 * [OUTPUT]: Unit test coverage for client-only laptop alwaysOn defaults.
 * [POS]: Verifies laptops default to non-always-on in steady shells until server uptime history overrides it.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveSteadyShellAlwaysOn } from "./steadyShellAlwaysOn.ts";

describe("resolveSteadyShellAlwaysOn", () => {
  it("defaults laptops to non-always-on while preserving server overrides and desktop defaults", () => {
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
        platform: { os: "darwin", arch: "arm64", machine: "desktop" },
      }),
    ).toBeUndefined();

    expect(
      resolveSteadyShellAlwaysOn({
        alwaysOn: false,
        platform: { os: "darwin", arch: "arm64", machine: "desktop" },
      }),
    ).toBe(false);

    expect(resolveSteadyShellAlwaysOn(undefined)).toBeUndefined();
  });
});
