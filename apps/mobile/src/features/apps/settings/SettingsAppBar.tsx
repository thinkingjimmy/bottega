/**
 * [INPUT]: Cross-platform AppBar props for Settings screens, including modal search triggers and sheet-backed filter menus.
 * [OUTPUT]: Delegates Settings headers to AppBar while rendering modal search triggers, sheet-backed filter triggers, badges, and sheets.
 * [POS]: Pairs with SettingsAppBar.android.tsx so Settings search and filter customization stays outside inherited AppBar.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useLocale } from "gt-react-native";
import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from "react";

import { AppBar } from "../../../components/ui/AppBar";
import type { AppBarProps } from "../../../components/ui/AppBar.types";
import { ScreenHeaderButton } from "../../../components/ui/ScreenHeaderButton";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { createSettingsFilterToolbarButton } from "./settingsFilterToolbarButton";

export function SettingsAppBar(props: AppBarProps) {
  const locale = useLocale();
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
    const button = createSettingsFilterToolbarButton(menu, {
      colors,
      key: menu.testID ?? menu.title,
      separateBackground: triggerSearch ? false : (menu.separateBackground ?? true),
    });
    if (button) trailingItems.push(button);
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
  // UIKit renders rightBarButtonItems[0] at the trailing edge, so reverse multi-action arrays
  // passed in visual left-to-right order (matching SettingsAppBar.android.tsx).
  const actions =
    props.actions && props.actions.length > 1 ? [...props.actions].reverse() : props.actions;

  const renderTitleContent =
    props.titleContent && !props.embedded && !props.sheet ? () => props.titleContent : undefined;

  return (
    <>
      <AppBar
        {...props}
        actions={actions}
        search={triggerSearch ? undefined : props.search}
        menus={nativeMenus}
        trailing={trailing}
      />
      {renderTitleContent ? (
        <NativeStackScreenOptions
          optionsVersion={[props.optionsVersion, locale]}
          options={{ headerTitle: renderTitleContent }}
        />
      ) : null}
      {menuSheets}
    </>
  );
}
