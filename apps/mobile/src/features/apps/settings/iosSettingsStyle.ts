/**
 * [INPUT]: Platform, sidebar placement, and split-view layout flags for mobile Settings.
 * [OUTPUT]: Shared iOS-style Settings context, geometry constants, and layout resolvers.
 * [POS]: Aligns Android Settings presentation with iOS while preserving split-view sidebars.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use } from "react";

import type { PaneRole } from "../../../components/ui/Pane";

export const IOS_SETTINGS_GROUP_RADIUS = 20;
export const SETTINGS_DETAIL_PANEL_RADIUS = 24;
export const SETTINGS_NESTED_RADIUS = 14;
export const SETTINGS_SEGMENT_TRACK_RADIUS = 18;
export const IOS_SETTINGS_ROW_ICON_SIZE = 20;

/** Enables iOS-style grouped cards, trailing values, checkmarks, and spacing inside Settings. */
export const IosSettingsStyleContext = createContext(false);

export function useIosSettingsStyle(): boolean {
  return use(IosSettingsStyleContext);
}

export interface SettingsListPresentation {
  /** Uses flat sidebar rows and drawer surface (only when rendered in a split sidebar column). */
  readonly useSidebarList: boolean;
  /** Displays the "Settings" navigation title in the header. */
  readonly showTitle: boolean;
  /** Shows the iOS-matched floating bottom dock on Android Settings Home. */
  readonly showHomeDock: boolean;
  /** Suppresses search input inside a retained Android sidebar while folded. */
  readonly hideSearch: boolean;
}

export function resolveSettingsListPresentation(options: {
  readonly platform: string;
  readonly sidebar: boolean;
  readonly usesSplitView: boolean;
}): SettingsListPresentation {
  const isAndroid = options.platform === "android";
  return {
    useSidebarList: options.sidebar,
    showTitle: true,
    showHomeDock: isAndroid && (!options.sidebar || options.usesSplitView),
    hideSearch: isAndroid && options.sidebar && !options.usesSplitView,
  };
}

export interface SettingsScreenLayout {
  readonly androidPanel: "sidebar" | "content" | undefined;
  readonly surfaceClassName: "bg-drawer" | "bg-screen" | "bg-sheet";
  readonly wrapWithScreenContent: boolean;
  /** How the Settings header wires its leading back/return action. */
  readonly backMode: "none" | "sidebar-return" | "return" | "back";
}

export function resolveSettingsScreenLayout(options: {
  readonly platform: string;
  readonly sidebarList: boolean;
  readonly splitSettings: boolean;
  readonly pane: PaneRole | null;
  readonly workspaceRoot: boolean;
  readonly cover: boolean;
  readonly hasReturnToWorkspace: boolean;
}): SettingsScreenLayout {
  const isAndroid = options.platform === "android";
  const androidPanel =
    isAndroid && (options.sidebarList || options.splitSettings)
      ? options.sidebarList || options.pane === "sidebar"
        ? "sidebar"
        : "content"
      : undefined;
  const surfaceClassName =
    androidPanel === "sidebar"
      ? "bg-drawer"
      : isAndroid || options.workspaceRoot || options.cover
        ? "bg-screen"
        : "bg-sheet";
  const backMode = options.hasReturnToWorkspace
    ? androidPanel === "sidebar"
      ? "sidebar-return"
      : "return"
    : options.workspaceRoot
      ? "none"
      : "back";

  return {
    androidPanel,
    surfaceClassName,
    wrapWithScreenContent: !isAndroid,
    backMode,
  };
}
