/**
 * [INPUT]: Sidebar inset token and base sidebar row/container geometry.
 * [OUTPUT]: Pane-aligned container, content, group, and project folder insets for phone and sidebar thread lists.
 * [POS]: Centralizes Bottega mobile thread-list alignment outside inherited thread-list modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ViewStyle } from "react-native";

import { THREAD_SIDEBAR_INSET } from "../../../lib/designTokens";

export const PROJECT_FOLDER_ICON_SIZE = 18;
export const PROJECT_FOLDER_HEADER_STYLE = {
  marginHorizontal: 4,
  paddingHorizontal: 10,
  columnGap: 7,
} satisfies ViewStyle;

const THREAD_ROW_START_MARGIN = PROJECT_FOLDER_HEADER_STYLE.marginHorizontal;
const SIDEBAR_START_PADDING = THREAD_SIDEBAR_INSET - THREAD_ROW_START_MARGIN;

export function getProjectFolderHeaderPaddingStart(sidebarPane: boolean): number {
  return sidebarPane ? SIDEBAR_START_PADDING : PROJECT_FOLDER_HEADER_STYLE.paddingHorizontal;
}

export const THREAD_LIST_GROUP_INSETS = {
  marginLeft: THREAD_ROW_START_MARGIN,
  paddingLeft: PROJECT_FOLDER_HEADER_STYLE.paddingHorizontal,
  sidebarMarginLeft: THREAD_ROW_START_MARGIN,
  sidebarPaddingLeft: SIDEBAR_START_PADDING,
};

export function createThreadListPaneInsets(base: {
  readonly sidebarRowStyle: {
    readonly paddingHorizontal: number;
    readonly paddingVertical: number;
  };
  readonly sidebarContainerStyle: ViewStyle;
}) {
  const folderTitleStart = (sidebarPane: boolean) =>
    PROJECT_FOLDER_HEADER_STYLE.marginHorizontal +
    getProjectFolderHeaderPaddingStart(sidebarPane) +
    PROJECT_FOLDER_ICON_SIZE +
    PROJECT_FOLDER_HEADER_STYLE.columnGap;

  return {
    screen: {
      swipeContainerStyle: {
        ...base.sidebarContainerStyle,
        marginHorizontal: THREAD_ROW_START_MARGIN,
      } satisfies ViewStyle,
      contentStyle: {
        paddingHorizontal: PROJECT_FOLDER_HEADER_STYLE.paddingHorizontal,
      } satisfies ViewStyle,
      projectFolderContentStyle: {
        paddingStart: folderTitleStart(false) - THREAD_ROW_START_MARGIN,
        paddingEnd: PROJECT_FOLDER_HEADER_STYLE.paddingHorizontal,
      } satisfies ViewStyle,
    },
    sidebar: {
      swipeContainerStyle: {
        ...base.sidebarContainerStyle,
        marginStart: THREAD_ROW_START_MARGIN,
      } satisfies ViewStyle,
      contentStyle: {
        paddingStart: SIDEBAR_START_PADDING,
        paddingEnd: base.sidebarRowStyle.paddingHorizontal,
        paddingVertical: base.sidebarRowStyle.paddingVertical,
      } satisfies ViewStyle,
      cardStartPadding: SIDEBAR_START_PADDING,
      projectFolderContentStyle: {
        paddingStart: folderTitleStart(true) - THREAD_ROW_START_MARGIN,
        paddingEnd: base.sidebarRowStyle.paddingHorizontal,
      } satisfies ViewStyle,
    },
  };
}
