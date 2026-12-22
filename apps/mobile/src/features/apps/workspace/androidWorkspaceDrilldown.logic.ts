/**
 * [INPUT]: Active Space drill-down header state and fallback overflow menu accessibility label.
 * [OUTPUT]: Pure Android WorkspaceAppBar drill-down props and menu-action adapter.
 * [POS]: Keeps Android Space drill-down menu adaptation decoupled from native UI imports and inherited AppBar files.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MenuAction } from "@react-native-menu/menu";

import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../../components/ui/menuActionItems";
import type { SpaceDrilldownHeaderState } from "../space/spaceFoldersState";

export interface AndroidWorkspaceDrilldownProps {
  readonly onBack: () => void;
  readonly menu?: {
    readonly accessibilityLabel: string;
    readonly actions: MenuAction[];
    readonly onSelect: (id: string) => void;
  };
}

export function buildAndroidSpaceDrilldownProps(
  drilldown: SpaceDrilldownHeaderState,
  fallbackMenuTitle: string,
): AndroidWorkspaceDrilldownProps {
  const menuItems = drilldown.folderMenuItems;
  return {
    onBack: drilldown.onBack,
    menu:
      menuItems && menuItems.length > 0
        ? {
            accessibilityLabel: drilldown.folderMenuTitle ?? fallbackMenuTitle,
            actions: menuActionsFromAppBarItems(menuItems),
            onSelect: (id) => {
              const action = findAppBarMenuItem(menuItems, id);
              if (action && !action.disabled) action.onPress();
            },
          }
        : undefined,
  };
}
