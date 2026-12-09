/**
 * [INPUT]: Inline inspector host state, sheet state, and browser bar callbacks.
 * [OUTPUT]: Unit test coverage for Bottega's inline inspector browser close routing and control placement.
 * [POS]: Guards inline-column vs compact-sheet regressions without mounting native views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it, vi } from "vite-plus/test";

import { resolveBrowserBarSlots, resolveInlineInspectorClose } from "./inspectorChrome.logic";

const LABELS = { close: "Close browser", back: "Back", maximize: "Maximize page" };

describe("inspectorChrome.logic", () => {
  it("places maximize far left and close far right only in the inline inspector column", () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    const onMaximize = vi.fn();

    const inlineSlots = resolveBrowserBarSlots({
      inInlineInspector: true,
      canGoBack: true,
      onClose,
      onBack,
      onMaximize,
      labels: LABELS,
    });
    expect(inlineSlots.leading.map((button) => button.key)).toEqual(["maximize", "back"]);
    expect(inlineSlots.trailing.map((button) => button.key)).toEqual(["close"]);

    const sheetSlots = resolveBrowserBarSlots({
      inInlineInspector: false,
      canGoBack: true,
      onClose,
      onBack,
      onMaximize,
      labels: LABELS,
    });
    expect(sheetSlots.leading.map((button) => button.key)).toEqual(["close", "back"]);
    expect(sheetSlots.trailing.map((button) => button.key)).toEqual(["maximize"]);

    const fullscreenSlots = resolveBrowserBarSlots({
      inInlineInspector: false,
      canGoBack: false,
      onClose,
      onBack,
      onMaximize: undefined,
      labels: LABELS,
    });
    expect(fullscreenSlots.leading.map((button) => button.key)).toEqual(["close"]);
    expect(fullscreenSlots.trailing.map((button) => button.key)).toEqual([]);
  });

  it("dismisses directly via InspectorCloseContext in the inline column and keeps fallback close in sheets", () => {
    const closeInspector = vi.fn();
    const fallbackClose = vi.fn();

    expect(resolveInlineInspectorClose({ closeInspector, inSheet: false, fallbackClose })).toBe(
      closeInspector,
    );
    expect(resolveInlineInspectorClose({ closeInspector, inSheet: true, fallbackClose })).toBe(
      fallbackClose,
    );
    expect(
      resolveInlineInspectorClose({ closeInspector: null, inSheet: false, fallbackClose }),
    ).toBe(fallbackClose);
  });
});
