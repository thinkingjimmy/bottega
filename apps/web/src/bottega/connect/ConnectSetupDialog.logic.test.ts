/**
 * [INPUT]: Pure phase and install-progress helpers from ConnectSetupDialog.logic.ts.
 * [OUTPUT]: Unit tests verifying every setup phase transition and install progress calculation.
 * [POS]: Unit test suite for Bottega's compact Connect setup dialog logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import { resolveConnectSetupPhase, resolveInstallStepProgress } from "./ConnectSetupDialog.logic";

describe("ConnectSetupDialog.logic", () => {
  it("maps publish, applying, install confirmation, installation, and completion cleanly", () => {
    expect(
      resolveConnectSetupPhase({ step: "publish", isApplying: false, installStatus: "idle" }),
    ).toBe("configure");

    expect(
      resolveConnectSetupPhase({ step: "publish", isApplying: true, installStatus: "idle" }),
    ).toBe("preparing");

    expect(
      resolveConnectSetupPhase({ step: "download", isApplying: true, installStatus: "idle" }),
    ).toBe("preparing");

    expect(
      resolveConnectSetupPhase({
        step: "download",
        isApplying: true,
        installStatus: "confirming",
      }),
    ).toBe("confirming");

    expect(
      resolveConnectSetupPhase({
        step: "download",
        isApplying: true,
        installStatus: "installing",
      }),
    ).toBe("installing");

    expect(
      resolveConnectSetupPhase({ step: "devices", isApplying: false, installStatus: "idle" }),
    ).toBe("done");
  });

  it("computes bounded step counts and percentages across the 7 install stages", () => {
    const stages = [
      { stage: "checking" as const },
      { stage: "waiting_for_lock" as const },
      { stage: "downloading" as const },
      { stage: "verifying" as const },
      { stage: "installing" as const },
      { stage: "validating" as const },
      { stage: "activating" as const },
    ];

    expect(resolveInstallStepProgress("checking", stages)).toEqual({
      step: 1,
      total: 7,
      percent: 14,
    });
    expect(resolveInstallStepProgress("verifying", stages)).toEqual({
      step: 4,
      total: 7,
      percent: 57,
    });
    expect(resolveInstallStepProgress("activating", stages)).toEqual({
      step: 7,
      total: 7,
      percent: 100,
    });
  });
});
