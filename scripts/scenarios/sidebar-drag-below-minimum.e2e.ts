/**
 * [INPUT]: A paired desktop web workspace and real mouse input.
 * [OUTPUT]: Verifies that dragging the sidebar below its minimum closes it and preserves its open width.
 * [POS]: Regression scenario for the main sidebar divider on web and desktop.
 * [PROTOCOL]: Update this header when making changes.
 */
/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "The main sidebar closes below its minimum and reopens at the chosen width",
  WEB,
  async ({ t3, app, browser, screen }) => {
    await t3.project("demo");
    await t3.open();
    await screen.getByRole("button", "Resize Sidebar").waitFor();
    const edge = () =>
      browser.evaluate(() => {
        const rect = document.querySelector('[data-slot="sidebar-rail"]')!.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
    const drag = async (from: { x: number; y: number }, toX: number) => {
      await browser.mouse.move(from.x, from.y);
      await browser.mouse.down();
      await browser.mouse.move(toX, from.y);
      await browser.mouse.up();
    };
    const start = await edge();
    const chosenX = start.x + 64;
    await drag(start, chosenX);
    await drag(await edge(), 180);
    const closedWidth = await browser.evaluate(async () => {
      const gap = document.querySelector('[data-slot="sidebar-gap"]')!;
      await Promise.allSettled(gap.getAnimations().map((animation) => animation.finished));
      return gap.getBoundingClientRect().width;
    });
    await app.screenshot("sidebar-after-release");
    expect(closedWidth).toBe(0);

    const toggle = screen.getByRole("button", "Toggle main sidebar");
    await app.open(new URL(await browser.url()).pathname);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.tap();
    await expect.poll(async () => (await edge()).x).toBe(chosenX);
  },
);
