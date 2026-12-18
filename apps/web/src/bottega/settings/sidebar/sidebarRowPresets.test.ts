/**
 * [INPUT]: sidebarRowPresets and sidebarPreviewCamera pure logic modules plus thread-row-layout helpers.
 * [OUTPUT]: Unit tests for preset detection/application, uniform card height independence, Z1 camera framing, and stepper order.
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
  computeSidebarPreviewCamera,
  orderedFocusablePreviewThreadIds,
  Z1_ZOOM_SCALE,
} from "./sidebarPreviewCamera";
import { SIDEBAR_PREVIEW_PROJECTS, SIDEBAR_PREVIEW_THREADS } from "./sidebarPreviewData";
import {
  applySidebarRowPreset,
  detectSidebarRowPreset,
  hasCustomRowLines,
  isUniformCardHeight,
  setUniformCardHeight,
  SIDEBAR_ROW_PRESET_IDS,
} from "./sidebarRowPresets";

describe("sidebarRowPresets", () => {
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

describe("sidebarPreviewCamera", () => {
  it("resets transform and scroll when not zoomed", () => {
    expect(
      computeSidebarPreviewCamera({
        zoomed: false,
        stageHeight: 468,
        windowHeight: 450,
        windowBaseTop: 18,
        scrollTopInWindow: 132,
        cardTopInScroll: 180,
        cardHeight: 66,
        maxScrollTop: 160,
      }),
    ).toEqual({ scale: 1, translateY: 0, scrollTop: 0 });
  });

  it("magnifies the whole sidebar without lifting its bottom edge and scrolls lower threads into view", () => {
    const base = {
      zoomed: true,
      stageHeight: 468,
      windowHeight: 450,
      windowBaseTop: 18,
      scrollTopInWindow: 132,
      cardHeight: 66,
      maxScrollTop: 180,
    } as const;

    const topCard = computeSidebarPreviewCamera({ ...base, cardTopInScroll: 0 });
    expect(topCard.scale).toBe(Z1_ZOOM_SCALE);
    expect(topCard.translateY).toBeLessThanOrEqual(-6);
    expect(topCard.scrollTop).toBe(0);

    const lowerCard = computeSidebarPreviewCamera({ ...base, cardTopInScroll: 210 });
    const minTranslateY = base.stageHeight - base.windowBaseTop - base.windowHeight * Z1_ZOOM_SCALE;
    expect(lowerCard.scale).toBe(Z1_ZOOM_SCALE);
    expect(lowerCard.translateY).toBeGreaterThanOrEqual(Math.round(minTranslateY * 10) / 10 - 0.1);
    expect(lowerCard.scrollTop).toBeGreaterThan(0);
    expect(lowerCard.scrollTop).toBeLessThanOrEqual(base.maxScrollTop);
  });

  it("orders focusable preview threads visually and skips folded Working shelf threads in Inbox mode", () => {
    const withShelf = orderedFocusablePreviewThreadIds({
      threads: SIDEBAR_PREVIEW_THREADS,
      projects: SIDEBAR_PREVIEW_PROJECTS,
      boringSidebarEnabled: false,
      workingShelfEnabled: true,
      projectSortOrder: "updated_at",
    });
    expect(withShelf[0]).toBe("preview-pairing");
    expect(withShelf).not.toContain("preview-diff");
    expect(withShelf).not.toContain("preview-gesture");

    const withoutShelf = orderedFocusablePreviewThreadIds({
      threads: SIDEBAR_PREVIEW_THREADS,
      projects: SIDEBAR_PREVIEW_PROJECTS,
      boringSidebarEnabled: false,
      workingShelfEnabled: false,
      projectSortOrder: "updated_at",
    });
    expect(withoutShelf).toContain("preview-diff");
    expect(withoutShelf).toContain("preview-gesture");

    const inFolders = orderedFocusablePreviewThreadIds({
      threads: SIDEBAR_PREVIEW_THREADS,
      projects: SIDEBAR_PREVIEW_PROJECTS,
      boringSidebarEnabled: true,
      workingShelfEnabled: true,
      projectSortOrder: "created_at",
    });
    expect(inFolders[0]).toBe("preview-pairing");
    // In created_at order, bottega-mobile (createdRank 2) precedes project-rocket (createdRank 3).
    expect(inFolders.indexOf("preview-gesture")).toBeLessThan(inFolders.indexOf("preview-ring"));
  });
});
