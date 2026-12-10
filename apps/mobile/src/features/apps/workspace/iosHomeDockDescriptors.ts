/**
 * [INPUT]: Resolved 1+2+1 home dock slots from useHomeDockSlots.
 * [OUTPUT]: Native iOS T3SidebarTabBarView descriptor payloads and stable tab identifiers.
 * [POS]: Bridges Bottega's cross-platform home dock slot model to UIKit's UITabBar on iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ResolvedHomeDockSlot } from "./homeDockSlots.logic";

export interface IosNativeTabDescriptor {
  readonly id: string;
  readonly label: string;
  readonly symbol: string;
  readonly selectedSymbol?: string;
  readonly customIcon?: "pullRequest" | "issue";
  readonly showSwitcherChevron: boolean;
  readonly longPressEnabled: boolean;
  readonly transientSelection: boolean;
}

export interface IosTabLongPressEvent {
  readonly tab: string;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly barX: number;
  readonly barY: number;
  readonly barWidth: number;
  readonly barHeight: number;
}

export function iosTabIdForSlot(slot: ResolvedHomeDockSlot): string {
  if (slot.target.kind === "tab") return slot.target.tab;
  return slot.key;
}

export function toIosNativeTabDescriptors(
  slots: readonly ResolvedHomeDockSlot[],
): readonly IosNativeTabDescriptor[] {
  return slots.map((slot) => {
    const symbol = typeof slot.icon === "string" ? slot.icon : slot.icon.ios;
    const selectedSymbol =
      typeof slot.selectedIcon === "string" ? slot.selectedIcon : slot.selectedIcon.ios;
    return {
      id: iosTabIdForSlot(slot),
      label: slot.label,
      symbol,
      ...(selectedSymbol !== symbol ? { selectedSymbol } : {}),
      ...(slot.customIcon ? { customIcon: slot.customIcon } : {}),
      showSwitcherChevron: slot.showSwitcherChevron,
      longPressEnabled: slot.slotRole !== "chats",
      transientSelection: slot.target.kind === "app",
    };
  });
}
