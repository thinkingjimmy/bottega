/**
 * [INPUT]: The mobile theme, sidebar inset, and thread row selection.
 * [OUTPUT]: Thread row surfaces, swipe bounds, and a shared title column for project groups.
 * [POS]: Shares conversation list styling between iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { mSource, msg } from "gt-react-native";
import type { ViewStyle } from "react-native";

import type { MessageResolver } from "../../i18n/messages";
import type { MobileThemeVariables } from "../../lib/mobileTheme";
// bottega: Delegate phone and sidebar thread-list inset alignment to Bottega's workspace module.
import {
  createThreadListPaneInsets,
  THREAD_LIST_GROUP_INSETS,
} from "../apps/workspace/threadListRowInsets";

export { THREAD_LIST_GROUP_INSETS };

// bottega: Route C gives phone cards 44pt+ touch breathing room and enables smart multi-line hairlines.
export const THREAD_LIST_ROW_CONTENT_CLASS_NAME = "min-h-[44px] justify-center py-2.5";
export const PROJECT_FOLDER_ROW_CONTENT_CLASS_NAME = "min-h-[44px] justify-center py-2.5";
export const THREAD_LIST_ROW_DIVIDERS = true;
export const THREAD_LIST_SIDEBAR_ROW_STYLE = {
  borderRadius: 10,
  paddingHorizontal: 9,
  paddingVertical: 7,
} satisfies ViewStyle;
export const THREAD_LIST_SIDEBAR_ROW_CONTAINER_STYLE = {
  borderRadius: THREAD_LIST_SIDEBAR_ROW_STYLE.borderRadius,
  overflow: "hidden",
  marginHorizontal: 8,
  marginVertical: 1,
} satisfies ViewStyle;

// bottega: Precompute aligned phone and sidebar row insets once from the base sidebar geometry.
const THREAD_LIST_PANE_INSETS = createThreadListPaneInsets({
  sidebarRowStyle: THREAD_LIST_SIDEBAR_ROW_STYLE,
  sidebarContainerStyle: THREAD_LIST_SIDEBAR_ROW_CONTAINER_STYLE,
});

/** The group connector's opacity in light mode; dark mode uses 0.2 and 0.4. */
export const THREAD_LIST_GROUP_RAIL_LIGHT_OPACITY = { idle: 0.2, active: 0.4 };

export const selectedThreadRowColors = {
  foregroundClassName: "text-thread-selected-foreground",
  mutedForegroundClassName: "text-thread-selected-foreground-muted",
  iconTintClassName: "accent-thread-selected-foreground",
  mutedIconTintClassName: "accent-thread-selected-foreground-muted",
};

export function getThreadListNewBranchMenuTitle(
  branch: string,
  resolve: MessageResolver = mSource,
) {
  return resolve(msg`New thread on ${{ branch }}`);
}

export function getThreadListRowAppearance(
  theme: MobileThemeVariables,
  sidebarPane: boolean,
  selected: boolean,
) {
  const selectedBackgroundColor = theme["--color-thread-selected"];
  const backgroundColor = theme[sidebarPane ? "--color-drawer" : "--color-screen"];
  const style: ViewStyle = {
    backgroundColor: selected ? selectedBackgroundColor : backgroundColor,
    borderRadius: THREAD_LIST_SIDEBAR_ROW_STYLE.borderRadius,
  };
  // bottega: Read aligned container, content, and folder insets for the active pane.
  const paneInsets = sidebarPane ? THREAD_LIST_PANE_INSETS.sidebar : THREAD_LIST_PANE_INSETS.screen;

  return {
    projectFolderContentStyle: paneInsets.projectFolderContentStyle,
    contentStyle: paneInsets.contentStyle,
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
          ...THREAD_LIST_SIDEBAR_ROW_STYLE,
          // bottega: Scope Route C's 14pt sidebar padding to thread rows without moving Issues/PR sidebars.
          paddingStart: THREAD_LIST_PANE_INSETS.sidebar.cardStartPadding,
          paddingEnd: THREAD_LIST_PANE_INSETS.sidebar.cardEndPadding,
          paddingVertical: THREAD_LIST_PANE_INSETS.sidebar.cardPaddingVertical,
        }
      : style,
    swipeContainerStyle: paneInsets.swipeContainerStyle,
    swipeBackgroundColor: backgroundColor,
    providerIconSurfaceColor: selected ? selectedBackgroundColor : backgroundColor,
  };
}
