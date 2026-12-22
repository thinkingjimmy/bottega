/**
 * [INPUT]: Base column metadata, row-height tier, optional saved widths, resize preview state, and viewport dimensions.
 * [OUTPUT]: Four-tier row heights, text clamp lines, zero-regression default widths, rich-media column defaults, and leading-column freeze decisions.
 * [POS]: Pure layout logic shared by TableView, ViewToolbar, MobileActionDock, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseColumn } from "../../../core/model/base-values";
import type { TableRowHeight } from "../../../core/model/views";

export const desktopTableRowHeights: Readonly<Record<TableRowHeight, number>> = {
  compact: 40,
  medium: 72,
  tall: 120,
  extraTall: 180,
};
export const mobileTableRowHeights: Readonly<Record<TableRowHeight, number>> = {
  compact: 44,
  medium: 76,
  tall: 120,
  extraTall: 168,
};
export const desktopTableRowHeight = desktopTableRowHeights.compact;
export const mobileTableRowHeight = mobileTableRowHeights.compact;
export const tableTextClampLines: Readonly<Record<TableRowHeight, number>> = {
  compact: 1,
  medium: 3,
  tall: 5,
  extraTall: 8,
};
export const maxDesktopFrozenWidth = 240;
export const maxMobileSavedColumnWidth = 220;

export type TableColumnLayoutOptions = {
  readonly richMedia?: boolean | undefined;
  readonly viewportWidth?: number | undefined;
};

export function tableRowHeight(mobile: boolean, rowHeight: TableRowHeight = "compact"): number {
  return mobile ? mobileTableRowHeights[rowHeight] : desktopTableRowHeights[rowHeight];
}

export function isRichMediaTableLayout(
  rowHeight: TableRowHeight | undefined,
  visibleColumns: readonly Pick<BaseColumn, "type">[],
): boolean {
  return Boolean(
    rowHeight &&
    rowHeight !== "compact" &&
    visibleColumns.some((column) => column.type === "attachment"),
  );
}

export function defaultColumnWidth(
  column: Pick<BaseColumn, "type">,
  mobile: boolean,
  options?: TableColumnLayoutOptions,
): number {
  const richMedia = Boolean(options?.richMedia);
  if (!mobile) {
    if (richMedia) {
      switch (column.type) {
        case "attachment":
          return 196;
        case "select":
          return 112;
        case "text":
          return 268;
        case "number":
        case "checkbox":
          return 112;
        default:
          return 160;
      }
    }
    return column.type === "number" || column.type === "checkbox" ? 112 : 160;
  }
  if (richMedia) {
    const narrowPhone = options?.viewportWidth !== undefined && options.viewportWidth < 390;
    switch (column.type) {
      case "attachment":
        return narrowPhone ? 108 : 112;
      case "select":
        return narrowPhone ? 84 : 86;
      case "text":
        return narrowPhone ? 176 : 186;
      case "checkbox":
        return 64;
      case "number":
        return 92;
      case "date":
        return 104;
      default:
        return 112;
    }
  }
  switch (column.type) {
    case "checkbox":
      return 64;
    case "select":
      return 80;
    case "number":
      return 92;
    case "date":
      return 104;
    default:
      return 112;
  }
}

export function resolveTableColumnWidth(
  column: Pick<BaseColumn, "id" | "type">,
  savedWidths: Record<string, number> | undefined,
  preview: { column: string; width: number } | null,
  mobile: boolean,
  options?: TableColumnLayoutOptions,
): number {
  if (preview?.column === column.id) return preview.width;
  if (savedWidths && Object.hasOwn(savedWidths, column.id)) {
    const saved = savedWidths[column.id]!;
    return mobile ? Math.min(saved, maxMobileSavedColumnWidth) : saved;
  }
  return defaultColumnWidth(column, mobile, options);
}

export function shouldFreezeFirstColumn(firstWidth: number, mobile: boolean): boolean {
  return !mobile && firstWidth > 0 && firstWidth <= maxDesktopFrozenWidth;
}
