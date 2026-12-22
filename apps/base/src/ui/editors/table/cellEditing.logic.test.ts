/**
 * [INPUT]: Base rows with keys, generated fields, and refreshed snapshots.
 * [OUTPUT]: Checks keyboard destinations and unambiguous identity after a key edit.
 * [POS]: Unit tests for the Base table editing decisions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import type { BaseColumn, BaseRow } from "../../../core/model/base-values";
import { editedRowIndex, followCommittedCell, nextEditableCell } from "./cellEditing.logic";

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
function row(id: number, label: string, display: string, recordRevision = "0:0"): BaseRow {
  const identity = { column: "id", storage: "integer", value: id } as const;
  return {
    id: JSON.stringify([identity]),
    key: [identity],
    tableId: "tbl-1",
    recordRevision,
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

it("follows a primary-key edit across a refresh only when the rest of the stored row matches or committed key identifies it", () => {
  const original = row(1, "One", "Original display");
  const committed = row(12, "One", "Updated display", "0:1");
  const cell = { row: original, column: key, index: 0 };
  const saved = { ...cell, savedValue: "12", until: 3 };
  expect(editedRowIndex([row(2, "Other", "Other"), committed], columns, cell, saved)).toBe(1);
  expect(editedRowIndex([row(12, "Other", "Other")], columns, cell, saved)).toBe(-1);
  expect(editedRowIndex([committed, committed], columns, cell, saved)).toBe(-1);

  // With server committed metadata, a pure focus move locates the renamed row even if another column changed concurrently.
  const savedWithCommitted = {
    ...saved,
    committed: {
      key: [{ column: "id", storage: "integer" as const, value: 12 }],
      recordRevision: "0:1",
      cells: { id: { storage: "integer" as const, value: 12 } },
    },
  };
  const concurrentlyUpdated = row(12, "Agent updated", "Updated display", "0:1");
  expect(
    editedRowIndex(
      [row(2, "Other", "Other"), concurrentlyUpdated],
      columns,
      cell,
      savedWithCommitted,
    ),
  ).toBe(1);

  // A replacement record that reuses the committed primary key at a newer revision must NOT be followed.
  const replacementSamePk = row(12, "Replacement", "Replacement", "0:2");
  expect(editedRowIndex([replacementSamePk], columns, cell, savedWithCommitted)).toBe(-1);

  // Composite keys displayed in a different order than SQLite's PK declaration order still match and preserve projection row IDs.
  const regionCol: BaseColumn = {
    ...key,
    id: "region",
    name: "Region",
    type: "text",
    sqlType: "TEXT",
  };
  const numberCol: BaseColumn = { ...key, id: "number", name: "Number" };
  const compositeCols = [regionCol, numberCol, name];
  const openingComposite: BaseRow = {
    id: JSON.stringify([
      { column: "region", storage: "text", value: "A" },
      { column: "number", storage: "integer", value: 1 },
    ]),
    key: [
      { column: "region", storage: "text", value: "A" },
      { column: "number", storage: "integer", value: 1 },
    ],
    tableId: "tbl-comp",
    recordRevision: "0:0",
    values: { region: "A", number: 1, name: "Before" },
    snapshot: [
      { column: "region", storage: "text", value: "A" },
      { column: "number", storage: "integer", value: 1 },
      { column: "name", storage: "text", value: "Before" },
    ],
  };
  const refreshedComposite: BaseRow = {
    ...openingComposite,
    id: JSON.stringify([
      { column: "region", storage: "text", value: "A" },
      { column: "number", storage: "integer", value: 2 },
    ]),
    key: [
      { column: "region", storage: "text", value: "A" },
      { column: "number", storage: "integer", value: 2 },
    ],
    recordRevision: "0:1",
    values: { region: "A", number: 2, name: "Before" },
  };
  const savedReversedKey = {
    row: openingComposite,
    column: numberCol,
    index: 0,
    savedValue: 2,
    until: 2,
    committed: {
      // Server returns PK parts in SQLite declaration order (number, region), reversed from Base display order (region, number).
      key: [
        { column: "number", storage: "integer" as const, value: 2 },
        { column: "region", storage: "text" as const, value: "A" },
      ],
      recordRevision: "0:1",
      cells: { number: { storage: "integer" as const, value: 2 } },
    },
  };
  expect(
    editedRowIndex(
      [refreshedComposite],
      compositeCols,
      { row: openingComposite, column: name, index: 0 },
      savedReversedKey,
    ),
  ).toBe(0);
  const followedComposite = followCommittedCell(
    { row: openingComposite, column: name, index: 0 },
    savedReversedKey,
    [refreshedComposite],
    compositeCols,
  );
  expect(followedComposite.row.id).toBe(refreshedComposite.id);
  expect(followedComposite.row.key).toEqual(refreshedComposite.key);
});

it("syncs key and recordRevision for a queued cross-cell draft without overwriting its original column snapshot", () => {
  const opening = row(2, "User saw this", "Display", "0:0");
  const savedPk = {
    row: opening,
    column: key,
    index: 0,
    savedValue: 9,
    until: 2,
    committed: {
      key: [{ column: "id", storage: "integer" as const, value: 9 }],
      recordRevision: "0:1",
      cells: { id: { storage: "integer" as const, value: 9 } },
    },
  };
  const refreshed = [row(9, "Third party wrote D", "Display", "0:1")];
  const queuedOtherColumn = { row: opening, column: name, index: 0 };
  const followed = followCommittedCell(queuedOtherColumn, savedPk, refreshed, columns);

  expect(followed.row.key).toEqual([{ column: "id", storage: "integer", value: 9 }]);
  expect(followed.row.recordRevision).toBe("0:1");
  expect(followed.row.id).toBe(JSON.stringify([{ column: "id", storage: "integer", value: 9 }]));
  // Target column snapshot MUST stay at what the user saw before the refresh so concurrent third-party edits conflict.
  expect(followed.row.values.name).toBe("User saw this");
  expect(followed.row.snapshot.find((part) => part.column === "name")).toEqual({
    column: "name",
    storage: "text",
    value: "User saw this",
  });

  // A selection captured on a replacement record reusing the old PK (2@0:2) must NEVER redirect onto renamed record 9@0:1.
  const replacementOldPk = row(2, "Replacement record", "Display", "0:2");
  const queuedOnReplacement = { row: replacementOldPk, column: name, index: 1 };
  const untouched = followCommittedCell(queuedOnReplacement, savedPk, refreshed, columns);
  expect(untouched).toBe(queuedOnReplacement);
  expect(untouched.row.key).toEqual([{ column: "id", storage: "integer", value: 2 }]);
  expect(untouched.row.recordRevision).toBe("0:2");
});

it("advances same-cell CAS baseline strictly from committed cells for A->B->C, A->B->A, and third-party D", () => {
  const opening = row(2, "A", "Display", "0:0");
  const savedFirst = {
    row: opening,
    column: name,
    index: 0,
    savedValue: "B",
    until: 2,
    committed: {
      key: [{ column: "id", storage: "integer" as const, value: 2 }],
      recordRevision: "0:0",
      cells: { name: { storage: "text" as const, value: "B" } },
    },
  };
  // Even if a third party wrote "D" before the refresh landed, the same-cell baseline MUST advance to our own committed "B", not "D".
  const refreshedWithThirdParty = [row(2, "D", "Display", "0:0")];
  const queuedSameCell = { row: opening, column: name, index: 0 };
  const followed = followCommittedCell(
    queuedSameCell,
    savedFirst,
    refreshedWithThirdParty,
    columns,
  );

  expect(followed.row.values.name).toBe("B");
  expect(followed.row.snapshot.find((part) => part.column === "name")).toEqual({
    column: "name",
    storage: "text",
    value: "B",
  });
  // So a follow-up edit to "C" or back to "A" is not skipped as a no-op, and expects "B" (conflicting cleanly against "D").
  expect("C" === followed.row.values.name).toBe(false);
  expect("A" === followed.row.values.name).toBe(false);
});
