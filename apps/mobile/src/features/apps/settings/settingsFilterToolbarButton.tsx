/**
 * [INPUT]: A sheet-backed AppBarMenu for Settings scope filtering, control theme colors, and pill grouping.
 * [OUTPUT]: A direct NativeHeaderToolbar button element (or null when hidden) for iOS Settings headers.
 * [POS]: Shared by SettingsAppBar and WorkspaceToolbar so Settings filter rendering stays outside inherited toolbars.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppBarMenu } from "../../../components/ui/AppBar.types";
import { ScreenHeaderButton } from "../../../components/ui/ScreenHeaderButton";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";

export interface SettingsFilterButtonColors {
  readonly "--color-primary": string;
  readonly "--color-primary-foreground": string;
}

/**
 * Returns a direct ScreenHeaderButton (NativeHeaderToolbar.Button) element because
 * NativeHeaderToolbar inspects direct children via Children.forEach and skips wrapper
 * components and Fragments.
 */
export function createSettingsFilterToolbarButton(
  menu: AppBarMenu,
  options: {
    readonly colors: SettingsFilterButtonColors;
    readonly separateBackground: boolean;
    readonly defaultIdentifier?: string;
    readonly key?: string;
  },
) {
  if (menu.hidden || !menu.onPress) return null;
  return (
    <ScreenHeaderButton
      key={options.key}
      identifier={menu.testID ?? options.defaultIdentifier}
      accessibilityLabel={menu.title}
      icon={typeof menu.icon === "string" ? menu.icon : menu.icon.ios}
      badge={
        NATIVE_LIQUID_GLASS_SUPPORTED && menu.badge
          ? {
              value: menu.badge,
              style: {
                backgroundColor: options.colors["--color-primary"],
                color: options.colors["--color-primary-foreground"],
              },
            }
          : undefined
      }
      onPress={menu.onPress}
      separateBackground={options.separateBackground}
    />
  );
}
