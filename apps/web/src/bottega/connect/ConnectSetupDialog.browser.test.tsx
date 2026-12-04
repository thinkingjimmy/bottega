/**
 * [INPUT]: ConnectSetupDialog and the live relayClientInstallDialog store.
 * [OUTPUT]: Browser tests verifying the configure -> preparing -> confirming -> installing -> done transitions, single-indicator rule, and clean background dismissal.
 * [POS]: Component browser regression suite for Bottega's compact Connect setup dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  finishRelayClientInstall,
  reportRelayClientInstallProgress,
  requestRelayClientInstallConfirmation,
  resetRelayClientInstallDialogForTests,
} from "~/cloud/relayClientInstallDialog";
import { act, render } from "../../../test/render";
import { ConnectSetupDialog, type ConnectSetupDialogProps } from "./ConnectSetupDialog";

function buildProps(overrides: Partial<ConnectSetupDialogProps> = {}): ConnectSetupDialogProps {
  return {
    open: true,
    step: "publish",
    isApplying: false,
    computerName: "Studio Mac",
    accountLabel: "alex@example.com",
    exposeEnvironment: true,
    publishAgentActivity: true,
    requireDeviceApproval: false,
    requireDeviceApprovalLocked: false,
    disabled: false,
    operationError: null,
    tunnelLimit: null,
    onOpenAccountPage: null,
    onExposeEnvironmentChange: vi.fn(),
    onPublishAgentActivityChange: vi.fn(),
    onRequireDeviceApprovalChange: vi.fn(),
    onTurnOn: vi.fn(),
    onDismiss: vi.fn(),
    ...overrides,
  };
}

function resetInstallDialogOnDispose(): Disposable {
  return {
    [Symbol.dispose]: () => {
      resetRelayClientInstallDialogForTests();
    },
  };
}

describe("ConnectSetupDialog", () => {
  it("walks cleanly from configure through preparing, inline confirmation, installing, and ready", async () => {
    using _installDialog = resetInstallDialogOnDispose();
    const onTurnOn = vi.fn();
    const onDismiss = vi.fn();
    const base = buildProps({ onTurnOn, onDismiss });
    await using screen = await render(<ConnectSetupDialog {...base} />);

    // Step 1: Configure
    await expect.element(screen.getByText("Enable Bottega Connect")).toBeVisible();
    await expect
      .element(screen.getByRole("switch", { name: "Allow remote access from other devices" }))
      .toBeVisible();
    await expect.element(screen.getByText("Don't show this again")).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Turn on" }).click();
    expect(onTurnOn).toHaveBeenCalledOnce();

    // Step 2a: Preparing (single spinner, Continue in background, no disabled Enabling button)
    await screen.rerender(<ConnectSetupDialog {...base} step="download" isApplying />);
    await expect.element(screen.getByText("Setting up Bottega Connect")).toBeVisible();
    await expect.element(screen.getByText("Verified alex@example.com")).toBeVisible();
    await expect.element(screen.getByText("Checking local relay helper…")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Continue in background" }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Enabling…" })).not.toBeInTheDocument();

    // Step 2b: Inline download confirmation inside the persistent 3-row checklist
    let confirmPromise!: Promise<boolean>;
    await act(() => {
      confirmPromise = requestRelayClientInstallConfirmation("0.9.4");
    });
    await expect.element(screen.getByText("Install local relay helper")).toBeVisible();
    await expect.element(screen.getByText("Bottega Relay Helper")).toBeVisible();
    await expect.element(screen.getByText("v0.9.4")).toBeVisible();
    await screen.getByRole("button", { name: "Download and continue" }).click();
    expect(await confirmPromise).toBe(true);

    // Step 2c: Installing (single determinate progress bar, no spinner)
    await act(() => {
      reportRelayClientInstallProgress({ type: "progress", stage: "verifying" });
    });
    await expect.element(screen.getByText("Installing relay helper (4 of 7)")).toBeVisible();
    await expect.element(screen.getByRole("progressbar")).toBeVisible();
    await expect.element(screen.getByText("Verifying download · 57%")).toBeVisible();

    await act(() => {
      finishRelayClientInstall();
    });

    // Step 3: Done (completed 3-row checklist + Done button only)
    await screen.rerender(<ConnectSetupDialog {...base} step="devices" isApplying={false} />);
    await expect.element(screen.getByText("Bottega Connect is ready")).toBeVisible();
    await expect.element(screen.getByText("Local relay helper ready")).toBeVisible();
    await expect.element(screen.getByText("Studio Mac is online and reachable")).toBeVisible();
    await screen.getByRole("button", { name: "Done" }).click();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("allows dismissing into the background while setup is applying", async () => {
    using _installDialog = resetInstallDialogOnDispose();
    const onDismiss = vi.fn();
    await using screen = await render(
      <ConnectSetupDialog {...buildProps({ step: "download", isApplying: true, onDismiss })} />,
    );

    await screen.getByRole("button", { name: "Continue in background" }).click();
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
