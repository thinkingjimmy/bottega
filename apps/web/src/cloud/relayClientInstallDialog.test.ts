import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  finishRelayClientInstall,
  hostRelayClientInstallInline,
  readRelayClientInstallDialogState,
  readRelayClientInstallHostedInline,
  RelayClientInstallConfirmationConflictError,
  reportRelayClientInstallProgress,
  requestRelayClientInstallConfirmation,
  resetRelayClientInstallDialogForTests,
  respondToRelayClientInstallConfirmation,
} from "./relayClientInstallDialog";

describe("relay client install dialog coordinator", () => {
  beforeEach(() => {
    resetRelayClientInstallDialogForTests();
  });

  it("rejects concurrent confirmation with the active install state", async () => {
    const confirmation = requestRelayClientInstallConfirmation("2026.10.0");
    respondToRelayClientInstallConfirmation(true);
    await expect(confirmation).resolves.toBe(true);
    reportRelayClientInstallProgress({ type: "progress", stage: "downloading" });

    const error = await requestRelayClientInstallConfirmation("2026.11.0").then(
      () => undefined,
      (cause: unknown) => cause,
    );

    expect(error).toBeInstanceOf(RelayClientInstallConfirmationConflictError);
    expect(error).toMatchObject({
      requestedVersion: "2026.11.0",
      activeVersion: "2026.10.0",
      activeDialogStatus: "installing",
      activeInstallStage: "downloading",
    });
    expect(error).not.toHaveProperty("cause");
    expect((error as Error).message).toBe(
      "Cannot confirm relay client installation 2026.11.0; installation 2026.10.0 has dialog status installing.",
    );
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
