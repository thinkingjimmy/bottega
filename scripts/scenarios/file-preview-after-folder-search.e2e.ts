/**
 * [INPUT]: A search result below folders that the Files panel has not listed.
 * [OUTPUT]: A single click previews the file in Columns after search closes.
 * [POS]: Exercises project search, lazy directory reads and file selection together.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Files can preview a child of a folder reached through search",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const project = await t3.project("Library", {
      "books/writer-notes.txt": "Writer",
      "books/drafts/editor-notes.txt": "Editor",
      "books/drafts/illustrations/cover-notes.txt": "Cover artwork",
    });
    const thread = await t3.thread({ project, title: "Book covers", messages: ["Start"] });
    await browser.setViewport({ width: 1600, height: 900 });
    await t3.open(thread);
    await screen.getByRole("button", "Toggle right panel").tap();
    await screen.getByRole("button", "Files F", { exact: true }).tap();
    await screen.getByRole("button", "Search files").tap();
    const search = screen.getByRole("searchbox", "Search Library files");
    await search.fill("notes");
    await screen.getByRole("treeitem", "cover-notes.txt").waitFor();
    await screen.getByRole("treeitem", /illustrations$/).tap();
    await search.fill("README");
    await screen.getByRole("treeitem", "README.md").waitFor();
    await screen.getByRole("button", "Close search").tap();
    await screen.getByRole("option", "cover-notes.txt").tap();

    await app.screenshot("file-preview");
    await expect(screen.getByText("Cover artwork", { exact: true })).toBeVisible();
  },
);
