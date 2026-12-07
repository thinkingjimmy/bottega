/**
 * [INPUT]: Platform, thread list row variants, sidebar pane flags, and settlement state.
 * [OUTPUT]: Unit coverage for Android settled thread list row and detail composer parity with iOS.
 * [POS]: Guards Android settled threads from falling back to active card rows or live composers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { shouldShowSettledComposerDock, shouldUseSlimThreadRow } from "./settledThreadStyle.logic";

describe("shouldUseSlimThreadRow", () => {
  it("uses slim rows for settled threads on Android even inside the sidebar pane", () => {
    expect(
      shouldUseSlimThreadRow({
        platform: "android",
        variant: "slim",
        sidebarPane: true,
      }),
    ).toBe(true);
    expect(
      shouldUseSlimThreadRow({
        platform: "android",
        variant: "slim",
        sidebarPane: false,
      }),
    ).toBe(true);
  });

  it("keeps active card rows on card layout across both platforms", () => {
    expect(
      shouldUseSlimThreadRow({
        platform: "android",
        variant: "card",
        sidebarPane: true,
      }),
    ).toBe(false);
    expect(
      shouldUseSlimThreadRow({
        platform: "ios",
        variant: "card",
        sidebarPane: false,
      }),
    ).toBe(false);
  });

  it("preserves iOS compact slim rows and iPad sidebar card rows", () => {
    expect(
      shouldUseSlimThreadRow({
        platform: "ios",
        variant: "slim",
        sidebarPane: false,
      }),
    ).toBe(true);
    expect(
      shouldUseSlimThreadRow({
        platform: "ios",
        variant: "slim",
        sidebarPane: true,
      }),
    ).toBe(false);
  });
});

describe("shouldShowSettledComposerDock", () => {
  it("shows the settled status dock for settled non-subagent threads", () => {
    expect(
      shouldShowSettledComposerDock({
        isProviderSubagent: false,
        settledOverride: "settled",
      }),
    ).toBe(true);
  });

  it("keeps editable composer for active threads and provider subagents", () => {
    expect(
      shouldShowSettledComposerDock({
        isProviderSubagent: false,
        settledOverride: "unsettled",
      }),
    ).toBe(false);
    expect(
      shouldShowSettledComposerDock({
        isProviderSubagent: false,
        settledOverride: null,
      }),
    ).toBe(false);
    expect(
      shouldShowSettledComposerDock({
        isProviderSubagent: true,
        settledOverride: "settled",
      }),
    ).toBe(false);
  });
});
