/**
 * [INPUT]: Split-sidebar state, native column width, and window width.
 * [OUTPUT]: Horizontal centering gutter for the home thread list.
 * [POS]: Prevents wide-window padding from locking LegendList's cross-axis width in split sidebars.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  THREAD_READING_MAX_WIDTH,
  deriveCenteredContentHorizontalPadding,
} from "../../../lib/layout";

export function resolveHomeListGutter(input: {
  readonly sidebarSurface: boolean;
  readonly hasNativePrimaryColumn: boolean;
  readonly columnWidth: number | undefined;
  readonly windowWidth: number;
}): number {
  if (input.sidebarSurface) return 0;
  const viewportWidth = input.hasNativePrimaryColumn
    ? (input.columnWidth ?? 0)
    : (input.columnWidth ?? input.windowWidth);
  return deriveCenteredContentHorizontalPadding({
    viewportWidth,
    maxContentWidth: THREAD_READING_MAX_WIDTH,
    minimumPadding: 0,
  });
}
