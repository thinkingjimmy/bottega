/**
 * [INPUT]: Base sidebar row/container geometry for phone screens and split sidebars.
 * [OUTPUT]: Single-axis flush horizontal insets (16pt phone, 14pt sidebar), section paddings, and aligned hairline margins for Route C.
 * [POS]: Centralizes Bottega mobile thread-list alignment outside inherited thread-list modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ViewStyle } from "react-native";

export type MobileSectionTopBreak = "first" | "section" | "compact";

export const PROJECT_FOLDER_ICON_SIZE = 20;
export const PROJECT_FOLDER_SIDEBAR_ICON_SIZE = 16;

// Phone: 4pt container margin + 12pt content padding = 16pt single left/right axis.
const PHONE_ROW_MARGIN = 4;
const PHONE_ROW_PADDING = 12;

// Split sidebar (iPad / Android tablet): 6pt rounded-pill margin + 8pt padding = 14pt single left/right axis.
const SIDEBAR_ROW_MARGIN = 6;
const SIDEBAR_ROW_PADDING = 8;
const SIDEBAR_ROW_PADDING_VERTICAL = 6.5;
const SIDEBAR_ROW_MARGIN_VERTICAL = 1.5;

export const PROJECT_FOLDER_HEADER_STYLE = {
  marginHorizontal: PHONE_ROW_MARGIN,
  paddingHorizontal: PHONE_ROW_PADDING,
  columnGap: 9,
} satisfies ViewStyle;

export const PROJECT_FOLDER_SIDEBAR_HEADER_STYLE = {
  marginHorizontal: SIDEBAR_ROW_MARGIN,
  paddingHorizontal: SIDEBAR_ROW_PADDING,
  columnGap: 7,
} satisfies ViewStyle;

export const THREAD_LIST_SECTION_INSETS = {
  screen: PHONE_ROW_MARGIN + PHONE_ROW_PADDING,
  sidebar: SIDEBAR_ROW_MARGIN + SIDEBAR_ROW_PADDING,
} as const;

export const THREAD_LIST_SECTION_ICON_SLOTS = {
  screen: PROJECT_FOLDER_ICON_SIZE,
  sidebar: PROJECT_FOLDER_SIDEBAR_ICON_SIZE,
} as const;

export const THREAD_LIST_SECTION_COLUMN_GAPS = {
  screen: PROJECT_FOLDER_HEADER_STYLE.columnGap,
  sidebar: PROJECT_FOLDER_SIDEBAR_HEADER_STYLE.columnGap,
} as const;

export function getProjectFolderHeaderPaddingStart(sidebarPane: boolean): number {
  return sidebarPane ? SIDEBAR_ROW_PADDING : PHONE_ROW_PADDING;
}

export const THREAD_LIST_GROUP_INSETS = {
  marginLeft: PHONE_ROW_MARGIN,
  paddingLeft: PHONE_ROW_PADDING,
  sidebarMarginLeft: SIDEBAR_ROW_MARGIN,
  sidebarPaddingLeft: SIDEBAR_ROW_PADDING,
};

export function createThreadListPaneInsets(base: {
  readonly sidebarRowStyle: {
    readonly paddingHorizontal: number;
    readonly paddingVertical: number;
  };
  readonly sidebarContainerStyle: ViewStyle;
}) {
  return {
    screen: {
      swipeContainerStyle: {
        ...base.sidebarContainerStyle,
        marginHorizontal: PHONE_ROW_MARGIN,
        marginVertical: 0,
      } satisfies ViewStyle,
      contentStyle: {
        paddingHorizontal: PHONE_ROW_PADDING,
      } satisfies ViewStyle,
      // Route C: project folder children sit flush on the exact same 16pt axis as standalone/inbox rows.
      projectFolderContentStyle: {
        paddingStart: PHONE_ROW_PADDING,
        paddingEnd: PHONE_ROW_PADDING,
      } satisfies ViewStyle,
    },
    sidebar: {
      swipeContainerStyle: {
        ...base.sidebarContainerStyle,
        marginHorizontal: SIDEBAR_ROW_MARGIN,
        marginVertical: SIDEBAR_ROW_MARGIN_VERTICAL,
      } satisfies ViewStyle,
      contentStyle: {
        paddingStart: SIDEBAR_ROW_PADDING,
        paddingEnd: SIDEBAR_ROW_PADDING,
        paddingVertical: SIDEBAR_ROW_PADDING_VERTICAL,
      } satisfies ViewStyle,
      cardStartPadding: SIDEBAR_ROW_PADDING,
      cardEndPadding: SIDEBAR_ROW_PADDING,
      cardPaddingVertical: SIDEBAR_ROW_PADDING_VERTICAL,
      // Route C: sidebar project folder children sit flush on the exact same 14pt axis as standalone/inbox rows.
      projectFolderContentStyle: {
        paddingStart: SIDEBAR_ROW_PADDING,
        paddingEnd: SIDEBAR_ROW_PADDING,
        paddingVertical: SIDEBAR_ROW_PADDING_VERTICAL,
      } satisfies ViewStyle,
    },
  };
}
