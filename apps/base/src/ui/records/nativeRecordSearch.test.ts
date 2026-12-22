/**
 * [INPUT]: Base table column definitions, sample rows, and search queries.
 * [OUTPUT]: Verifies query-prioritized subtitle previews, primary key metadata, and wire-length clamping.
 * [POS]: Unit tests for Base's native record search result formatting.
 * [PROTOCOL]: Update this header when making changes.
 */

import { maxBaseSearchTextLength } from "@t3tools/contracts/baseRoutes";
import { expect, it } from "vite-plus/test";
import type { BaseRow } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { formatBaseSearchItems } from "./nativeRecordSearch";

const sampleTable: BaseTable = {
  name: "Expenses",
  description: "Monthly expenses",
  rowCount: 2,
  columns: [
    {
      id: "id",
      name: "ID",
      type: "number",
      sqlType: "INTEGER",
      notNull: true,
      primaryKey: true,
      hidden: false,
      options: [],
    },
    {
      id: "title",
      name: "Title",
      type: "text",
      sqlType: "TEXT",
      notNull: true,
      primaryKey: false,
      hidden: false,
      options: [],
    },
    {
      id: "category",
      name: "Category",
      type: "select",
      sqlType: "TEXT",
      notNull: false,
      primaryKey: false,
      hidden: false,
      options: [],
    },
    {
      id: "amount",
      name: "Amount",
      type: "number",
      sqlType: "REAL",
      notNull: false,
      primaryKey: false,
      hidden: false,
      options: [],
    },
    {
      id: "raw_notes",
      name: "Notes",
      type: "text",
      sqlType: "TEXT",
      notNull: false,
      primaryKey: false,
      hidden: false,
      options: [],
    },
  ],
  views: [],
};

it("prioritizes matching secondary fields, attaches concise integer key meta, and clamps long values", () => {
  const rows: BaseRow[] = [
    {
      id: "row-1",
      key: [{ column: "id", storage: "integer", value: 42 }],
      snapshot: [],
      values: {
        id: 42,
        title: "Team dinner",
        category: "Meals",
        amount: 128.5,
        raw_notes: "Reimburse urgent client trip",
      },
    },
    {
      id: "row-2",
      key: [{ column: "id", storage: "integer", value: 43 }],
      snapshot: [],
      values: {
        id: 43,
        title: "X".repeat(250),
        category: null,
        amount: null,
        raw_notes: null,
      },
    },
  ];

  const items = formatBaseSearchItems(
    sampleTable,
    rows,
    ["k:1:0", "k:1:1"],
    "urgent",
    0,
    (n) => `Record #${n}`,
  );
  expect(items[0]).toEqual({
    id: "k:1:0",
    title: "Team dinner",
    subtitle: "Notes: Reimburse urgent client trip · Category: Meals",
    meta: "#42",
  });
  expect(items[1]).toEqual({
    id: "k:1:1",
    title: `${"X".repeat(maxBaseSearchTextLength - 1)}…`,
    subtitle: "ID: 43",
  });

  // Querying by physical column id promotes raw_notes ahead of competing fields while rendering its display name.
  const matchedById = formatBaseSearchItems(
    sampleTable,
    rows.slice(0, 1),
    ["k:1:0"],
    "raw_notes",
    0,
    (n) => `Record #${n}`,
  );
  expect(matchedById[0]).toEqual({
    id: "k:1:0",
    title: "Team dinner",
    subtitle: "Notes: Reimburse urgent client trip · Category: Meals",
    meta: "#42",
  });
});
