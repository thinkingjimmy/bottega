/**
 * [INPUT]: multiColumnHeaderAdaptive.logic width thresholds and resolveMultiColumnHeaderStage.
 * [OUTPUT]: Unit tests covering full (>= 360px), mid (280-359px), narrow (< 280px), maximized, and unmeasured fallback states.
 * [POS]: Unit coverage beside apps/web/src/bottega/panel/multiColumnHeaderAdaptive.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveMultiColumnHeaderStage } from "./multiColumnHeaderAdaptive.logic";

describe("multiColumnHeaderAdaptive.logic", () => {
  it.each([
    [440, "full"],
    [360, "full"],
    [359, "mid"],
    [280, "mid"],
    [279, "narrow"],
    [240, "narrow"],
  ] as const)("maps %ipx width to %s stage", (width, expected) => {
    expect(resolveMultiColumnHeaderStage(width)).toBe(expected);
  });

  it("stays full when maximized or unmeasured", () => {
    expect(resolveMultiColumnHeaderStage(220, true)).toBe("full");
    expect(resolveMultiColumnHeaderStage(null)).toBe("full");
    expect(resolveMultiColumnHeaderStage(0)).toBe("full");
  });
});
