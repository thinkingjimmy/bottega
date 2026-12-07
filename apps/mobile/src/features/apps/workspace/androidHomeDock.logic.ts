/**
 * [INPUT]: Enabled workspace tabs and the active Android home destination.
 * [OUTPUT]: Pure tab list, selection, compose visibility, and geometry constants for AndroidHomeDock.
 * [POS]: Mirrors iOS WorkspaceTabDock (Chats + Settings pill, separate New chat circle) on Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";

export type AndroidHomeDockTab = "threads" | "settings";

export const ANDROID_HOME_DOCK_HEIGHT = 58;
export const ANDROID_HOME_DOCK_BOTTOM_GAP = 12;
export const ANDROID_HOME_DOCK_CLEARANCE =
  ANDROID_HOME_DOCK_HEIGHT + ANDROID_HOME_DOCK_BOTTOM_GAP + 16;

export const ANDROID_HOME_TAB_ICONS = {
  threads: {
    default: "text.bubble",
    selected: "text.bubble.fill",
  },
  settings: {
    default: "gearshape",
    selected: "gearshape.fill",
  },
} as const satisfies Readonly<
  Record<
    AndroidHomeDockTab,
    {
      readonly default: "text.bubble" | "gearshape";
      readonly selected: "text.bubble.fill" | "gearshape.fill";
    }
  >
>;

export interface AndroidHomeDockState {
  readonly tabs: readonly AndroidHomeDockTab[];
  readonly selected: AndroidHomeDockTab;
  readonly showCompose: boolean;
  readonly tabPillMaxWidth: number;
}

export function resolveAndroidHomeDockState(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: AndroidHomeDockTab;
}): AndroidHomeDockState {
  const hasThreads = options.enabledTabs.includes("threads");
  const tabs: readonly AndroidHomeDockTab[] = hasThreads ? ["threads", "settings"] : ["settings"];
  const selected: AndroidHomeDockTab =
    options.selectedTab === "threads" && hasThreads ? "threads" : "settings";
  return {
    tabs,
    selected,
    showCompose: hasThreads,
    tabPillMaxWidth: tabs.length === 1 ? 76 : 204,
  };
}
