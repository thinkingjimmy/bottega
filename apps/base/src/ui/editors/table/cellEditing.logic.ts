/**
 * [INPUT]: Visible table cells, opening snapshots, and server committed metadata from a saved edit.
 * [OUTPUT]: Next editable cell navigation, post-commit row lookup, and committed-only queued edit updates.
 * [POS]: Pure decisions used by the Base table editor.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  BaseColumn,
  BaseRow,
  SqlField,
  SqlRow,
  SqlValue,
} from "../../../core/model/base-values";
import type { CommittedRow } from "../../../data/sdk";

export type Cell = { row: BaseRow; column: BaseColumn; index: number };
type SavedCell = Cell & {
  until?: number;
  savedValue?: SqlValue;
  committed?: CommittedRow | undefined;
};

export function columnReadOnly(cell: Cell) {
  return cell.column.generated || !cell.row.key;
}

function sameKey(
  a: readonly Pick<SqlField, "column" | "storage" | "value">[] | null | undefined,
  b: readonly Pick<SqlField, "column" | "storage" | "value">[] | null | undefined,
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const byColumn = new Map(b.map((part) => [part.column, part]));
  return a.every((part) => {
    const match = byColumn.get(part.column);
    return match !== undefined && match.storage === part.storage && match.value === part.value;
  });
}

function sameIdentity(
  row: BaseRow,
  expectedTableId: string | undefined,
  expectedRevision: string | undefined,
): boolean {
  if (expectedTableId !== undefined && row.tableId !== expectedTableId) return false;
  if (expectedRevision !== undefined && row.recordRevision !== expectedRevision) return false;
  return true;
}

function matchesOwnWrite(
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

function sameOpeningRow(a: BaseRow, b: BaseRow): boolean {
  return a.id === b.id && a.tableId === b.tableId && a.recordRevision === b.recordRevision;
}

export function editedRowIndex(
  rows: readonly BaseRow[],
  columns: readonly BaseColumn[],
  cell: Cell,
  saved: SavedCell | undefined,
) {
  if (saved?.committed && sameOpeningRow(saved.row, cell.row)) {
    const targetKey = saved.committed.key;
    const expectedRevision = saved.committed.recordRevision;
    const expectedTableId = saved.row.tableId ?? cell.row.tableId;
    const matches = (row: BaseRow) =>
      sameKey(row.key, targetKey) && sameIdentity(row, expectedTableId, expectedRevision);
    const index = rows.findIndex(matches);
    return index >= 0 && rows.findLastIndex(matches) === index ? index : -1;
  }
  if (
    saved?.until === undefined ||
    !saved.column.primaryKey ||
    !sameOpeningRow(saved.row, cell.row)
  ) {
    return rows.findIndex(
      (row) =>
        row.id === cell.row.id && sameIdentity(row, cell.row.tableId, cell.row.recordRevision),
    );
  }
  // Only follow a changed primary key when exactly one refreshed row matches the write.
  const matches = (row: BaseRow) =>
    matchesOwnWrite(columns, saved, cell.row, row) &&
    sameIdentity(row, saved.row.tableId ?? cell.row.tableId, undefined);
  const index = rows.findIndex(matches);
  return index >= 0 && rows.findLastIndex(matches) === index ? index : -1;
}

/**
 * Updates a queued draft or waiting picker cell strictly from our own committed write.
 * Cross-cell drafts sync only key + recordRevision (never overwriting the target column snapshot
 * from a background refresh); same-cell sequential submits also advance that column's CAS baseline.
 */
export function followCommittedCell(
  cell: Cell,
  saved: SavedCell | undefined,
  rows: readonly BaseRow[],
  columns: readonly BaseColumn[],
): Cell {
  if (!saved?.committed || !sameOpeningRow(saved.row, cell.row)) return cell;
  const { committed } = saved;
  const isSameCell = cell.column.id === saved.column.id;
  const committedByColumn = new Map(committed.key.map((part) => [part.column, part]));
  // Preserve Base's projection key order so row.id matches rowProjection even when _base_fields reorders composite keys.
  const orderedParts =
    cell.row.key && cell.row.key.every((part) => committedByColumn.has(part.column))
      ? cell.row.key.map((part) => committedByColumn.get(part.column)!)
      : committed.key;
  const nextKey: SqlField[] = orderedParts.map((part) => ({
    column: part.column,
    storage: part.storage,
    value: part.value,
  }));
  const nextId = JSON.stringify(nextKey);
  const committedCol = isSameCell ? committed.cells[saved.column.id] : undefined;
  const nextValues: SqlRow = committedCol
    ? { ...cell.row.values, [saved.column.id]: committedCol.value }
    : cell.row.values;
  const nextSnapshot: readonly SqlField[] = committedCol
    ? cell.row.snapshot.map((part) =>
        part.column === saved.column.id
          ? { column: part.column, storage: committedCol.storage, value: committedCol.value }
          : part,
      )
    : cell.row.snapshot;
  const nextRow: BaseRow = {
    ...cell.row,
    id: nextId,
    key: nextKey,
    recordRevision: committed.recordRevision,
    values: nextValues,
    snapshot: nextSnapshot,
  };
  const index = editedRowIndex(rows, columns, cell, saved);
  return {
    ...cell,
    row: nextRow,
    index: index >= 0 ? index : cell.index,
  };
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
