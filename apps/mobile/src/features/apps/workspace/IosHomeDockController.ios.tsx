/**
 * [INPUT]: Enabled iOS workspace tabs, active tab/settings state, and native tab selection events.
 * [OUTPUT]: Fixed four-slot descriptors (Chats | Space | Track | Settings) and selection handler for iOS WorkspaceTabDock.
 * [POS]: Isolates Bottega's fixed home dock state outside inherited WorkspaceTabDock.ios.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NativeSyntheticEvent } from "react-native";

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import type { HomeDockDestinationTab } from "./homeDockSlots.logic";
import {
  iosTabIdForSlot,
  toIosNativeTabDescriptors,
  type IosNativeTabDescriptor,
} from "./iosHomeDockDescriptors";
import { useHomeDockSlots } from "./useHomeDockSlots";

export function useIosHomeDockController(options: {
  readonly enabled: readonly NavigationTab[];
  readonly fallbackSelected: string;
  readonly selectedTab: NavigationTab;
  readonly settingsOpen: boolean;
  readonly selectTab: (tab: HomeDockDestinationTab) => void;
}): {
  readonly tabs: readonly string[];
  readonly tabDescriptors: readonly IosNativeTabDescriptor[];
  readonly selectedTab: string;
  readonly onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
} {
  const { dock, openSlot } = useHomeDockSlots({
    enabledTabs: options.enabled,
    selectedTab: options.selectedTab,
    settingsOpen: options.settingsOpen,
    onSelectTab: options.selectTab,
  });

  const tabs = dock.slots.map(iosTabIdForSlot);
  const tabDescriptors = toIosNativeTabDescriptors(dock.slots);
  const activeTabId = dock.slots[dock.activeIndex]
    ? iosTabIdForSlot(dock.slots[dock.activeIndex]!)
    : options.fallbackSelected;

  const onSelectionChange = ({ nativeEvent }: NativeSyntheticEvent<{ tab: string }>) => {
    const slot = dock.slots.find((candidate) => iosTabIdForSlot(candidate) === nativeEvent.tab);
    if (slot) openSlot(slot);
  };

  return {
    tabs,
    tabDescriptors,
    selectedTab: activeTabId,
    onSelectionChange,
  };
}
