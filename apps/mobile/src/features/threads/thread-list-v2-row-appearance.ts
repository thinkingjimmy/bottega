/**
 * [INPUT]: The mobile theme, sidebar inset, and thread row selection.
 * [OUTPUT]: Thread row surfaces, padding, and swipe bounds.
 * [POS]: Shares conversation list styling between iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg } from "gt-react-native";
import type { ViewStyle } from "react-native";

import { m, type MessageResolver } from "../../i18n/messages";
import type { MobileThemeVariables } from "../../lib/mobileTheme";
import { THREAD_SIDEBAR_INSET } from "../../lib/designTokens";

export const THREAD_LIST_V2_ROW_CONTENT_CLASS_NAME = "px-3 py-2.5";
export const THREAD_LIST_V2_ROW_DIVIDERS = false;
export const THREAD_LIST_V2_SIDEBAR_ROW_STYLE = {
  borderRadius: 10,
  paddingHorizontal: 9,
  paddingVertical: 7,
} satisfies ViewStyle;
export const THREAD_LIST_V2_SIDEBAR_ROW_CONTAINER_STYLE = {
  borderRadius: THREAD_LIST_V2_SIDEBAR_ROW_STYLE.borderRadius,
  overflow: "hidden",
  marginHorizontal: 8,
  marginVertical: 1,
} satisfies ViewStyle;

// bottega: Leave room around the selection while lining up the icon with the wordmark.
const THREAD_ROW_START_MARGIN = 4;
const threadSidebarContainerStyle = {
  ...THREAD_LIST_V2_SIDEBAR_ROW_CONTAINER_STYLE,
  marginStart: THREAD_ROW_START_MARGIN,
} satisfies ViewStyle;

export const selectedThreadRowColors = {
  foregroundClassName: "text-thread-selected-foreground",
  mutedForegroundClassName: "text-thread-selected-foreground-muted",
  iconTintClassName: "accent-thread-selected-foreground",
  mutedIconTintClassName: "accent-thread-selected-foreground-muted",
};

export function getThreadListV2NewBranchMenuTitle(branch: string, resolve: MessageResolver = m) {
  return resolve(msg("New thread on {branch}", { branch }));
}

export function getThreadListV2RowAppearance(
  theme: MobileThemeVariables,
  sidebarPane: boolean,
  selected: boolean,
) {
  const selectedBackgroundColor = theme["--color-thread-selected"];
  const backgroundColor = theme[sidebarPane ? "--color-drawer" : "--color-screen"];
  const style: ViewStyle = {
    backgroundColor: selected ? selectedBackgroundColor : backgroundColor,
    borderRadius: THREAD_LIST_V2_SIDEBAR_ROW_STYLE.borderRadius,
  };
  const swipeContainerStyle = sidebarPane
    ? threadSidebarContainerStyle
    : THREAD_LIST_V2_SIDEBAR_ROW_CONTAINER_STYLE;

  return {
    className: undefined,
    interactionClassName: sidebarPane ? "bg-thread-hover" : "bg-row-hover",
    interactionOpacity: selected ? 0 : 1,
    foregroundClassName: sidebarPane ? "text-drawer-foreground" : "text-foreground",
    mutedForegroundClassName: sidebarPane
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted",
    tertiaryForegroundClassName: sidebarPane
      ? "text-drawer-foreground-muted"
      : "text-foreground-tertiary",
    mutedIconTintClassName: sidebarPane
      ? "accent-drawer-foreground-muted"
      : "accent-foreground-muted",
    tertiaryIconTintClassName: sidebarPane
      ? "accent-drawer-foreground-muted"
      : "accent-foreground-tertiary",
    style,
    cardStyle: sidebarPane
      ? {
          ...style,
          ...THREAD_LIST_V2_SIDEBAR_ROW_STYLE,
          paddingStart: THREAD_SIDEBAR_INSET - THREAD_ROW_START_MARGIN,
        }
      : style,
    swipeContainerStyle,
    swipeBackgroundColor: backgroundColor,
    providerIconSurfaceColor: selected ? selectedBackgroundColor : backgroundColor,
  };
}
