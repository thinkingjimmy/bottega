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
  isRichMediaTableLayout,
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
  expect(mobileRowWidth).toBe(388);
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

it("applies rich-media column defaults only for non-compact views with a visible attachment column", () => {
  const mediaColumns = [
    { id: "media", type: "attachment" as const },
    { id: "category", type: "select" as const },
    { id: "notes", type: "text" as const },
  ];
  const plainColumns = [
    { id: "date", type: "date" as const },
    { id: "category", type: "select" as const },
    { id: "notes", type: "text" as const },
    { id: "amount", type: "number" as const },
  ];

  expect(isRichMediaTableLayout("compact", mediaColumns)).toBe(false);
  expect(isRichMediaTableLayout(undefined, mediaColumns)).toBe(false);
  expect(isRichMediaTableLayout("tall", plainColumns)).toBe(false);
  expect(isRichMediaTableLayout("medium", mediaColumns)).toBe(true);
  expect(isRichMediaTableLayout("tall", mediaColumns)).toBe(true);
  expect(isRichMediaTableLayout("extraTall", mediaColumns)).toBe(true);

  // Desktop rich-media defaults preserve leading-column freeze when attachment is first (<= 240 px).
  const desktopAttachmentWidth = defaultColumnWidth({ type: "attachment" }, false, {
    richMedia: true,
  });
  expect(shouldFreezeFirstColumn(desktopAttachmentWidth, false)).toBe(true);

  // Phone rich-media defaults keep the first three columns inside 375 px and 390 px viewports without overflow.
  const phone375 = { richMedia: true, viewportWidth: 375 };
  expect(
    defaultColumnWidth({ type: "attachment" }, true, phone375) +
      defaultColumnWidth({ type: "select" }, true, phone375) +
      defaultColumnWidth({ type: "text" }, true, phone375),
  ).toBeLessThanOrEqual(375);

  const phone390 = { richMedia: true, viewportWidth: 390 };
  expect(
    defaultColumnWidth({ type: "attachment" }, true, phone390) +
      defaultColumnWidth({ type: "select" }, true, phone390) +
      defaultColumnWidth({ type: "text" }, true, phone390),
  ).toBeLessThanOrEqual(390);

  // Saved column widths always win over rich-media defaults.
  expect(
    resolveTableColumnWidth({ id: "media", type: "attachment" }, { media: 320 }, null, false, {
      richMedia: true,
    }),
  ).toBe(320);
  expect(
    resolveTableColumnWidth({ id: "notes", type: "text" }, { notes: 140 }, null, true, phone390),
  ).toBe(140);
});
