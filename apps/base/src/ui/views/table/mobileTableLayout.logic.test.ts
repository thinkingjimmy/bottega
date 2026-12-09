/**
 * [INPUT]: Base column types, saved widths, resize previews, and desktop vs mobile modes.
 * [OUTPUT]: Checks mobile compact column width defaults, saved-width caps, and freeze suppression.
 * [POS]: Unit test for TableView's pure mobile layout policy.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  defaultColumnWidth,
  desktopTableRowHeight,
  maxMobileSavedColumnWidth,
  mobileTableRowHeight,
  resolveTableColumnWidth,
  shouldFreezeFirstColumn,
  tableRowHeight,
} from "./mobileTableLayout.logic.ts";

it("uses compact column defaults on mobile so key columns fit a phone viewport", () => {
  expect(defaultColumnWidth({ type: "date" }, false)).toBe(160);
  expect(defaultColumnWidth({ type: "number" }, false)).toBe(112);

  const mobileRowWidth =
    defaultColumnWidth({ type: "date" }, true) +
    defaultColumnWidth({ type: "select" }, true) +
    defaultColumnWidth({ type: "text" }, true) +
    defaultColumnWidth({ type: "number" }, true);
  expect(mobileRowWidth).toBeLessThanOrEqual(390);
  expect(defaultColumnWidth({ type: "checkbox" }, true)).toBe(64);
});

it("caps wide desktop saved widths on mobile while honoring live resize previews", () => {
  const column = { id: "notes", type: "text" as const };
  expect(resolveTableColumnWidth(column, { notes: 360 }, null, false)).toBe(360);
  expect(resolveTableColumnWidth(column, { notes: 360 }, null, true)).toBe(
    maxMobileSavedColumnWidth,
  );
  expect(resolveTableColumnWidth(column, { notes: 140 }, null, true)).toBe(140);
  expect(
    resolveTableColumnWidth(column, { notes: 360 }, { column: "notes", width: 260 }, true),
  ).toBe(260);
});

it("disables automatic leading-column freezing on mobile viewports", () => {
  expect(shouldFreezeFirstColumn(160, false)).toBe(true);
  expect(shouldFreezeFirstColumn(260, false)).toBe(false);
  expect(shouldFreezeFirstColumn(104, true)).toBe(false);
  expect(tableRowHeight(false)).toBe(desktopTableRowHeight);
  expect(tableRowHeight(true)).toBe(mobileTableRowHeight);
});
