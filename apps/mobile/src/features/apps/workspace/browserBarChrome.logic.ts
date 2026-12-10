/**
 * [INPUT]: Platform, detail-panel framing, neighbor column insets, inline-inspector state, page/theme colors, and Android toolbar/control scale.
 * [OUTPUT]: Pure geometry, surface, and control-sizing calculations aligning BrowserBar with sibling workspace headers.
 * [POS]: Centralizes Bottega's iPad and Android third-column browser bar height, background surface, and button sizing rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ANDROID_WORKSPACE_HEADER_ICON_SIZE } from "../../../lib/designTokens";
import { shouldFoldBrowserPaneBackControl } from "./inspector/threadInspectorOverview.logic";

/**
 * Decides whether a local artifact preview keeps Back inline or folds it into the artifact options
 * menu in narrow panes so at most three buttons share the bar with the address field.
 */
export function resolveLocalPreviewBackPlacement(input: {
  readonly hasArtifact: boolean;
  readonly inPane: boolean;
  readonly paneWidth: number | null;
  readonly canGoBack: boolean;
}): { readonly showInlineBack: boolean; readonly foldBackIntoMenu: boolean } {
  if (!input.hasArtifact) {
    return { showInlineBack: input.canGoBack, foldBackIntoMenu: false };
  }
  const foldBackIntoMenu = shouldFoldBrowserPaneBackControl({
    inPane: input.inPane,
    paneWidth: input.paneWidth,
  });
  return {
    showInlineBack: input.canGoBack && !foldBackIntoMenu,
    foldBackIntoMenu,
  };
}

// iOS 26+ UIKit navigation bar in a split column centers its 44pt Liquid Glass controls 32pt above the bar bottom.
const IOS_NAVIGATION_BAR_CONTROLS_HEIGHT = 48;
const IOS_NAVIGATION_BAR_ROW_BOTTOM_OFFSET = 56;
const IOS_BAR_CONTROL_SIZE = 44;
const IOS_BAR_ICON_SIZE = 19;
const ANDROID_BAR_CONTROL_SIZE = 40;
const ANDROID_MIN_TOUCH_TARGET = 48;
const ANDROID_MAX_ICON_SIZE = 22;
const BAR_RELOAD_WIDTH = 36;

export interface BrowserBarPaneLayout {
  readonly height: number;
  readonly rowTop: number;
  readonly rowHeight: number;
  readonly statusTop: number;
}

export interface BrowserBarControlMetrics {
  readonly controlSize: number;
  readonly touchSize: number;
  readonly iconSize: number;
  readonly reloadWidth: number;
}

export interface BrowserBarSurface {
  readonly surface: string;
  readonly useBlur: boolean;
  readonly surfaceAlpha: number;
}

export interface BrowserBarRowLayout {
  readonly className: string;
  readonly horizontalPadding: number;
  readonly gap: number;
}

export function resolveBrowserBarRowLayout(input: {
  readonly platform: "ios" | "android";
  readonly narrow: boolean;
}): BrowserBarRowLayout {
  // Uniwind uses 1rem = 14px, so 1 spacing unit = 3.5px.
  if (input.platform === "android") {
    return input.narrow
      ? { className: "flex-row items-center gap-0 px-1", horizontalPadding: 7, gap: 0 }
      : { className: "flex-row items-center gap-1 px-2", horizontalPadding: 14, gap: 3.5 };
  }
  return input.narrow
    ? { className: "flex-row items-center gap-1.5 px-2", horizontalPadding: 14, gap: 5.25 }
    : { className: "flex-row items-center gap-2 px-3", horizontalPadding: 21, gap: 7 };
}

/**
 * Aligns an inspector-pane BrowserBar with the sibling ThreadHeader on both iOS and Android:
 * - Framed Android panels match ThreadHeader's compact toolbar height starting at y=0.
 * - Framed iOS panels prefer already-framed detail insets (`detail-panel` / `empty-detail`) directly,
 *   and only subtract WorkspaceDetailPanel's top gutter from the unframed `primary` column inset.
 */
