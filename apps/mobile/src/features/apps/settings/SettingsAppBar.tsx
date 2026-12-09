/**
 * [INPUT]: Cross-platform AppBar props for Settings screens, including modal search triggers and sheet-backed filter menus.
 * [OUTPUT]: Delegates Settings headers to AppBar while rendering modal search triggers, sheet-backed filter triggers, badges, and sheets.
 * [POS]: Pairs with SettingsAppBar.android.tsx so Settings search and filter customization stays outside inherited AppBar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from "react";

import { AppBar } from "../../../components/ui/AppBar";
import type { AppBarProps } from "../../../components/ui/AppBar.types";
import { ScreenHeaderButton } from "../../../components/ui/ScreenHeaderButton";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";

export function SettingsAppBar(props: AppBarProps) {
  const { colors } = useControlTheme();
  const triggerSearch = props.search?.mode === "trigger" ? props.search : undefined;
  const menus = props.menus;
  const nativeMenus = menus?.filter((menu) => !menu.hidden && !menu.onPress);
  const sheetMenus = menus?.filter((menu) => !menu.hidden && menu.onPress !== undefined) ?? [];
  const menuSheets =
    props.embedded || props.sheet
      ? null
      : menus?.map((menu, index) =>
          menu.sheet ? (
            <Fragment key={menu.testID ?? `${menu.title}-${index}`}>{menu.sheet}</Fragment>
          ) : null,
        );

  // NativeHeaderToolbar inspects direct children via Children.forEach and skips Fragments,
  // so pass Settings controls to AppBar.trailing as a keyed array of toolbar items.
  // UIKit lays trailing items out from the trailing edge inward, matching WorkspaceToolbar's search + filter order.
  const trailingItems: ReactNode[] = [];
  if (triggerSearch) {
    trailingItems.push(
      <ScreenHeaderButton
        key={triggerSearch.testID ?? "settings-search-trigger"}
        identifier={triggerSearch.testID}
        accessibilityLabel={triggerSearch.accessibilityLabel ?? triggerSearch.placeholder}
        icon="magnifyingglass"
        onPress={triggerSearch.onOpen}
        separateBackground={sheetMenus.length === 0}
      />,
    );
  }
  for (const menu of sheetMenus) {
    trailingItems.push(
      <ScreenHeaderButton
        key={menu.testID ?? menu.title}
        identifier={menu.testID}
        accessibilityLabel={menu.title}
        icon={typeof menu.icon === "string" ? menu.icon : menu.icon.ios}
        badge={
          NATIVE_LIQUID_GLASS_SUPPORTED && menu.badge
            ? {
                value: menu.badge,
                style: {
                  backgroundColor: colors["--color-primary"],
                  color: colors["--color-primary-foreground"],
                },
              }
            : undefined
        }
        onPress={menu.onPress}
        separateBackground={triggerSearch ? false : (menu.separateBackground ?? true)}
      />,
    );
  }
  if (
    trailingItems.length > 0 &&
    props.trailing !== undefined &&
    props.trailing !== null &&
    props.trailing !== false
  ) {
    Children.forEach(props.trailing, (child, index) => {
      if (child === null || child === undefined || typeof child === "boolean") return;
      trailingItems.push(
        isValidElement(child) && child.key === null
          ? cloneElement(child, { key: `settings-trailing-${index}` })
          : child,
      );
    });
  }
  const trailing = trailingItems.length > 0 ? trailingItems : props.trailing;

  return (
    <>
      <AppBar
        {...props}
        search={triggerSearch ? undefined : props.search}
        menus={nativeMenus}
        trailing={trailing}
      />
      {menuSheets}
    </>
  );
}
