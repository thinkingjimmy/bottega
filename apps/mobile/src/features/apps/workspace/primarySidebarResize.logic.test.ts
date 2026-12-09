/**
 * [INPUT]: Pure primary-sidebar resize geometry helpers and mobile workspace gutter token.
 * [OUTPUT]: Unit tests for sidebar resize bounds, clamping, hinge lock, and resizability guards.
 * [POS]: Covers Bottega's Android split-sidebar resize rules at the logic layer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";
import {
  constrainPrimarySidebarWidth,
  isPrimarySidebarResizable,
  primarySidebarResizeBounds,
  resolvePrimarySidebarWidth,
} from "./primarySidebarResize.logic";

describe("primarySidebarResize", () => {
  it("clamps preferred sidebar widths to the minimum, half viewport, and remaining detail room", () => {
    expect(constrainPrimarySidebarWidth({ preferredWidth: 460, viewportWidth: 1_280 })).toBe(460);
    expect(constrainPrimarySidebarWidth({ preferredWidth: 100, viewportWidth: 1_280 })).toBe(280);
    expect(constrainPrimarySidebarWidth({ preferredWidth: 1_000, viewportWidth: 1_280 })).toBe(640);
    // Floor fractional dp widths so dragging beside an open inspector never crosses under 320pt.
    expect(
      constrainPrimarySidebarWidth({
        preferredWidth: 1_000,
        viewportWidth: 1_024.6,
        reservedWidth: 410,
      }),
    ).toBe(294);
  });

  it("reserves the trailing panel gutter so narrow Settings splits keep 320pt for the detail card", () => {
    expect(
      primarySidebarResizeBounds({
        viewportWidth: 620,
        reservedWidth: WORKSPACE_PANEL_GUTTER,
      }),
    ).toEqual({ minWidth: 280, maxWidth: 296 });
    expect(
      constrainPrimarySidebarWidth({
        preferredWidth: 300,
        viewportWidth: 620,
        reservedWidth: WORKSPACE_PANEL_GUTTER,
      }),
    ).toBe(296);
    expect(
      primarySidebarResizeBounds({
        viewportWidth: 604,
        reservedWidth: WORKSPACE_PANEL_GUTTER,
      }),
    ).toEqual({ minWidth: 280, maxWidth: 280 });
  });

  it("keeps hinge-aligned sidebars fixed and gates resizability by workspace state", () => {
    expect(
      resolvePrimarySidebarWidth({
        listPaneWidth: 410,
        listPaneGap: 20,
        preferredWidth: 300,
        viewportWidth: 840,
      }),
    ).toBe(410);

    const base = {
      enabled: true,
      nativeWorkspace: false,
      primarySidebarVisible: true,
      primarySidebarFloats: false,
      listPaneWidth: 300,
      listPaneGap: undefined,
      viewportWidth: 900,
      reservedWidth: WORKSPACE_PANEL_GUTTER,
    } as const;
    expect(isPrimarySidebarResizable(base)).toBe(true);
    expect(isPrimarySidebarResizable({ ...base, enabled: false })).toBe(false);
    expect(isPrimarySidebarResizable({ ...base, nativeWorkspace: true })).toBe(false);
    expect(isPrimarySidebarResizable({ ...base, primarySidebarVisible: false })).toBe(false);
    expect(isPrimarySidebarResizable({ ...base, primarySidebarFloats: true })).toBe(false);
    expect(isPrimarySidebarResizable({ ...base, listPaneGap: 20 })).toBe(false);
    expect(isPrimarySidebarResizable({ ...base, viewportWidth: 604 })).toBe(false);
  });
});
