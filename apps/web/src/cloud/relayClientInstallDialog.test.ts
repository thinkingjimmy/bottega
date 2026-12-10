import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  finishRelayClientInstall,
  hostRelayClientInstallInline,
  readRelayClientInstallDialogState,
  readRelayClientInstallHostedInline,
  requestRelayClientInstallConfirmation,
  resetRelayClientInstallDialogForTests,
  respondToRelayClientInstallConfirmation,
} from "./relayClientInstallDialog";

describe("relay client install dialog coordinator", () => {
  beforeEach(() => {
    resetRelayClientInstallDialogForTests();
  });

  // bottega: An inline host has no close animation to wait for, so the next install must not conflict.
  it("settles straight to idle while an inline host shows the install", async () => {
    const release = hostRelayClientInstallInline();
    expect(readRelayClientInstallHostedInline()).toBe(true);

    const declined = requestRelayClientInstallConfirmation("2026.10.0");
    respondToRelayClientInstallConfirmation(false);
    await expect(declined).resolves.toBe(false);
    expect(readRelayClientInstallDialogState()).toEqual({ status: "idle" });

    const accepted = requestRelayClientInstallConfirmation("2026.10.0");
    respondToRelayClientInstallConfirmation(true);
    await expect(accepted).resolves.toBe(true);
    finishRelayClientInstall();
    expect(readRelayClientInstallDialogState()).toEqual({ status: "idle" });

    release();
    expect(readRelayClientInstallHostedInline()).toBe(false);
  });
});
