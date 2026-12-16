/**
 * [INPUT]: Enabled navigation tabs, active tab/settings state, remembered Track sub-tab, and localized labels.
 * [OUTPUT]: Resolved fixed bottom dock slots (Chats | Space | Track | Settings) with single-capability Track degradation.
 * [POS]: Pure cross-platform state model shared by AndroidHomeDock and iOS WorkspaceTabDock.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import {
  isSharedSlotTab,
  type NavigationTab,
  type SharedSlotTab,
} from "../../layout/workspace/navigation-tab-order";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";

export type HomeDockDestinationTab = "threads" | "space" | "pullRequests" | "issues" | "settings";
export type HomeDockSlotRole = "chats" | "space" | "track" | "settings";
export type HomeDockCustomIcon = "pullRequest" | "issue" | "track";

export interface HomeDockTabTarget {
  readonly kind: "tab";
  readonly tab: HomeDockDestinationTab;
}

export interface ResolvedHomeDockSlot {
  readonly slotRole: HomeDockSlotRole;
  readonly key: string;
  readonly target: HomeDockTabTarget;
  readonly icon: AppSymbolName;
  readonly selectedIcon: AppSymbolName;
  readonly customIcon?: HomeDockCustomIcon;
  readonly label: string;
  readonly active: boolean;
}

export interface HomeDockLabels {
  readonly chats: string;
  readonly space: string;
  readonly track: string;
  readonly pullRequests: string;
  readonly issues: string;
  readonly settings: string;
}

export interface ResolvedHomeDockState {
  readonly slots: readonly ResolvedHomeDockSlot[];
  readonly activeIndex: number;
  readonly showCompose: boolean;
  readonly tabPillMaxWidth: number;
}

export function resolveHomeDockPillMaxWidth(slotCount: number): number {
  if (slotCount <= 1) return 68;
  if (slotCount === 2) return 192;
  if (slotCount === 3) return 248;
  return 304;
}

export function resolveRememberedTrackTab(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly rememberedTrackTab?: SharedSlotTab | undefined;
}): SharedSlotTab | null {
  const hasPullRequests = options.enabledTabs.includes("pullRequests");
  const hasIssues = options.enabledTabs.includes("issues");
  if (!hasPullRequests && !hasIssues) return null;
  if (!hasPullRequests) return "issues";
  if (!hasIssues) return "pullRequests";
  if (!options.settingsOpen && isSharedSlotTab(options.selectedTab)) {
    return options.selectedTab;
  }
  return options.rememberedTrackTab === "issues" ? "issues" : "pullRequests";
}

export function homeDockSlotKeyForTab(
  tab: NavigationTab | "settings",
  enabledTabs: readonly NavigationTab[],
  settingsOpen: boolean,
): string {
  if (settingsOpen || tab === "settings") return "tab:settings";
  if (tab === "threads") return "tab:threads";
  if (tab === "space") return "tab:space";
  if (isSharedSlotTab(tab)) {
    const hasPullRequests = enabledTabs.includes("pullRequests");
    const hasIssues = enabledTabs.includes("issues");
    if (hasPullRequests && hasIssues) return "tab:track";
    if (enabledTabs.includes(tab)) return `tab:${tab}`;
  }
  return "tab:settings";
}

export function resolveHomeDockSlots(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly rememberedTrackTab?: SharedSlotTab | undefined;
  readonly labels: HomeDockLabels;
}): ResolvedHomeDockState {
  const { enabledTabs, selectedTab, settingsOpen, rememberedTrackTab, labels } = options;
  const hasPullRequests = enabledTabs.includes("pullRequests");
  const hasIssues = enabledTabs.includes("issues");
  const resolvedTrackTab = resolveRememberedTrackTab({
    enabledTabs,
    selectedTab,
    settingsOpen,
    rememberedTrackTab,
  });

  const rawSlots: Array<Omit<ResolvedHomeDockSlot, "active">> = [];

  if (enabledTabs.includes("threads")) {
    rawSlots.push({
      slotRole: "chats",
      key: "tab:threads",
      target: { kind: "tab", tab: "threads" },
      icon: "text.bubble",
      selectedIcon: "text.bubble.fill",
      label: labels.chats,
    });
  }

  rawSlots.push({
    slotRole: "space",
    key: "tab:space",
    target: { kind: "tab", tab: "space" },
    icon: "rectangle.3.group",
    selectedIcon: "rectangle.3.group",
    label: labels.space,
  });

  if (resolvedTrackTab !== null) {
    if (hasPullRequests && hasIssues) {
      rawSlots.push({
        slotRole: "track",
        key: "tab:track",
        target: { kind: "tab", tab: resolvedTrackTab },
        icon: "git.track",
        selectedIcon: "git.track.fill",
        customIcon: "track",
        label: labels.track,
      });
    } else if (resolvedTrackTab === "pullRequests") {
      rawSlots.push({
        slotRole: "track",
        key: "tab:pullRequests",
        target: { kind: "tab", tab: "pullRequests" },
        icon: PullRequestGlyph.pullRequest,
        selectedIcon: PullRequestGlyph.pullRequest,
        customIcon: "pullRequest",
        label: labels.pullRequests,
      });
    } else {
      rawSlots.push({
        slotRole: "track",
        key: "tab:issues",
        target: { kind: "tab", tab: "issues" },
        icon: "git.issue",
        selectedIcon: "git.issue",
        customIcon: "issue",
        label: labels.issues,
      });
    }
  }

  rawSlots.push({
    slotRole: "settings",
    key: "tab:settings",
    target: { kind: "tab", tab: "settings" },
    icon: "gearshape",
    selectedIcon: "gearshape.fill",
    label: labels.settings,
  });

  const activeTargetKey = homeDockSlotKeyForTab(selectedTab, enabledTabs, settingsOpen);
  const matchedIndex = rawSlots.findIndex((slot) => slot.key === activeTargetKey);
  const activeIndex = matchedIndex >= 0 ? matchedIndex : rawSlots.length - 1;
  const slots: readonly ResolvedHomeDockSlot[] = rawSlots.map((slot, index) => ({
    ...slot,
    active: index === activeIndex,
  }));

  return {
    slots,
    activeIndex,
    showCompose: enabledTabs.includes("threads"),
    tabPillMaxWidth: resolveHomeDockPillMaxWidth(slots.length),
  };
}
