/**
 * [INPUT]: Workspace list filter header item configurations and mock press callbacks.
 * [OUTPUT]: Unit test coverage for the fallback iOS sidebar filter button and active-filter icon contract.
 * [POS]: Verifies createWorkspaceListHeaderItems button, active indicator, and empty omission behavior.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";

import { workspaceListFilterIcon } from "./WorkspaceListHeader.types";
import { createWorkspaceListHeaderItems } from "./workspace-list-header-items";

describe("createWorkspaceListHeaderItems", () => {
  it("builds a filter button with the active indicator when onPress is provided", () => {
    const onPress = vi.fn();
    const inactiveItems = createWorkspaceListHeaderItems({
      filter: {
        accessibilityLabel: "Filter threads",
        icon: workspaceListFilterIcon(false),
        title: "Thread list options",
        items: [],
        onPress,
      },
    });

    expect(inactiveItems).toHaveLength(1);
    expect(inactiveItems[0]).toMatchObject({
      type: "button",
      accessibilityLabel: "Filter threads",
      icon: { type: "sfSymbol", name: "line.3.horizontal.decrease" },
    });
    if (inactiveItems[0]?.type === "button") {
      inactiveItems[0].onPress();
    }
    expect(onPress).toHaveBeenCalledTimes(1);

    const activeItems = createWorkspaceListHeaderItems({
      filter: {
        accessibilityLabel: "Filter threads",
        icon: workspaceListFilterIcon(true),
        title: "Thread list options",
        items: [],
        onPress,
      },
    });

    expect(activeItems[0]).toMatchObject({
      type: "button",
      icon: { type: "sfSymbol", name: "line.3.horizontal.decrease.circle.fill" },
    });
  });

  it("omits the filter item when neither onPress nor menu items are available", () => {
    const items = createWorkspaceListHeaderItems({
      filter: {
        accessibilityLabel: "Filter threads",
        icon: workspaceListFilterIcon(false),
        title: "Thread list options",
        items: [],
      },
    });

    expect(items).toEqual([]);
  });

  it("includes a search button before the filter button when search.onPress is provided", () => {
    const onSearch = vi.fn();
    const onFilter = vi.fn();
    const items = createWorkspaceListHeaderItems({
      search: {
        accessibilityLabel: "Search threads",
        onPress: onSearch,
      },
      filter: {
        accessibilityLabel: "Filter threads",
        icon: workspaceListFilterIcon(false),
        title: "Thread list options",
        items: [],
        onPress: onFilter,
      },
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      type: "button",
      accessibilityLabel: "Search threads",
      icon: { type: "sfSymbol", name: "magnifyingglass" },
    });
    if (items[0]?.type === "button") {
      items[0].onPress();
    }
    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});
