/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Edit from here reuses the composer at the message and rewinds only when sent",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const project = await t3.project("demo", { "notes.txt": "Draft release notes." });
    await t3.thread({ project, title: "Release notes", messages: ["Draft the notes"] });
    const thread = await t3.thread({ project, title: "Review work", messages: ["Start"] });
    await t3.open(thread);

    const composer = browser.locator("[data-chat-composer-overlay]").getByRole("textbox");
    await composer.pressSequentially("Review @Release");
    await screen.getByRole("option", "Release notes", { exact: false }).tap();
    await expect(composer).toContainText("Release notes");
    await browser
      .locator('[data-chat-composer-form] input[type="file"]')
      .setInputFiles(`${project}/notes.txt`);
    await expect(composer).toContainText("notes.txt");
    await composer.press("Enter");

    const editFromHere = screen.getByRole("button", "Edit from here");
    await expect(editFromHere).toHaveCount(1, { timeout: 60_000 });
    await expect(editFromHere).toBeEnabled({ timeout: 60_000 });
    await composer.pressSequentially("Later context");
    await expect(composer).toContainText("Later context");
    await composer.press("Enter");
    const later = screen.getByText("Later context", { exact: true });
    await expect(later).toBeVisible();
    await expect(editFromHere).toHaveCount(2, { timeout: 60_000 });
    await expect(editFromHere.first()).toBeEnabled({ timeout: 60_000 });
    await composer.pressSequentially("Unsent draft");

    const confirmation = browser.locator("[data-edit-message-confirm]");
    await editFromHere.first().tap();
    await expect(confirmation).toBeVisible();
    await expect(confirmation.getByRole("button")).toHaveCount(3);
    await expect(confirmation.getByRole("button", "Cancel", { exact: true })).toBeEnabled();
    await expect(
      confirmation.getByRole("button", "Revert files too", { exact: true }),
    ).toBeDisabled();
    await expect(composer).toContainText("Unsent draft");
    await browser.locator("[data-edit-message-confirm]:not([data-starting-style])").waitFor();
    const hasShadow = await browser.evaluate(async () => {
      const popup = document.querySelector("[data-edit-message-confirm]");
      if (!popup) throw new Error("The edit confirmation is missing.");
      await Promise.allSettled(popup.getAnimations().map((animation) => animation.finished));
      return [null, "::before"].some(
        (pseudo) => getComputedStyle(popup, pseudo).boxShadow !== "none",
      );
    });
    expect(hasShadow).toBe(false);
    await app.screenshot("edit-confirmation");
    await browser.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);

    const openEditor = async () => {
      await editFromHere.first().tap();
      await expect(screen.getByText("Edit from here?", { exact: true })).toBeVisible();
      await confirmation.getByRole("button", "Revert and keep changes", { exact: true }).tap();
    };
    await openEditor();

    const inlineEditor = browser.locator("[data-inline-message-editor]");
    const editComposer = inlineEditor.getByRole("textbox");
    const editHeader = browser.locator('[data-slot="message-edit-header"]');
    const cancelEdit = editHeader.getByRole("button", "Cancel editing", { exact: true });
    await expect(inlineEditor).toBeVisible();
    await expect(editComposer).toBeFocused();
    await expect(editHeader.getByText("Edit message", { exact: true })).toBeVisible();
    await expect(composer).toBeVisible();
    await expect(composer).toContainText("Unsent draft");
    await expect(editComposer).toContainText("Review");
    await expect(editComposer).toContainText("Release notes");
    await expect(inlineEditor.getByText("notes.txt", { exact: true })).toBeVisible();
    await inlineEditor.getByRole("button", "Add to message", { exact: true }).tap();
    await expect(screen.getByRole("menuitem", "Attach files", { exact: true })).toBeVisible();
    await browser.keyboard.press("Escape");
    await expect(later).toBeVisible();
    await app.screenshot("inline-editor");

    await cancelEdit.tap();
    await expect(inlineEditor).toHaveCount(0);
    await expect(composer).toContainText("Unsent draft");
    await expect(later).toBeVisible();

    await openEditor();
    await editComposer.pressSequentially(" discard this edit");
    await composer.tap();
    await expect(inlineEditor).toHaveCount(0);
    await expect(later).toBeVisible();
    await expect(screen.getByText("discard this edit", { exact: false })).toHaveCount(0);
    await composer.press("End");
    await composer.pressSequentially(" kept");
    await expect(composer).toContainText("Unsent draft kept");
    await app.screenshot("bottom-composer-active");

    await openEditor();
    await expect(editComposer).toBeFocused();
    await composer.focus();
    await expect(inlineEditor).toHaveCount(0);
    await expect(composer).toBeFocused();

    await openEditor();
    await editComposer.pressSequentially(" again");
    await expect(editComposer).toContainText("again");
    await editComposer.press("Enter");
    await expect(inlineEditor).toHaveCount(0, { timeout: 60_000 });
    await expect(later).toHaveCount(0);
    const edited = browser.locator("[data-user-message-body]").filter({ hasText: "again" });
    await expect(edited).toContainText("Review");
    await expect(edited).toContainText("Release notes");
    await expect(screen.getByText("notes.txt", { exact: true })).toBeVisible();
    await expect(composer).toContainText("Unsent draft kept");
    await app.screenshot("edited-message-sent");
  },
);
