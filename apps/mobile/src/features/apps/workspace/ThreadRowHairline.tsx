/**
 * [INPUT]: Active pane role ("screen" or "sidebar") and visibility flag from smart hairline layout rules.
 * [OUTPUT]: A whisper-soft theme-adaptive hairline aligned with Route C's single 16pt (phone) / 14pt (sidebar) text axis.
 * [POS]: Shared intra-section multi-line separator for ThreadListRow, ThreadListPendingRow, and MobileThreadGroupRow.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StyleSheet, View } from "react-native";

import { THREAD_LIST_SECTION_INSETS } from "./threadListRowInsets";

export function ThreadRowHairline(props: {
  readonly pane?: "screen" | "sidebar" | undefined;
  readonly visible: boolean;
}) {
  if (!props.visible) return null;
  const sidebarPane = props.pane === "sidebar";
  const inset = sidebarPane
    ? THREAD_LIST_SECTION_INSETS.sidebar
    : THREAD_LIST_SECTION_INSETS.screen;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      className={sidebarPane ? "bg-drawer-foreground/[0.06]" : "bg-foreground/[0.06]"}
      style={{
        height: StyleSheet.hairlineWidth,
        marginHorizontal: inset,
      }}
    />
  );
}
