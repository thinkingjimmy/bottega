/**
 * [INPUT]: A replay thread with more workspace files than the initial Closed list displays.
 * [OUTPUT]: Proof that the oldest file can still be reopened from the expanded list.
 * [POS]: Web scenario for the Multi-column Closed menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "The Closed menu keeps earlier files available beyond the first twenty",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const names = Array.from(
      { length: 21 },
      (_, i) => `scene-${String(i + 1).padStart(2, "0")}.txt`,
    );
    const project = await t3.project(
      "Storyboard",
      Object.fromEntries(names.map((name) => [name, `Notes for ${name}`])),
    );
    const thread = await t3.thread({ project, title: "Review scenes", messages: ["Start"] });
    await browser.emulateMedia({ reducedMotion: "reduce" });
    await t3.open(thread, { desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
    await screen.getByText("fixture turn complete", { exact: false }).waitFor();
    const card = browser.locator('[data-multi-column-card-category="files"]');
    for (const name of names) {
      await browser.keyboard.press("ControlOrMeta+p");
      await screen.getByRole("option", name, { exact: false }).tap();
      await browser
        .locator('[data-multi-column-card-category="files"] [data-multi-column-close-card]')
        .tap();
      await card.waitFor({ state: "hidden" });
    }
    await browser.reload();
    await browser.locator("[data-multi-column-closed-trigger]").tap();
    const first = screen.getByRole("button", "scene-01.txt", { exact: true });
    const rows = browser.locator("[data-multi-column-closed-tool]");
    await expect(browser.locator("[data-multi-column-closed-count]")).toHaveText("21");
    await expect(rows).toHaveCount(20);
    await expect(first).not.toBeVisible();
    await browser.evaluate(async () => {
      const popup = document.querySelector("[data-multi-column-closed-popover]")!;
      await Promise.allSettled(popup.getAnimations().map((animation) => animation.finished));
      return null;
    });
    await app.screenshot("recent-files");
    await screen.getByRole("button", "Show all", { exact: true }).tap();
    await expect(rows).toHaveCount(21);
    await screen.getByRole("button", "Show less", { exact: true }).tap();
    await expect(rows).toHaveCount(20);
    await screen.getByRole("button", "Show all", { exact: true }).tap();
    await first.waitFor();
    await app.screenshot("all-files");
    await first.tap();
    await card.waitFor();
    await app.screenshot("reopened-file");
    await expect(browser.locator("[data-multi-column-closed-count]")).toHaveText("20");
  },
);
