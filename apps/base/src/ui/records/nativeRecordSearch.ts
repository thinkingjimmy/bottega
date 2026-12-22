/**
 * [INPUT]: A Base table, queried rows, active search query, page offset, and fallback record-number formatter.
 * [OUTPUT]: Bounded, native-friendly search result items with query-aware secondary previews and concise key metadata.
 * [POS]: Formats Base record search rows for the mobile native search sheet bridge.
 * [PROTOCOL]: Update this header when making changes.
 */

import { maxBaseSearchTextLength, type BaseSearchResultItem } from "@t3tools/contracts/baseRoutes";
import { baseCellText, type BaseRow } from "../../core/model/base-values";
import { columnDisplayName } from "../../core/model/column-labels";
import type { BaseTable } from "../../data/catalog";

function clampText(value: string, maxLength = maxBaseSearchTextLength): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function formatPrimaryKeySummary(table: BaseTable, row: BaseRow): string {
  if (!row.key?.length) return "";
  return clampText(
    row.key.map(({ column, value }) => `${columnDisplayName(table, column)}: ${value}`).join(" · "),
  );
}

function formatPrimaryKeyMeta(row: BaseRow): string {
  if (!row.key?.length) return "";
  if (row.key.length === 1) {
    const field = row.key[0]!;
    if (field.storage === "integer" || field.storage === "real") {
      return clampText(`#${field.value}`, 32);
    }
    const text = String(field.value).trim();
    if (text.length > 0 && text.length <= 24) return text;
  }
  return "";
}

export function formatBaseSearchItems(
  table: BaseTable,
  rows: readonly BaseRow[],
  itemIds: readonly string[],
  query: string,
  offset: number,
  formatRecordNumber: (number: number) => string,
): BaseSearchResultItem[] {
  const titleColumn =
    table.columns.find((col) => !col.hidden && col.type === "text") ??
    table.columns.find((col) => !col.hidden);
  const secondaryColumns = table.columns.filter((col) => !col.hidden && col.id !== titleColumn?.id);
  const needle = query.trim().toLocaleLowerCase();

  return rows.map((row, index) => {
    const keySummary = formatPrimaryKeySummary(table, row);
    const titleText = titleColumn ? baseCellText(titleColumn, row.values[titleColumn.id]) : "";
    const title = clampText(titleText || keySummary || formatRecordNumber(offset + index + 1));
    const rawMeta = formatPrimaryKeyMeta(row);
    const metaKeyColumn = rawMeta && row.key?.length === 1 ? row.key[0]!.column : undefined;

    const candidates: Array<{
      readonly label: string;
      readonly matched: boolean;
      readonly order: number;
    }> = [];
    for (let position = 0; position < secondaryColumns.length; position += 1) {
      const column = secondaryColumns[position]!;
      const valueText = baseCellText(column, row.values[column.id]).replace(/\s+/g, " ").trim();
      if (!valueText) continue;
      const matched =
        needle.length > 0 &&
        (valueText.toLocaleLowerCase().includes(needle) ||
          column.name.toLocaleLowerCase().includes(needle) ||
          column.id.toLocaleLowerCase().includes(needle));
      if (column.id === metaKeyColumn && !matched) continue;
      candidates.push({ label: `${column.name}: ${valueText}`, matched, order: position });
    }
    candidates.sort((a, b) => Number(b.matched) - Number(a.matched) || a.order - b.order);

    const previewSegments = candidates.slice(0, 2).map((entry) => entry.label);
    const subtitleCandidate = previewSegments.length
      ? clampText(previewSegments.join(" · "))
      : keySummary && keySummary !== title
        ? keySummary
        : "";

    const meta =
      rawMeta && rawMeta !== title && (!subtitleCandidate || previewSegments.length > 0)
        ? rawMeta
        : "";

    return {
      id: itemIds[index] ?? clampText(row.id),
      title,
      ...(subtitleCandidate ? { subtitle: subtitleCandidate } : {}),
      ...(meta ? { meta } : {}),
    };
  });
}