export function resolveBrowserBarPaneLayout(input: {
  readonly platform: "ios" | "android";
  readonly inDetailPanel: boolean;
  readonly barInset: number;
  readonly detailPanelTop: number | undefined;
  readonly emptyDetailTop: number | undefined;
  readonly primaryColumnTop: number | undefined;
  readonly panelTopGutter: number;
  readonly androidCompactHeight: number;
  readonly androidToolbarHeight: number;
}): BrowserBarPaneLayout {
  if (input.platform === "android") {
    const height = input.inDetailPanel ? input.androidCompactHeight : input.androidToolbarHeight;
    return {
      height,
      rowTop: 0,
      rowHeight: height,
      statusTop: 0,
    };
  }

  const rowHeight = IOS_NAVIGATION_BAR_CONTROLS_HEIGHT;
  const unframedPrimaryTop =
    input.primaryColumnTop !== undefined && input.primaryColumnTop > 0
      ? input.inDetailPanel
        ? Math.max(0, input.primaryColumnTop - input.panelTopGutter)
        : input.primaryColumnTop
      : 0;
  let alignedTop = unframedPrimaryTop;
  if (input.inDetailPanel) {
    if (input.detailPanelTop !== undefined && input.detailPanelTop > 0) {
      alignedTop = input.detailPanelTop;
    } else if (input.emptyDetailTop !== undefined && input.emptyDetailTop > 0) {
      alignedTop = input.emptyDetailTop;
    }
  } else {
    alignedTop = Math.max(unframedPrimaryTop, input.detailPanelTop ?? 0, input.emptyDetailTop ?? 0);
  }

  const height = Math.max(rowHeight, input.barInset, alignedTop);
  const rowTop = Math.max(0, height - IOS_NAVIGATION_BAR_ROW_BOTTOM_OFFSET);

  return {
    height,
    rowTop,
    rowHeight,
    statusTop: 0,
  };
}

/**
 * Keeps every browser bar control (maximize, back, address pill, menu, close) uniform on iOS
 * (44pt Liquid Glass) and Android (40dp circle inside a genuine 48dp touch target, capped so
 * narrow 260dp panes never collapse the address field even at maximum app text size).
 */
export function resolveBrowserBarControlMetrics(input: {
  readonly platform: "ios" | "android";
  readonly scale: number;
  readonly rowHeight: number;
}): BrowserBarControlMetrics {
  if (input.platform === "ios") {
    return {
      controlSize: IOS_BAR_CONTROL_SIZE,
      touchSize: IOS_BAR_CONTROL_SIZE,
      iconSize: IOS_BAR_ICON_SIZE,
      reloadWidth: BAR_RELOAD_WIDTH,
    };
  }

  const controlSize = Math.min(ANDROID_BAR_CONTROL_SIZE, Math.max(36, input.rowHeight - 8));
  const touchSize = Math.max(ANDROID_MIN_TOUCH_TARGET, controlSize);
  const iconSize = Math.min(
    ANDROID_MAX_ICON_SIZE,
    Math.round(ANDROID_WORKSPACE_HEADER_ICON_SIZE * input.scale),
  );

  return {
    controlSize,
    touchSize,
    iconSize,
    reloadWidth: BAR_RELOAD_WIDTH,
  };
}

/**
 * Locks the inline third column's bar background to the workspace `--color-screen` with no
 * greying BlurView wash, while preserving pageColor and iOS frosted blur in sheets and full-screen routes.
 */
export function resolveBrowserBarSurface(input: {
  readonly platform: "ios" | "android";
  readonly inInlineInspector: boolean;
  readonly pageColor: string | null | undefined;
  readonly screenColor: string;
  readonly sheetColor: string;
}): BrowserBarSurface {
  if (input.inInlineInspector) {
    return {
      surface: input.screenColor,
      useBlur: false,
      surfaceAlpha: 1,
    };
  }
  const useBlur = input.platform === "ios";
  return {
    surface: input.pageColor || input.sheetColor,
    useBlur,
    surfaceAlpha: useBlur ? 0.82 : 1,
  };
}
