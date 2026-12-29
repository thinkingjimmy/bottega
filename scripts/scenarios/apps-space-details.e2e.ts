/**
 * [INPUT]: An Apps directory with no published project apps.
 * [OUTPUT]: Verifies that Space opens through its listing and supports a direct sidebar shortcut.
 * [POS]: Web scenario for entering Space from Apps.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect } from "e2e";
import { test, WEB } from "./t3.ts";

test(
  "Space opens through its listing in Apps and directly from the sidebar",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("demo");
    await t3.open("/apps");

    const workspace = screen.getByRole("region", "Workspace");
    await workspace.getByRole("listitem").waitFor();
    await app.screenshot("apps-directory");
    const space = workspace.getByRole("link");
    await expect(space).toHaveCount(1);
    await space.getByText("View details").tap();
    await screen.getByRole("button", "Add to sidebar").tap();
    await app.screenshot("space-details");
    await screen.getByRole("link", "Open", { exact: true }).tap();
    const creations = screen.getByRole("heading", "Recent creations");
    await expect(creations).toBeVisible();

    const shortcuts = screen.getByRole("list", "Apps");
    await screen
      .getByRole("navigation", "Threads")
      .getByRole("link", "Apps", { exact: true })
      .tap();
    await workspace.waitFor();
    await shortcuts.getByRole("link", "Space", { exact: true }).tap();
    await expect(creations).toBeVisible();
  },
);
