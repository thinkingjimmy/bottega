/**
 * [INPUT]: Enabled workspace tabs and the active Android home destination.
 * [OUTPUT]: Pure tab list, selection, compose visibility, and geometry constants for AndroidHomeDock.
 * [POS]: Mirrors iOS WorkspaceTabDock (Chats, Pull requests, Issues, Settings pill + separate New chat circle) on Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";

const ANDROID_HOME_PRIMARY_TABS = ["threads", "pullRequests", "issues"] as const;
export type AndroidHomePrimaryTab = (typeof ANDROID_HOME_PRIMARY_TABS)[number];
export type AndroidHomeDockTab = AndroidHomePrimaryTab | "settings";

export function isAndroidHomePrimaryTab(value: unknown): value is AndroidHomePrimaryTab {
  return ANDROID_HOME_PRIMARY_TABS.some((tab) => tab === value);
}

export const ANDROID_HOME_DOCK_HEIGHT = 56;
export const ANDROID_HOME_DOCK_BOTTOM_GAP = 10;
export const ANDROID_HOME_DOCK_CLEARANCE =
  ANDROID_HOME_DOCK_HEIGHT + ANDROID_HOME_DOCK_BOTTOM_GAP + 16;

export const ANDROID_HOME_DOCK_BLUR_MIN_API = 31;

export function supportsAndroidHomeDockLiveBlur(apiLevel: number): boolean {
  return Number.isFinite(apiLevel) && apiLevel >= ANDROID_HOME_DOCK_BLUR_MIN_API;
}

export const ANDROID_HOME_TAB_ICONS = {
  threads: {
    default: "text.bubble",
    selected: "text.bubble.fill",
  },
  pullRequests: {
    default: PullRequestGlyph.pullRequest,
    selected: PullRequestGlyph.pullRequest,
  },
  issues: {
    default: "git.issue",
    selected: "git.issue",
  },
  settings: {
    default: "gearshape",
    selected: "gearshape.fill",
  },
} as const satisfies Readonly<
  Record<
    AndroidHomeDockTab,
    {
      readonly default: AppSymbolName;
      readonly selected: AppSymbolName;
    }
  >
>;

export interface AndroidHomeDockState {
  readonly tabs: readonly AndroidHomeDockTab[];
  readonly selected: AndroidHomeDockTab;
  readonly showCompose: boolean;
  readonly tabPillMaxWidth: number;
}

function resolveTabPillMaxWidth(tabCount: number): number {
  if (tabCount <= 1) return 68;
  if (tabCount === 2) return 192;
  if (tabCount === 3) return 248;
  return 304;
}

export function resolveAndroidHomeDockState(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: AndroidHomeDockTab;
}): AndroidHomeDockState {
  const primary = options.enabledTabs.filter(isAndroidHomePrimaryTab).slice(0, 3);
  const tabs: readonly AndroidHomeDockTab[] = [...primary, "settings"];
  const selected: AndroidHomeDockTab =
    options.selectedTab !== "settings" && tabs.includes(options.selectedTab)
      ? options.selectedTab
      : "settings";
  return {
    tabs,
    selected,
    showCompose: options.enabledTabs.includes("threads"),
    tabPillMaxWidth: resolveTabPillMaxWidth(tabs.length),
  };
}
