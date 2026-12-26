/**
 * [INPUT]: Nested AppBar menu items with and without SF Symbol names.
 * [OUTPUT]: Unit tests for compact iOS mail-search filter menu conversion.
 * [POS]: Verifies SF Symbol icons and action states survive recursive submenu conversion.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";
import { toIosMailFilterMenuItems } from "./iosMailFilterMenu.logic";

describe("toIosMailFilterMenuItems", () => {
  it("forwards SF Symbol icons across nested submenus and actions", () => {
    const onSelectMini = vi.fn();
    const onSelectAll = vi.fn();

    const items = toIosMailFilterMenuItems([
      {
        id: "environment",
        title: "Environment",
        icon: "desktopcomputer",
        items: [
          {
            id: "environment:all",
            title: "All environments",
            selected: true,
            onPress: onSelectAll,
          },
          {
            id: "environment:mini",
            title: "Mac mini",
            icon: "macmini",
            selected: false,
            disabled: true,
            onPress: onSelectMini,
          },
        ],
      },
    ]);

    expect(items).toEqual([
      {
        type: "submenu",
        title: "Environment",
        icon: { type: "sfSymbol", name: "desktopcomputer" },
        items: [
          {
            type: "action",
            title: "All environments",
            icon: undefined,
            state: "on",
            disabled: undefined,
            onPress: onSelectAll,
          },
          {
            type: "action",
            title: "Mac mini",
            icon: { type: "sfSymbol", name: "macmini" },
            state: "off",
            disabled: true,
            onPress: onSelectMini,
          },
        ],
      },
    ]);
  });
});
