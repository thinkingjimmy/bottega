/**
 * [INPUT]: Resolved fixed home dock slots from useHomeDockSlots.
 * [OUTPUT]: Native iOS T3SidebarTabBarView descriptor payloads and stable tab identifiers.
 * [POS]: Bridges Bottega's cross-platform fixed home dock slot model to UIKit's UITabBar on iOS.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { HomeDockCustomIcon, ResolvedHomeDockSlot } from "./homeDockSlots.logic";

export interface IosNativeTabDescriptor {
  readonly id: string;
  readonly label: string;
  readonly symbol: string;
  readonly selectedSymbol?: string;
  readonly customIcon?: HomeDockCustomIcon;
}

export function iosTabIdForSlot(slot: ResolvedHomeDockSlot): string {
  if (slot.slotRole === "track" && slot.key === "tab:track") return "track";
  return slot.target.tab;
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
    };
  });
}
