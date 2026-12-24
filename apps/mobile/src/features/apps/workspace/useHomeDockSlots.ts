/**
 * [INPUT]: Enabled navigation tabs, active destination, saved sharedSlotTab preference, and tab selection callback.
 * [OUTPUT]: Shared reactive hook providing resolved fixed home dock slots (Chats | Space | Track | Settings) and tap selection handler.
 * [POS]: Backs both AndroidHomeDock and iOS WorkspaceTabDock with one fixed four-slot model.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";

import { mobilePreferencesAtom } from "../../../state/preferences";
import { isSharedSlotTab, type NavigationTab } from "../../layout/workspace/navigation-tab-order";
import {
  resolveHomeDockSlots,
  type HomeDockDestinationTab,
  type ResolvedHomeDockSlot,
} from "./homeDockSlots.logic";

export function useHomeDockSlots(options: {
  readonly enabledTabs: readonly NavigationTab[];
  readonly selectedTab: NavigationTab | "settings";
  readonly settingsOpen: boolean;
  readonly onSelectTab: (tab: HomeDockDestinationTab) => void;
}) {
  const gt = useGT();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const rememberedTrackTab = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.sharedSlotTab
    : undefined;

  const dock = resolveHomeDockSlots({
    enabledTabs: options.enabledTabs,
    selectedTab: options.selectedTab,
    settingsOpen: options.settingsOpen,
    rememberedTrackTab,
    labels: {
      chats: gt({ context: "navigation tab, list of chat threads" })`Chats`,
      space: gt`Space`,
      track: gt({ context: "navigation tab, combined pull requests and issues workspace" })`Track`,
      pullRequests: gt`Pull requests`,
      issues: gt({ context: "navigation tab, issues from an issue tracker" })`Issues`,
      settings: gt`Settings`,
    },
  });

  const openSlot = (slot: ResolvedHomeDockSlot) => {
    if (
      slot.slotRole === "track" &&
      !options.settingsOpen &&
      isSharedSlotTab(options.selectedTab)
    ) {
      return;
    }
    options.onSelectTab(slot.target.tab);
  };

  return {
    dock,
    openSlot,
  } as const;
}
