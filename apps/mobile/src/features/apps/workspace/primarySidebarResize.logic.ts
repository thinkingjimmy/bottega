/**
 * [INPUT]: Viewport width, reserved trailing/inspector width, and workspace pane state.
 * [OUTPUT]: Constrained width bounds, resolved sidebar width, and resizability for split sidebars.
 * [POS]: Owns Bottega's Android split-sidebar drag geometry without bloating inherited layout modules.
 * [PROTOCOL]: Update this header when making changes.
 */

const PRIMARY_SIDEBAR_MIN_WIDTH = 280;
const PRIMARY_SIDEBAR_MAX_FRACTION = 0.5;
const DETAIL_PANE_MIN_WIDTH = 320;

export interface PrimarySidebarResizeBounds {
  readonly minWidth: number;
  readonly maxWidth: number;
}

/**
 * Width bounds for a dragged primary sidebar, leaving at least `DETAIL_PANE_MIN_WIDTH` for the
 * detail pane plus any reserved width (an open inspector column or trailing panel gutter).
 */
export function primarySidebarResizeBounds(input: {
  readonly viewportWidth: number;
  readonly reservedWidth?: number;
  readonly minContentWidth?: number;
}): PrimarySidebarResizeBounds {
  const viewportWidth = Number.isFinite(input.viewportWidth) ? Math.max(0, input.viewportWidth) : 0;
  const reservedWidth =
    input.reservedWidth !== undefined && Number.isFinite(input.reservedWidth)
      ? Math.max(0, input.reservedWidth)
      : 0;
  const minContentWidth =
    input.minContentWidth !== undefined && Number.isFinite(input.minContentWidth)
      ? Math.max(0, input.minContentWidth)
      : DETAIL_PANE_MIN_WIDTH;
  const maxWidth = Math.max(
    PRIMARY_SIDEBAR_MIN_WIDTH,
    Math.floor(
      Math.min(
        viewportWidth * PRIMARY_SIDEBAR_MAX_FRACTION,
        viewportWidth - reservedWidth - minContentWidth,
      ),
    ),
  );
  return { minWidth: PRIMARY_SIDEBAR_MIN_WIDTH, maxWidth };
}

/** Constrains a user-resized primary sidebar width inside `primarySidebarResizeBounds`. */
export function constrainPrimarySidebarWidth(input: {
  readonly preferredWidth: number;
  readonly viewportWidth: number;
  readonly reservedWidth?: number;
}): number {
  const { minWidth, maxWidth } = primarySidebarResizeBounds(input);
  const safePreferredWidth = Number.isFinite(input.preferredWidth)
    ? input.preferredWidth
    : minWidth;
  return Math.min(Math.max(Math.round(safePreferredWidth), minWidth), maxWidth);
}

/** Resolves the primary sidebar width while preserving book-posture hinge alignment. */
export function resolvePrimarySidebarWidth(input: {
  readonly listPaneWidth: number | null;
  readonly listPaneGap: number | undefined;
  readonly preferredWidth: number | undefined;
  readonly viewportWidth: number;
  readonly reservedWidth?: number;
}): number | null {
  if (input.listPaneWidth === null) return null;
  if (input.listPaneGap !== undefined || input.preferredWidth === undefined) {
    return input.listPaneWidth;
  }
  return constrainPrimarySidebarWidth({
    preferredWidth: input.preferredWidth,
    viewportWidth: input.viewportWidth,
    reservedWidth: input.reservedWidth,
  });
}

/** Whether the primary sidebar divider can drag on the current split workspace. */
export function isPrimarySidebarResizable(input: {
  readonly enabled: boolean;
  readonly nativeWorkspace?: boolean;
  readonly primarySidebarVisible: boolean;
  readonly primarySidebarFloats: boolean;
  readonly listPaneWidth: number | null;
  readonly listPaneGap: number | undefined;
  readonly viewportWidth: number;
  readonly reservedWidth?: number;
  readonly minContentWidth?: number;
}): boolean {
  if (
    !input.enabled ||
    input.nativeWorkspace ||
    !input.primarySidebarVisible ||
    input.primarySidebarFloats ||
    input.listPaneGap !== undefined ||
    input.listPaneWidth === null
  ) {
    return false;
  }
  const { minWidth, maxWidth } = primarySidebarResizeBounds({
    viewportWidth: input.viewportWidth,
    reservedWidth: input.reservedWidth,
    minContentWidth: input.minContentWidth,
  });
  return maxWidth > minWidth;
}
