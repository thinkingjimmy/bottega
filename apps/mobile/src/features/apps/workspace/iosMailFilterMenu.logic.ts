/**
 * [INPUT]: Shared mobile AppBar menu items for compact iOS mail-search toolbars.
 * [OUTPUT]: react-native-screens mail-search filter menu items with SF Symbol icons preserved.
 * [POS]: Keeps Bottega's SF Symbol forwarding for compact iOS filter menus out of the inherited AppBar file.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { HeaderBarButtonMailSearchToolbarItem } from "react-native-screens";
import type { AppBarMenuItem } from "../../../components/ui/AppBar.types";

type MailMenuItems = NonNullable<HeaderBarButtonMailSearchToolbarItem["filterMenu"]>["items"];

export function toIosMailFilterMenuItems(items: ReadonlyArray<AppBarMenuItem>): MailMenuItems {
  return items.map((item) => {
    const icon = item.icon ? { type: "sfSymbol" as const, name: item.icon } : undefined;
    return "items" in item
      ? {
          type: "submenu",
          title: item.title ?? "",
          icon,
          items: toIosMailFilterMenuItems(item.items),
        }
      : {
          type: "action",
          title: item.title,
          icon,
          state: item.selected ? "on" : "off",
          disabled: item.disabled,
          onPress: item.onPress,
        };
  });
}
