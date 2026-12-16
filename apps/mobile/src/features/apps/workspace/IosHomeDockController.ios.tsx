/**
 * [INPUT]: Enabled iOS workspace tabs, active tab/settings state, and native tab selection/long-press events.
 * [OUTPUT]: Shared 1+2+1 slot descriptors, selection/long-press handlers, and Liquid Glass menu host for iOS WorkspaceTabDock.
 * [POS]: Isolates Bottega's customizable home dock state and menus outside inherited WorkspaceTabDock.ios.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import type { NativeSyntheticEvent } from "react-native";

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";
import {
  HomeDockOverflowMenu,
  HomeDockSlotReplaceMenu,
  type HomeDockAnchorRect,
} from "./HomeDockMenus";
import type { HomeDockSlotTarget } from "./homeDockSlots.logic";
import {
  iosTabIdForSlot,
  toIosNativeTabDescriptors,
  type IosNativeTabDescriptor,
  type IosTabLongPressEvent,
} from "./iosHomeDockDescriptors";
import { useHomeDockSlots } from "./useHomeDockSlots";

export interface IosHomeDockMenuState {
  readonly overflowOpen: boolean;
  readonly overflowBarRect: HomeDockAnchorRect | null;
  readonly overflowOptions: ReturnType<typeof useHomeDockSlots>["overflowOptions"];
  readonly replaceState: {
    readonly slotIndex: 0 | 1;
    readonly anchorRect: HomeDockAnchorRect;
  } | null;
  readonly replaceOptions: ReturnType<ReturnType<typeof useHomeDockSlots>["getReplaceOptions"]>;
  readonly onSelectOverflow: (target: HomeDockSlotTarget) => void;
  readonly onCloseOverflow: () => void;
  readonly onSelectReplace: (target: HomeDockSlotTarget) => void;
  readonly onCloseReplace: () => void;
}

export function useIosHomeDockController(options: {
  readonly enabled: readonly NavigationTab[];
  readonly fallbackSelected: string;
  readonly selectedTab: NavigationTab;
  readonly settingsOpen: boolean;
  readonly selectTab: (tab: "threads" | "pullRequests" | "issues" | "space" | "settings") => void;
}): {
  readonly tabs: readonly string[];
  readonly tabDescriptors: readonly IosNativeTabDescriptor[];
  readonly selectedTab: string;
  readonly overflowOpen: boolean;
  readonly onSelectionChange: (event: NativeSyntheticEvent<{ tab: string }>) => void;
  readonly onTabLongPress: (event: NativeSyntheticEvent<IosTabLongPressEvent>) => void;
  readonly menuState: IosHomeDockMenuState;
} {
  const {
    dock,
    overflowOptions,
    getReplaceOptions,
    openTarget,
    replaceSlot,
    selectOverflowOption,
  } = useHomeDockSlots({
    enabledTabs: options.enabled,
    selectedTab: options.selectedTab,
    settingsOpen: options.settingsOpen,
    onSelectTab: options.selectTab,
  });
  const [overflowBarRect, setOverflowBarRect] = useState<HomeDockAnchorRect | null>(null);
  const [replaceState, setReplaceState] = useState<{
    readonly slotIndex: 0 | 1;
    readonly anchorRect: HomeDockAnchorRect;
  } | null>(null);

  const tabs = dock.slots.map(iosTabIdForSlot);
  const tabDescriptors = toIosNativeTabDescriptors(dock.slots);
  const activeTabId = dock.slots[dock.activeIndex]
    ? iosTabIdForSlot(dock.slots[dock.activeIndex]!)
    : options.fallbackSelected;
  const overflowOpen = overflowBarRect !== null;

  const onSelectionChange = ({ nativeEvent }: NativeSyntheticEvent<{ tab: string }>) => {
    const slot = dock.slots.find((candidate) => iosTabIdForSlot(candidate) === nativeEvent.tab);
    if (slot) openTarget(slot.target);
  };

  const onTabLongPress = ({ nativeEvent }: NativeSyntheticEvent<IosTabLongPressEvent>) => {
    const slot =
      dock.slots.find((candidate) => iosTabIdForSlot(candidate) === nativeEvent.tab) ??
      dock.slots[nativeEvent.index];
    if (!slot || slot.slotRole === "chats") return;
    if (slot.slotRole === "overflow") {
      setReplaceState(null);
      setOverflowBarRect({
        x: nativeEvent.barX,
        y: nativeEvent.barY,
        width: nativeEvent.barWidth,
        height: nativeEvent.barHeight,
      });
      return;
    }
    const slotIndex = slot.slotRole === "direct-0" ? 0 : 1;
    if (getReplaceOptions(slotIndex).length === 0) return;
    setOverflowBarRect(null);
    setReplaceState({
      slotIndex,
      anchorRect: {
        x: nativeEvent.x,
        y: nativeEvent.y,
        width: nativeEvent.width,
        height: nativeEvent.height,
      },
    });
  };

  return {
    tabs,
    tabDescriptors,
    selectedTab: activeTabId,
    overflowOpen,
    onSelectionChange,
    onTabLongPress,
    menuState: {
      overflowOpen,
      overflowBarRect,
      overflowOptions,
      replaceState,
      replaceOptions: replaceState ? getReplaceOptions(replaceState.slotIndex) : [],
      onSelectOverflow: selectOverflowOption,
      onCloseOverflow: () => setOverflowBarRect(null),
      onSelectReplace: (target) => {
        if (replaceState) replaceSlot(replaceState.slotIndex, target);
      },
      onCloseReplace: () => setReplaceState(null),
    },
  };
}

export function IosHomeDockMenus(props: { readonly state: IosHomeDockMenuState }) {
  const { state } = props;
  return (
    <>
      <HomeDockOverflowMenu
        open={state.overflowOpen}
        barRect={state.overflowBarRect}
        items={state.overflowOptions.items}
        settingsItem={state.overflowOptions.settingsItem}
        backdrop={null}
        onSelect={state.onSelectOverflow}
        onClose={state.onCloseOverflow}
      />
      <HomeDockSlotReplaceMenu
        open={state.replaceState !== null}
        anchorRect={state.replaceState?.anchorRect ?? null}
        options={state.replaceOptions}
        backdrop={null}
        onSelect={state.onSelectReplace}
        onClose={state.onCloseReplace}
      />
    </>
  );
}
