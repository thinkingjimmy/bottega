/**
 * [INPUT]: Theme border tokens, tab bar spacing, and surface subheader markers.
 * [OUTPUT]: File, Diff, browser, artifact, app, issue, side-chat, and terminal frames and the hosted page's inner radius.
 * [POS]: Shared frame and toolbar geometry for right-panel tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

// The tab bar already provides the space above the frame; inside a Multi-column card the card itself owns the outer border.
export const INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS =
  "mx-2 mb-2 rounded-lg border border-border/80 [[data-multi-column-card]_&]:mx-0 [[data-multi-column-card]_&]:mb-0 [[data-multi-column-card]_&]:rounded-none [[data-multi-column-card]_&]:border-0";

export const INSET_RIGHT_PANEL_FRAME_CLASS = `${INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS} [&_[data-surface-subheader]]:mb-0 [&_[data-surface-subheader]]:h-9 [&_[data-surface-subheader]]:min-h-9 [&_[data-surface-subheader]]:border-b-border/60`;

// The hosted page sits inside the 1px stroke of the 8px frame.
export const INSET_RIGHT_PANEL_CONTENT_RADIUS = 7;
