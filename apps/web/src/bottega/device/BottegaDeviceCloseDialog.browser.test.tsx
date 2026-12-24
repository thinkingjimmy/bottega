/**
 * [INPUT]: BottegaDeviceCloseDialogHost, deviceCloseConfirm, and client settings persistence.
 * [OUTPUT]: Browser tests verifying no Cancel button, remember-choice preference saving, and close decisions.
 * [POS]: Browser tests for apps/web/src/bottega/device/BottegaDeviceCloseDialog.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import "~/index.css";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceSummary } from "@t3tools/contracts/device";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import { BottegaDeviceCloseDialogHost } from "./BottegaDeviceCloseDialog";
import { confirmDeviceTabClose, deviceCloseDialogAtom } from "./deviceCloseConfirm";

const threadRef: ScopedThreadRef = {
  environmentId: EnvironmentId.make("env-1"),
  threadId: ThreadId.make("thread-1"),
};

const runningDevice: DeviceSummary = {
  hostId: "local",
  id: "iphone-17",
  name: "iPhone 17 Pro",
  platform: "ios",
  version: "iOS 26.5",
  booted: true,
  physical: false,
};

function setup() {
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    deviceTabCloseAction: "ask",
  });
  appAtomRegistry.set(deviceCloseDialogAtom, null);
}

it("omits a Cancel button, closes with stop, and saves the remembered preference", async () => {
  setup();
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BottegaDeviceCloseDialogHost threadKey={scopedThreadKey(threadRef)} />
    </RegistryContext.Provider>,
  );

  const pending = confirmDeviceTabClose({
    threadRef,
    targets: [{ device: runningDevice, hostLabel: "This machine" }],
  });

  await expect.element(page.getByText("Close device tab?")).toBeVisible();
  await expect.element(page.getByText("iPhone 17 Pro")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

  await userEvent.click(page.getByRole("checkbox"));
  await userEvent.click(page.getByRole("button", { name: "Close & stop" }));

  await expect(pending).resolves.toBe("stop");
  expect(getClientSettings().deviceTabCloseAction).toBe("stop");
});

it("resolves cancel when dismissed via the top-right close button without altering settings", async () => {
  setup();
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <BottegaDeviceCloseDialogHost threadKey={scopedThreadKey(threadRef)} />
    </RegistryContext.Provider>,
  );

  const pending = confirmDeviceTabClose({
    threadRef,
    targets: [{ device: runningDevice, hostLabel: "This machine" }],
  });

  await expect.element(page.getByText("Close device tab?")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Close" }));

  await expect(pending).resolves.toBe("cancel");
  expect(getClientSettings().deviceTabCloseAction).toBe("ask");
});
