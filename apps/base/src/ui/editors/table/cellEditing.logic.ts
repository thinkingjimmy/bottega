/**
 * [INPUT]: Visible table cells and the snapshots of a committed edit.
 * [OUTPUT]: The next editable cell and the identity of a row after a primary-key change.
 * [POS]: Pure decisions used by the Base table editor.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseColumn, BaseRow, SqlValue } from "../../../core/model/base-values";

export type Cell = { row: BaseRow; column: BaseColumn; index: number };
type SavedCell = Cell & { until?: number; savedValue?: SqlValue };

export function columnReadOnly(cell: Cell) {
  return cell.column.generated || !cell.row.key;
}

export function matchesOwnWrite(
  columns: readonly BaseColumn[],
  saved: SavedCell,
  original: BaseRow,
  row: BaseRow,
) {
  const value = typeof saved.savedValue === "boolean" ? Number(saved.savedValue) : saved.savedValue;
  const stored = row.values[saved.column.id];
  if (stored !== value && (stored == null || value == null || String(stored) !== String(value)))
    return false;
  // Only our write and SQLite's computed fields may differ from the opening snapshot.
  return (
    original.snapshot.length === row.snapshot.length &&
    original.snapshot.every((before, index) => {
      const after = row.snapshot[index];
      if (before.column !== after?.column) return false;
      if (before.column === saved.column.id)
        return (before.storage === "blob") === (after.storage === "blob");
      return (
        columns[index]?.generated ||
        (before.storage === after.storage && before.value === after.value)
      );
    })
  );
}

export function editedRowIndex(
  rows: BaseRow[],
  columns: readonly BaseColumn[],
  cell: Cell,
  saved: SavedCell | undefined,
) {
  if (saved?.until === undefined || !saved.column.primaryKey || saved.row.id !== cell.row.id)
    return rows.findIndex(({ id }) => id === cell.row.id);
  // Only follow a changed primary key when exactly one refreshed row matches the write.
  const matches = (row: BaseRow) => matchesOwnWrite(columns, saved, cell.row, row);
  const index = rows.findIndex(matches);
  return index >= 0 && rows.findLastIndex(matches) === index ? index : -1;
}

export function nextEditableCell(
  rows: BaseRow[],
  columns: BaseColumn[],
  cell: Cell,
  direction: number,
) {
  const columnIndex = columns.findIndex(({ id }) => id === cell.column.id);
  const rowIndex = rows.findIndex(({ id }) => id === cell.row.id);
  if (rowIndex < 0 || columnIndex < 0) return;
  for (
    let position = rowIndex * columns.length + columnIndex + direction;
    position >= 0 && position < rows.length * columns.length;
    position += direction
  ) {
    const index = Math.floor(position / columns.length);
    const candidate = { row: rows[index]!, column: columns[position % columns.length]!, index };
    if (!columnReadOnly(candidate)) return candidate;
  }
}
