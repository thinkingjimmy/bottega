/**
 * [INPUT]: Thread subagent flags and settlement override states.
 * [OUTPUT]: Unit coverage for the settled thread composer dock decision.
 * [POS]: Guards settled thread composer visibility across active, settled, and subagent threads.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { shouldShowSettledComposerDock } from "./settledThreadStyle.logic";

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
