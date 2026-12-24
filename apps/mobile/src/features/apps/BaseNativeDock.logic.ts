/**
 * [INPUT]: Native Base dock wire state, route eligibility, and soft-keyboard visibility.
 * [OUTPUT]: Visible dock resolution, iOS SF Symbol mapping, and Android glass pill width sizing.
 * [POS]: Pure logic shared by BaseNativeDock (iOS UIToolbar and Android Liquid Glass dock) and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseDock, BaseDockItem } from "@t3tools/contracts/bottega";
import type { SFSymbol } from "../../components/ui/AppSymbol";

export type VisibleBaseDock = Exclude<BaseDock, { readonly mode: "hidden" }>;

export function resolveVisibleBaseDock(input: {
  readonly enabled: boolean;
  readonly dock: BaseDock | null;
  readonly keyboardVisible: boolean;
}): VisibleBaseDock | null {
  if (!input.enabled || input.keyboardVisible || !input.dock || input.dock.mode === "hidden") {
    return null;
  }
  if (input.dock.mode === "actions") {
    // Search now lives in the top-right header beside More; strip legacy find items from older servers.
    const items = input.dock.items.filter((item) => item.id !== "find");
    return items.length === input.dock.items.length ? input.dock : { ...input.dock, items };
  }
  return input.dock;
}

export function resolveBaseDockIosIcon(item: BaseDockItem): SFSymbol {
  switch (item.id) {
    case "group":
      return item.active ? "list.bullet.circle.fill" : "list.bullet.indent";
    case "sort":
      return item.active ? "arrow.up.arrow.down.circle.fill" : "arrow.up.arrow.down";
    case "find":
      return "magnifyingglass";
    case "filter":
      return item.active ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease";
    case "fields":
      return item.active ? "rectangle.split.3x1.fill" : "rectangle.split.3x1";
    case "select":
      return "checkmark.square";
  }
}

export function resolveBaseDockPillMaxWidth(itemCount: number): number {
  if (itemCount <= 2) return 156;
  if (itemCount === 3) return 208;
  if (itemCount === 4) return 256;
  return 304;
}
