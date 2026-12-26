/**
 * [INPUT]: Shared sidebar presets plus thread-row-layout helpers.
 * [OUTPUT]: Unit tests for preset detection/application, uniform card height independence, and saved layouts.
 * [POS]: Unit tests for apps/web/src/bottega/settings/sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  moveSidebarRowToken,
  setSidebarRowTokenForm,
} from "~/components/sidebar/sidebarRowLayout";
import {
  applySidebarRowPreset,
  readSidebarRows,
  saveSidebarRows,
  detectSidebarRowPreset,
  hasCustomRowLines,
  isUniformCardHeight,
  setUniformCardHeight,
  SIDEBAR_ROW_PRESET_IDS,
} from "./sidebarRowPresets";

describe("sidebarRowPresets", () => {
  it.each([
    { mobile: false, folders: false },
    { mobile: false, folders: true },
    { mobile: true, folders: false },
    { mobile: true, folders: true },
  ])(
    "round trips every template with mobile=$mobile and folders=$folders",
    ({ mobile, folders }) => {
      const input = { mobile, folders };
      const initial = readSidebarRows(input);
      expect(detectSidebarRowPreset(initial, input)).toBe(mobile ? "compact" : "minimal");
      expect(isUniformCardHeight(initial)).toBe(mobile);
      for (const id of SIDEBAR_ROW_PRESET_IDS) {
        const next = applySidebarRowPreset(initial, id, input);
        const saved = saveSidebarRows(input, next);
        const result = readSidebarRows({ ...saved, ...input });
        expect(detectSidebarRowPreset(result, input)).toBe(id);
        if (folders) {
          expect(result.top.map((t) => t.id)).toEqual(["title", "time"]);
          expect(result.bottom[0]?.id).not.toBe("spacer");
        }
        if (id === "minimal") expect([...result.middle, ...result.bottom]).toEqual([]);
        if (id === "compact" && !folders) {
          expect(result.middle.length).toBeGreaterThan(0);
          expect(result.bottom).toEqual([]);
        }
        if (mobile) expect(result.hidden.some((t) => t.id === "terminals")).toBe(true);
        expect(isUniformCardHeight(result)).toBe(mobile);
        const other = { mobile, folders: !folders };
        expect(readSidebarRows({ ...other, ...saved })).toEqual(readSidebarRows(other));
      }
    },
  );
  it("preserves an explicit third line even when it contains all Compact details", () => {
    const compact = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "compact");
    const custom = { ...compact, middle: [], bottom: compact.middle };
    const saved = saveSidebarRows({}, custom);
    expect(readSidebarRows(saved).bottom).toEqual(custom.bottom);
    expect(readSidebarRows(saved).middle).toEqual([]);
  });

  it("discards the last custom profile when the template is reset to the default", () => {
    const input = { folders: true };
    const initial = readSidebarRows(input);
    const custom = moveSidebarRowToken(initial, "environment", "bottom", 0);
    const saved = saveSidebarRows(input, custom);
    expect(saveSidebarRows({ ...input, ...saved }, initial, true)).toEqual({
      stored: {},
      profiles: {},
    });
  });
  it("restores custom fields per organization with a shared empty row preference", () => {
    const input = { folders: true };
    const custom = moveSidebarRowToken(readSidebarRows(input), "environment", "bottom", 0);
    const saved = saveSidebarRows(input, custom);
    const minimal = applySidebarRowPreset(custom, "minimal", input);
    const changed = saveSidebarRows({ ...input, ...saved }, setUniformCardHeight(minimal, true));
    const restored = readSidebarRows({ ...changed, ...input }, true);
    expect(restored.bottom.map((t) => t.id)).toEqual(["environment"]);
    expect(isUniformCardHeight(restored)).toBe(true);
    expect(isUniformCardHeight(readSidebarRows(changed))).toBe(true);
    expect(readSidebarRows(changed, true).bottom).toEqual([]);
  });
  it("detects every built-in preset and keeps preset identity when uniform card height toggles", () => {
    for (const presetId of SIDEBAR_ROW_PRESET_IDS) {
      const applied = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, presetId);
      expect(detectSidebarRowPreset(applied)).toBe(presetId);
      expect(isUniformCardHeight(applied)).toBe(false);

      const withUniformHeight = setUniformCardHeight(applied, true);
      expect(isUniformCardHeight(withUniformHeight)).toBe(true);
      expect(detectSidebarRowPreset(withUniformHeight)).toBe(presetId);

      // Switching presets keeps the user's current uniform card height choice intact.
      const nextPreset = applySidebarRowPreset(withUniformHeight, "standard");
      expect(detectSidebarRowPreset(nextPreset)).toBe("standard");
      expect(isUniformCardHeight(nextPreset)).toBe(true);
    }
  });

  it("reports custom when a chip moves or changes form, while uniform height alone stays on default lines", () => {
    const uniformOnly = setUniformCardHeight(DEFAULT_SIDEBAR_ROW_LAYOUT, true);
    expect(hasCustomRowLines(uniformOnly)).toBe(false);

    const wrappedTitle = setSidebarRowTokenForm(DEFAULT_SIDEBAR_ROW_LAYOUT, "title", "wrap");
    expect(detectSidebarRowPreset(wrappedTitle)).toBe("custom");
    expect(hasCustomRowLines(wrappedTitle)).toBe(true);

    const movedBranch = moveSidebarRowToken(DEFAULT_SIDEBAR_ROW_LAYOUT, "branch", "bottom", 0);
    expect(detectSidebarRowPreset(movedBranch)).toBe("custom");
    expect(hasCustomRowLines(movedBranch)).toBe(true);
  });
});
