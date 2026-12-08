/**
 * [INPUT]: Two independently paired browser profiles and a replay thread on each host.
 * [OUTPUT]: Proof that a second computer can open, restore, and send a saved prompt.
 * [POS]: Covers the composer stash across environment connections.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";
import { chromium } from "playwright-core";
import { setPairingTokenOnUrl } from "@t3tools/shared/remote";

import { SECOND_HOME, startSecondServer } from "./second-server.ts";
import { environmentId, makeState, readPairingPath, runPromise, test, WEB } from "./t3.ts";

test(
  "A connected computer can restore and send a stashed prompt",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("source", {
      "notes.txt": "Review notes from the first computer.",
    });
    const sourceThread = await t3.thread({ project, title: "Start here", messages: ["first"] });
    const source = await runPromise(environmentId(app.baseUrl));
    const destination = startSecondServer(app.baseUrl);
    const sender = await chromium.launch();
    try {
      const { host, token } = await destination.ready;
      const second = makeState(SECOND_HOME).state;
      const targetProject = await second.project("destination");
      const thread = await second.thread({
        project: targetProject,
        title: "Continue here",
        messages: ["first"],
      });
      const target = await runPromise(environmentId(host));
      const targetThreadPath = `/${target}/${thread.threadId}`;
      await t3.open(sourceThread);
      const pairingUrl = new URL("/pair", app.baseUrl);
      pairingUrl.searchParams.set("host", host);
      const link = setPairingTokenOnUrl(pairingUrl, token);
      await app.open(link.pathname + link.search + link.hash);
      await screen.getByRole("button", "Add backend").tap();
      // Pairing can return directly to the workspace once the new host is connected.
      const targetThread = screen.getByRole("button", /Continue here, .*destination/);
      await screen.getByRole("button", "Open app").or(targetThread).first().waitFor();
      await app.open(targetThreadPath);
      const composer = screen.getByRole("textbox");
      await composer.waitFor();

      const prompt = "Continue the review on this computer";
      const page = await sender.newPage();
      const pairing = await runPromise(readPairingPath);
      await page.goto(new URL(pairing, app.baseUrl).href);
      await page.waitForURL((url) => url.pathname !== "/pair");
      await page.goto(new URL(`/${source}/${sourceThread.threadId}`, app.baseUrl).href);
      await page.getByRole("textbox").fill(prompt);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/attachments/upload") && r.ok()),
        page
          .locator('[data-chat-composer-form] input[type="file"]')
          .setInputFiles(`${project}/notes.txt`),
      ]);
      await page.getByRole("textbox").press("ControlOrMeta+s");
      const sourceBadge = page.locator("[data-prompt-stash-badge]");
      await sourceBadge.waitFor();

      const badge = screen.getByRole("button", /Stashed prompts: 1/);
      await expect(badge).toBeVisible();
      await app.open(targetThreadPath);
      await badge.tap();
      await app.screenshot("stash-on-second-computer");
      const restore = screen.getByRole("button", /Restore stashed prompt: Continue the review/);
      // Hold the file in this page's upload queue. Reload discards both its bytes and the override.
      await browser.evaluate(() => {
        const send = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.send = function (body) {
          if (body instanceof File && body.name === "notes.txt") {
            document.documentElement.dataset.pausedStashUpload = "true";
            return;
          }
          send.call(this, body);
        };
        return null;
      });
      await restore.tap();
      await browser.locator("html[data-paused-stash-upload]").waitFor({ state: "attached" });
      await app.open(targetThreadPath);
      await expect(badge).toBeVisible();
      await badge.tap();
      await restore.tap();
      await expect(composer).toContainText(prompt);
      await expect(composer).toContainText("notes.txt");
      await composer.press("Enter");
      const sent = browser.locator('[data-message-role="user"]').last();
      await expect(sent).toContainText(prompt);
      // A local echo still says Sending until the destination accepts the message and file.
      await expect(screen.getByText("second fixture turn complete")).toBeVisible();
      await sourceBadge.waitFor({ state: "hidden" });
      await app.open(targetThreadPath);
      await expect(sent).toContainText(prompt);
      await expect(sent).toContainText("notes.txt");
      await expect(badge).not.toBeVisible();
      await app.screenshot("sent-from-second-computer");
    } finally {
      await sender.close();
      await destination.stop();
    }
  },
);
