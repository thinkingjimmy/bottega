/**
 * [INPUT]: Separator inset mode ("icon", "content", or "full") or an explicit pixel inset.
 * [OUTPUT]: An iOS-style inset hairline divider aligned with the leading edge of Settings row text.
 * [POS]: Shared row separator for Settings home, secondary Settings screens, and Connect cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StyleSheet, View } from "react-native";

export type ListRowSeparatorInset = "icon" | "content" | "full";

const INSET_START = {
  /** Aligns with ListRowLayout text beside a size-6 (24px) icon + gap-3 (12px) inside px-4 (16px). */
  icon: 52,
  /** Aligns with row text inside px-4 (16px) when no leading icon column is present. */
  content: 16,
  /** Spans edge-to-edge under full-bleed blocks. */
  full: 0,
} as const satisfies Readonly<Record<ListRowSeparatorInset, number>>;

export function resolveListRowSeparatorInset(hasLeadingIcon: boolean): ListRowSeparatorInset {
  return hasLeadingIcon ? "icon" : "content";
}

export function ListRowSeparator({
  inset = "content",
}: {
  readonly inset?: ListRowSeparatorInset | number;
}) {
  return (
    <View
      pointerEvents="none"
      className="bg-foreground/10"
      style={{
        height: StyleSheet.hairlineWidth,
        marginStart: typeof inset === "number" ? inset : INSET_START[inset],
      }}
    />
  );
}
