/**
 * [INPUT]: A clean Bottega home and the public X release on GitHub.
 * [OUTPUT]: An installation confirmed by the user and reopened from the Apps directory.
 * [POS]: Cross-client install flow up to the web client's Space viewer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";
import { test, WEB } from "./t3.ts";

test("Install X from its GitHub repository link", WEB, async ({ t3, app, browser, screen }) => {
  await t3.project("Reading");
  await t3.open("/apps");
  await screen.getByRole("button", "Install from link").tap();
  await screen.getByLabel("Install link").fill("https://github.com/thinkingjimmy/bottega-x");
  await screen.getByRole("button", "Review install").tap();
  await browser
    .locator('[data-install-confirmation], [data-install-error], [role="dialog"] [role="alert"]')
    .first()
    .waitFor();
  await app.screenshot("review");
  const confirm = screen.getByRole("button", "Install and open");
  await expect(confirm).toBeEnabled();
  await confirm.tap();
  await expect(browser.locator("[data-installed-app-non-desktop]")).toBeVisible();
  await app.screenshot("installed");

  await screen.getByRole("navigation", "Threads").getByRole("link", "Apps", { exact: true }).tap();
  const installed = screen.getByRole("region", "Installed", { exact: true });
  await installed.getByRole("button", "App options for X").tap();
  await expect(screen.getByRole("menuitem", "Open data in Space")).toBeVisible();
  await browser.keyboard.press("Escape");
  await installed.getByRole("link", "Open X").tap();
  await expect(browser.locator("[data-installed-app-non-desktop]")).toBeVisible();
});
