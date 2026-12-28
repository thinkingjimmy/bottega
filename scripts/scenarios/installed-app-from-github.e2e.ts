/**
 * [INPUT]: A clean Bottega home and the public X release on GitHub.
 * [OUTPUT]: An installation from a pasted repository link, confirmed by the user.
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
});
