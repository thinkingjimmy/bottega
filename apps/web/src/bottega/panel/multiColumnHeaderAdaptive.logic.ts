/**
 * [INPUT]: Measured card header/container width in CSS pixels and maximize state.
 * [OUTPUT]: Deterministic two-stage 2A header collapse stage ("full" >= 360px, "mid" 280-359px, "narrow" < 280px).
 * [POS]: Shared width-threshold helper used by MultiColumnCardDeck, MultiColumnThreadHeader, and artifact toolbar synchronization.
 * [PROTOCOL]: Update this header when making changes.
 */

const MULTI_COLUMN_HEADER_FULL_MIN_PX = 360;
const MULTI_COLUMN_HEADER_MID_MIN_PX = 280;

export type MultiColumnHeaderStage = "full" | "mid" | "narrow";

/**
 * Classifies a multi-column card's header density from its actual container width:
 * - `"full"` (>= 360px, maximized, or not yet measured): all card tools + `[−] [□] [×]`.
 * - `"mid"` (280-359px): multi-icon card tools fold into one `⋯`, keeping `[−] [□] [×]` direct.
 * - `"narrow"` (< 280px, Scheme 2A): direct `[□]` maximize + one unified `⋯` menu.
 */
export function resolveMultiColumnHeaderStage(
  widthPx: number | null | undefined,
  isMaximized = false,
): MultiColumnHeaderStage {
  if (isMaximized || widthPx == null || !Number.isFinite(widthPx) || widthPx <= 0) {
    return "full";
  }
  if (widthPx >= MULTI_COLUMN_HEADER_FULL_MIN_PX) return "full";
  if (widthPx >= MULTI_COLUMN_HEADER_MID_MIN_PX) return "mid";
  return "narrow";
}
