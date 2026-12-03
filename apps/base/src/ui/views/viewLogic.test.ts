/**
 * [INPUT]: Rows, columns, and view configuration for kanban and grouped table displays.
 * [OUTPUT]: Checks lane tones, card field selection, and grouped row ordering with subtotals.
 * [POS]: The unit test for the pure view logic in kanban/board.ts and table/groupRows.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import type { BaseColumn, BaseRow } from "../../core/model/base-values";
import { cardFields, optionTone } from "./kanban/board.ts";
import { groupRows } from "./table/groupRows.ts";

const column = (overrides: Partial<BaseColumn>): BaseColumn => ({
  id: "col",
  name: "Column",
  type: "text",
  sqlType: "TEXT",
  notNull: false,
  primaryKey: false,
  hidden: false,
  options: [],
  ...overrides,
});

const selectColumn = column({
  id: "status",
  type: "select",
  options: [
    { value: "todo", label: "To do" },
    { value: "doing", label: "Doing" },
    { value: "done", label: "Done" },
  ] as never,
});

const row = (id: string, group?: BaseRow["group"]): BaseRow => ({ id, group }) as never;

it("cycles tones over the options and aliases declared colors", () => {
  expect(optionTone(selectColumn, "todo")).toBe("blue");
  expect(optionTone(selectColumn, "doing")).toBe("amber");
  expect(optionTone(selectColumn, "missing")).toBe("gray");
  const colored = column({
    id: "status",
    type: "select",
    options: [{ value: "todo", label: "To do", color: "Sky" }] as never,
  });
  expect(optionTone(colored, "todo")).toBe("blue");
});

it("keeps the title out of the extras and picks the first attachment as the cover", () => {
  const columns = [
    column({ id: "name", name: "Name" }),
    column({ id: "photo", name: "Photo", type: "attachment" }),
    column({ id: "note", name: "Note" }),
    column({ id: "secret", hidden: true }),
  ];
  const fields = cardFields(columns, "name", "status");
  expect(fields.title?.id).toBe("name");
  expect(fields.cover?.id).toBe("photo");
  expect(fields.extra.map((col) => col.id)).toEqual(["photo", "note"]);
  expect(fields.limit).toBe(4);
});

it("groups rows under declared lanes with the unassigned lane first and a subtotal each", () => {
  const rows = [
    row("r1", { value: "doing", storage: "text", count: 2 }),
    row("r2", { value: "doing", storage: "text", count: 2 }),
    row("r3", { value: null, storage: "null", count: 1 }),
  ];
  const items = groupRows(rows, { ...selectColumn, notNull: true }, false);
  expect(items.map((item) => item.kind)).toEqual([
    "group",
    "row",
    "subtotal",
    "group",
    "subtotal",
    "group",
    "row",
    "row",
    "subtotal",
    "group",
    "subtotal",
  ]);
  const groups = items.filter((item) => item.kind === "group");
  expect(groups[0] && "group" in groups[0] && groups[0].group.storage).toBe("null");
  expect(
    groups.at(-1) &&
      "group" in groups.at(-1)! &&
      (groups.at(-1) as never as { group: { value: string } }).group.value,
  ).toBe("done");
});

it("omits the subtotal of a lane that has more rows than shown", () => {
  const rows = [row("r1", { value: "doing", storage: "text", count: 5 })];
  const items = groupRows(rows, selectColumn, true);
  const doing = items.findIndex(
    (item) => item.kind === "group" && "group" in item && item.group.value === "doing",
  );
  expect(items[doing + 1]?.kind).toBe("row");
  expect(items[doing + 2]?.kind).not.toBe("subtotal");
});
