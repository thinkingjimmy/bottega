/**
 * [INPUT]: Active pane role ("screen" or "sidebar") and visibility flag from smart hairline and section-break rules.
 * [OUTPUT]: Whisper-soft theme-adaptive intra-row hairlines and section boundary dividers aligned with Route C's 16pt / 14pt axis.
 * [POS]: Shared separator primitives for ThreadListRow, ThreadListPendingRow, MobileThreadGroupRow, ProjectFolderRow, and RouteCThreadListSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StyleSheet, View } from "react-native";

import { cn } from "../../../lib/cn";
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

/** Crisp, quiet section boundary shown only after content rows or when switching section families. */
export function ThreadSectionDivider(props: { readonly pane?: "screen" | "sidebar" | undefined }) {
  const sidebarPane = props.pane === "sidebar";
  const inset = sidebarPane
    ? THREAD_LIST_SECTION_INSETS.sidebar
    : THREAD_LIST_SECTION_INSETS.screen;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      className={cn(
        sidebarPane ? "mb-1 mt-2.5 bg-drawer-foreground/[0.08]" : "mb-1 mt-3 bg-foreground/[0.08]",
      )}
      style={{
        height: StyleSheet.hairlineWidth,
        marginHorizontal: inset,
      }}
    />
  );
}
