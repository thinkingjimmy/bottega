/**
 * [INPUT]: A browser opening Sharing & access and a local client connecting to the host.
 * [OUTPUT]: Checks that setup and device management expose the right controls.
 * [POS]: Web scenario for the first connection guide in Settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Sharing shows Advanced after the first connection",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await t3.open("/settings/access#network-access");
    const steps = screen.getByRole("list", "Connection progress");
    const advanced = screen.getByRole("button", "Advanced", { exact: true });
    await browser.locator("#access-onboarding, #access-devices").waitFor();
    // Other scenarios can leave devices on the shared host. Add device opens the same guide.
    const addDevice = screen.getByRole("button", "Add device", { exact: true });
    if (await addDevice.isVisible()) await addDevice.tap();
    await steps.waitFor();
    await app.screenshot("first-connection");
    await expect(advanced).toHaveCount(0);

    await t3.project("sharing");
    await app.open("/settings/access");
    await screen.getByRole("list", "Controlling this computer").waitFor();
    await expect(advanced).toBeVisible();
  },
);
