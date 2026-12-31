/**
 * [INPUT]: Theme border tokens, tab bar spacing, and surface subheader markers.
 * [OUTPUT]: Right-panel frames, shared Multi-column card edges, toolbar alignment, and the hosted page's inner radius.
 * [POS]: Shared frame and toolbar geometry for right-panel tabs and Multi-column cards.
 * [PROTOCOL]: Update this header when making changes.
 */

// The tab bar already provides the space above the frame; inside a Multi-column card the card itself owns the outer border.
export const INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS =
  "mx-2 mb-2 rounded-lg border border-border/80 [[data-multi-column-card]_&]:mx-0 [[data-multi-column-card]_&]:mb-0 [[data-multi-column-card]_&]:rounded-none [[data-multi-column-card]_&]:border-0";

export const INSET_RIGHT_PANEL_FRAME_CLASS = `${INSET_RIGHT_PANEL_CONTENT_FRAME_CLASS} [&_[data-surface-subheader]]:mb-0 [&_[data-surface-subheader]]:h-9 [&_[data-surface-subheader]]:min-h-9 [&_[data-surface-subheader]]:border-b-border/60`;

// Headers indicate focus. Keep the frame flat so shadows cannot overlap in the narrow gutters.
export const MULTI_COLUMN_CARD_FRAME_CLASS = "rounded-xl border border-border/80 surface-grain";

// Aligns surface subheaders (open files, workspace file browser, Diff) to a shared 36px bottom seam on desktop Multi-column cards without affecting narrow sheets.
export const MULTI_COLUMN_CARD_SUBHEADER_CLASS =
  "[&[data-preview-panel-mode=inline]_[data-surface-subheader]]:mb-0 [&[data-preview-panel-mode=inline]_[data-surface-subheader]]:h-9 [&[data-preview-panel-mode=inline]_[data-surface-subheader]]:min-h-9 [&[data-preview-panel-mode=inline]_[data-surface-subheader]]:border-b-border/60";

// Aligns the browser address bar with the shared 36px subheader seam on desktop Multi-column cards without affecting narrow sheets.
export const MULTI_COLUMN_BROWSER_CHROME_CLASS =
  "[[data-multi-column-card][data-preview-panel-mode=inline]_&]:h-9 [[data-multi-column-card][data-preview-panel-mode=inline]_&]:border-b [[data-multi-column-card][data-preview-panel-mode=inline]_&]:border-border/60";

// The hosted page sits inside the 1px stroke of the 8px frame.
export const INSET_RIGHT_PANEL_CONTENT_RADIUS = 7;
