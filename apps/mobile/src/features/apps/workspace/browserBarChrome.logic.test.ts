/**
 * [INPUT]: Platform, detail-panel framing, neighbor column metrics, Android max text scale, and inline-inspector state.
 * [OUTPUT]: Behavioral and layout-invariant unit tests for third-column BrowserBar alignment, narrow-width budget, touch target, and surface scoping.
 * [POS]: Guards against 260dp address collapse, sub-48dp Android touch targets, iOS gutter double-subtraction, and full-screen blur regressions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_BASE_FONT_SIZE, MAX_BASE_FONT_SIZE } from "../../../lib/appearancePreferences";
import {
  resolveBrowserBarControlMetrics,
  resolveBrowserBarPaneLayout,
  resolveBrowserBarRowLayout,
  resolveBrowserBarSurface,
  resolveLocalPreviewBackPlacement,
} from "./browserBarChrome.logic";
import { resolveBrowserBarSlots } from "./inspectorChrome.logic";

const noop = () => {};
const SLOT_LABELS = { close: "Close", back: "Back", maximize: "Maximize" };

describe("browserBarChrome.logic", () => {
  it("uses already-framed iOS detail insets directly and only subtracts the gutter from unframed primary", () => {
    const fromDetail = resolveBrowserBarPaneLayout({
      platform: "ios",
      inDetailPanel: true,
      barInset: 20,
      detailPanelTop: 82,
      emptyDetailTop: 82,
      primaryColumnTop: 86,
      panelTopGutter: 4,
      androidCompactHeight: 48,
      androidToolbarHeight: 56,
    });
    expect(fromDetail.height).toBe(82);

    // An already-framed empty-detail inset must not have the gutter subtracted a second time.
    const fromEmptyDetail = resolveBrowserBarPaneLayout({
      platform: "ios",
      inDetailPanel: true,
      barInset: 20,
      detailPanelTop: undefined,
      emptyDetailTop: 82,
      primaryColumnTop: undefined,
      panelTopGutter: 4,
      androidCompactHeight: 48,
      androidToolbarHeight: 56,
    });
    expect(fromEmptyDetail.height).toBe(82);

    const fromPrimaryFallback = resolveBrowserBarPaneLayout({
      platform: "ios",
      inDetailPanel: true,
      barInset: 20,
      detailPanelTop: undefined,
      emptyDetailTop: undefined,
      primaryColumnTop: 86,
      panelTopGutter: 4,
      androidCompactHeight: 48,
      androidToolbarHeight: 56,
    });
    expect(fromPrimaryFallback.height).toBe(fromDetail.height);
    expect(fromPrimaryFallback.rowTop).toBe(fromDetail.rowTop);

    const unframedSheet = resolveBrowserBarPaneLayout({
      platform: "ios",
      inDetailPanel: false,
      barInset: 44,
      detailPanelTop: undefined,
      emptyDetailTop: undefined,
      primaryColumnTop: undefined,
      panelTopGutter: 4,
      androidCompactHeight: 48,
      androidToolbarHeight: 56,
    });
    expect(unframedSheet.height).toBeGreaterThanOrEqual(unframedSheet.rowHeight);
  });

  it("matches Android compact thread header height inside framed detail panels with zero top offset", () => {
    const framed = resolveBrowserBarPaneLayout({
      platform: "android",
      inDetailPanel: true,
      barInset: 75,
      detailPanelTop: undefined,
      emptyDetailTop: undefined,
      primaryColumnTop: undefined,
      panelTopGutter: 4,
      androidCompactHeight: 48,
      androidToolbarHeight: 56,
    });
    expect(framed.height).toBe(48);
    expect(framed.rowTop).toBe(0);
    expect(framed.rowHeight).toBe(48);
  });

  it("keeps a 48dp Android touch target and editable address width at 260dp minimum pane width and max app text size", () => {
    const maxScale = MAX_BASE_FONT_SIZE / DEFAULT_BASE_FONT_SIZE;
    const minPaneWidth = 260;

    for (const hasArtifact of [true, false]) {
      const backPlacement = resolveLocalPreviewBackPlacement({
        hasArtifact,
        inPane: true,
        paneWidth: minPaneWidth,
        canGoBack: true,
      });
      const slots = resolveBrowserBarSlots({
        inInlineInspector: true,
        canGoBack: backPlacement.showInlineBack,
        onClose: noop,
        onBack: noop,
        onMaximize: noop,
        labels: SLOT_LABELS,
      });
      const buttonCount = slots.leading.length + slots.trailing.length + (hasArtifact ? 1 : 0);
      // Total flex children = buttons + 1 address container; gaps = children - 1 = buttonCount.
      for (const platform of ["android", "ios"] as const) {
        const metrics = resolveBrowserBarControlMetrics({
          platform,
          scale: platform === "android" ? maxScale : 1,
          rowHeight: platform === "android" ? Math.round(48 * maxScale) : 48,
        });
        const rowLayout = resolveBrowserBarRowLayout({ platform, narrow: true });
        if (platform === "android") {
          expect(metrics.touchSize).toBeGreaterThanOrEqual(48);
        }
        const addressWidth =
          minPaneWidth -
          rowLayout.horizontalPadding -
          buttonCount * metrics.touchSize -
          buttonCount * rowLayout.gap;
        expect(addressWidth - metrics.reloadWidth).toBeGreaterThanOrEqual(60);
      }
    }
  });

  it("scopes the workspace solid background to inline third columns without stripping blur from full-screen or sheets", () => {
    expect(
      resolveBrowserBarSurface({
        platform: "ios",
        inInlineInspector: true,
        pageColor: "#f5f5f5",
        screenColor: "#ffffff",
        sheetColor: "#ffffff",
      }),
    ).toEqual({
      surface: "#ffffff",
      useBlur: false,
      surfaceAlpha: 1,
    });

    expect(
      resolveBrowserBarSurface({
        platform: "ios",
        inInlineInspector: false,
        pageColor: "#101820",
        screenColor: "#0a0a0a",
        sheetColor: "#0a0a0a",
      }),
    ).toEqual({
      surface: "#101820",
      useBlur: true,
      surfaceAlpha: 0.82,
    });

    expect(
      resolveBrowserBarSurface({
        platform: "android",
        inInlineInspector: false,
        pageColor: "#101820",
        screenColor: "#0a0a0a",
        sheetColor: "#0a0a0a",
      }),
    ).toEqual({
      surface: "#101820",
      useBlur: false,
      surfaceAlpha: 1,
    });
  });
});
