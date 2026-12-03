/**
 * [INPUT]: Base rows with keys, generated fields, and refreshed snapshots.
 * [OUTPUT]: Checks keyboard destinations and unambiguous identity after a key edit.
 * [POS]: Unit tests for the Base table editing decisions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import type { BaseColumn, BaseRow } from "../../../core/model/base-values";
import { editedRowIndex, nextEditableCell } from "./cellEditing.logic";

const key: BaseColumn = {
  id: "id",
  name: "ID",
  type: "number",
  sqlType: "INTEGER",
  notNull: true,
  primaryKey: true,
  hidden: false,
  options: [],
};
const name: BaseColumn = {
  ...key,
  id: "name",
  name: "Name",
  type: "text",
  sqlType: "TEXT",
  primaryKey: false,
};
const computed = { ...name, id: "display", generated: true };
const columns = [key, name, computed];
function row(id: number, label: string, display: string): BaseRow {
  const identity = { column: "id", storage: "integer", value: id } as const;
  return {
    id: String(id),
    key: [identity],
    values: { id, name: label, display },
    snapshot: [
      identity,
      { column: "name", storage: "text", value: label },
      { column: "display", storage: "text", value: display },
    ],
  };
}

it("skips computed fields and rows without a key when advancing in either direction", () => {
  const first = row(1, "One", "One");
  const last = row(3, "Three", "Three");
  const rows = [first, { ...row(2, "Two", "Two"), key: null }, last];
  expect(nextEditableCell(rows, columns, { row: first, column: name, index: 8 }, 1)).toEqual({
    row: last,
    column: key,
    index: 2,
  });
  expect(nextEditableCell(rows, columns, { row: last, column: key, index: 8 }, -1)).toEqual({
    row: first,
    column: name,
    index: 0,
  });
  expect(
    nextEditableCell(rows, columns, { row: first, column: key, index: 0 }, -1),
  ).toBeUndefined();
});

it("follows a primary-key edit across a refresh only when the rest of the stored row matches", () => {
  const original = row(1, "One", "Original display");
  const committed = row(12, "One", "Updated display");
  const cell = { row: original, column: key, index: 0 };
  const saved = { ...cell, savedValue: "12", until: 3 };
  expect(editedRowIndex([row(2, "Other", "Other"), committed], columns, cell, saved)).toBe(1);
  expect(editedRowIndex([row(12, "Other", "Other")], columns, cell, saved)).toBe(-1);
  expect(editedRowIndex([committed, committed], columns, cell, saved)).toBe(-1);
});
