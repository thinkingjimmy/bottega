/**
 * [INPUT]: Split-sidebar, native-column, and full-window layout widths.
 * [OUTPUT]: Coverage verifying split sidebars never receive wide-window horizontal gutters.
 * [POS]: Regression tests for iPad landscape sidebar resizing in HomeScreen.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import { resolveHomeListGutter } from "./homeListGutter";

describe("resolveHomeListGutter", () => {
  it("keeps gutter at 0 for a split sidebar before column metrics arrive on wide iPad landscape", () => {
    expect(
      resolveHomeListGutter({
        sidebarSurface: true,
        hasNativePrimaryColumn: true,
        columnWidth: undefined,
        windowWidth: 1210,
      }),
    ).toBe(0);
  });

  it("keeps gutter at 0 for a split sidebar even if column metrics were wide", () => {
    expect(
      resolveHomeListGutter({
        sidebarSurface: true,
        hasNativePrimaryColumn: true,
        columnWidth: 700,
        windowWidth: 1210,
      }),
    ).toBe(0);
  });

  it("waits for native column metrics before applying wide gutters in a collapsed primary column", () => {
    expect(
      resolveHomeListGutter({
        sidebarSurface: false,
        hasNativePrimaryColumn: true,
        columnWidth: undefined,
        windowWidth: 1210,
      }),
    ).toBe(0);

    expect(
      resolveHomeListGutter({
        sidebarSurface: false,
        hasNativePrimaryColumn: true,
        columnWidth: 834,
        windowWidth: 834,
      }),
    ).toBe(97);
  });

  it("centers wide single-column lists outside native split columns", () => {
    expect(
      resolveHomeListGutter({
        sidebarSurface: false,
        hasNativePrimaryColumn: false,
        columnWidth: undefined,
        windowWidth: 960,
      }),
    ).toBe(160);

    expect(
      resolveHomeListGutter({
        sidebarSurface: false,
        hasNativePrimaryColumn: false,
        columnWidth: undefined,
        windowWidth: 393,
      }),
    ).toBe(0);
  });
});
