/**
 * [INPUT]: Base column metadata, optional saved widths, resize preview state, and mobile layout flag.
 * [OUTPUT]: Mobile-adaptive default column widths and leading-column freeze decisions.
 * [POS]: Pure layout logic shared by TableView and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseColumn } from "../../../core/model/base-values";

export const desktopTableRowHeight = 40;
export const mobileTableRowHeight = 44;
export const maxDesktopFrozenWidth = 240;
export const maxMobileSavedColumnWidth = 220;

export function tableRowHeight(mobile: boolean): number {
  return mobile ? mobileTableRowHeight : desktopTableRowHeight;
}

export function defaultColumnWidth(column: Pick<BaseColumn, "type">, mobile: boolean): number {
  if (!mobile) {
    return column.type === "number" || column.type === "checkbox" ? 112 : 160;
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
): number {
  if (preview?.column === column.id) return preview.width;
  if (savedWidths && Object.hasOwn(savedWidths, column.id)) {
    const saved = savedWidths[column.id]!;
    return mobile ? Math.min(saved, maxMobileSavedColumnWidth) : saved;
  }
  return defaultColumnWidth(column, mobile);
}

export function shouldFreezeFirstColumn(firstWidth: number, mobile: boolean): boolean {
  return !mobile && firstWidth > 0 && firstWidth <= maxDesktopFrozenWidth;
}
