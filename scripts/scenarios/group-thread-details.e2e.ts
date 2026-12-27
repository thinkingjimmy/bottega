/**
 * [INPUT]: Three grouped conversations from two projects in the multi-column workspace.
 * [OUTPUT]: Checks project identity, details focus and card geometry after a trip to the shelf.
 * [POS]: Regression scenario for thread headers and focus changes within a group.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CommandId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "Each group column shows its project and opens its own thread details",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const design = await t3.thread({
      project: await t3.project("studio"),
      title: "Design review",
      messages: ["Review the layout"],
    });
    const website = await t3.project("website");
    const copy = await t3.thread({
      project: website,
      title: "Page copy",
      messages: ["Review the copy"],
    });
    const notes = await t3.thread({
      project: website,
      title: "Release notes",
      messages: ["Review the notes"],
    });
    const previous = await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl);
        const { threadGroupsEnabled } = yield* client["server.getSettings"]({});
        yield* client["server.updateSettings"]({ patch: { threadGroupsEnabled: true } });
        return threadGroupsEnabled;
      }).pipe(Effect.scoped),
    );
    await using _restore = {
      [Symbol.asyncDispose]: () =>
        runPromise(
          Effect.gen(function* () {
            const client = yield* rpcClient(T3_HOME, app.baseUrl);
            yield* client["server.updateSettings"]({ patch: { threadGroupsEnabled: previous } });
          }).pipe(Effect.scoped),
        ),
    };
    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl);
        for (const { threadId } of [design, copy, notes]) {
          yield* client["orchestration.dispatchCommand"]({
            type: "thread.group.set",
            commandId: CommandId.make(`group-${threadId}`),
            threadId: ThreadId.make(threadId),
            group: { id: "launch-review", name: "Launch" },
          });
        }
      }).pipe(Effect.scoped),
    );
    await browser.setViewport({ width: 1900, height: 840 });
    await t3.open(copy, { desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
    await browser.locator('[data-multi-column-group-chip-mode="aggregate"]').tap();
    await browser.locator(`[data-multi-column-group-chip-row="${notes.threadId}"]`).tap();
    await browser.locator('[data-multi-column-group-chip-mode="single"]').tap();

    const column = (id: string) =>
      `[data-multi-column-card-category="group-thread"][data-multi-column-card$=":${id}"]`;
    const details = (id: string) =>
      browser.locator(
        `[data-workspace-focus-key^="details:"][data-workspace-focus-key$=":${id}"] [data-thread-details-card]`,
      );
    const composer = browser.locator(`${column(design.threadId)} [data-testid="composer-editor"]`);
    const designCard = browser.locator(column(design.threadId));
    const notesCard = browser.locator(column(notes.threadId));
    await composer.focus();
    await app.screenshot("group-headers");
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");
    await expect(designCard.getByRole("navigation", "Thread breadcrumb")).toContainText("studio");
    await expect(notesCard.getByRole("navigation", "Thread breadcrumb")).toContainText("website");
    await expect(
      browser.locator(column(copy.threadId)).getByRole("navigation", "Thread breadcrumb"),
    ).toContainText("website");

    await notesCard.getByRole("button", "Toggle thread details panel").tap();
    await expect(details(notes.threadId)).toBeVisible();
    await browser.keyboard.press("Escape");
    await expect(details(notes.threadId)).toBeHidden();
    await composer.focus();
    await browser.keyboard.press("ControlOrMeta+Shift+B");
    await expect(details(design.threadId)).toBeVisible();
    await expect(details(design.threadId)).toContainText("studio");
    await app.screenshot("group-details");
    await browser.keyboard.press("ControlOrMeta+Shift+B");
    await expect(details(design.threadId)).toBeHidden();

    const original = await notesCard.boundingBox();
    await browser.locator(`${column(notes.threadId)} [data-multi-column-hide-card]`).tap();
    await browser.locator('[data-multi-column-group-chip-mode="single"]').tap();
    await expect(notesCard).toBeVisible();
    await app.screenshot("group-restored-card");
    await expect.poll(() => notesCard.boundingBox()).toEqual(original);

    const copyCard = browser.locator(column(copy.threadId));
    await copyCard.getByRole("button", "Thread actions for Page copy").tap();
    await screen.getByRole("menuitem", "Organize").tap();
    await screen.getByRole("menuitem", "Remove from group").tap();
    await expect(copyCard).toBeHidden();
    await expect(notesCard).toBeVisible();
    await expect(designCard).toBeVisible();
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");
    await browser.reload();
    await expect(notesCard).toBeVisible();
    await expect(designCard).toBeVisible();
    await expect(copyCard).toBeHidden();
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");
    await app.screenshot("group-after-removal");

    await screen.getByRole("button", "Page copy, website").tap();
    await expect(browser).not.toHaveURL(/\/groups\/launch-review$/);
    await browser.locator('[data-sidebar-row="mc-group:launch-review"]').tap();
    await expect(notesCard).toBeVisible();
    await expect(designCard).toBeVisible();
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");
    await expect(
      browser.locator(
        '[data-multi-column-card-category="group-thread"][data-multi-column-focused="true"] [data-testid="composer-editor"]',
      ),
    ).toBeFocused();
    await composer.focus();
    await browser.setViewport({ width: 900, height: 840 });
    await expect(browser).not.toHaveURL(/\/groups\/launch-review$/);
    await expect(screen.getByRole("heading", "Design review")).toBeVisible();
    await browser.setViewport({ width: 1900, height: 840 });
    await expect(notesCard).toBeVisible();
    await expect(designCard).toBeVisible();
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");

    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl);
        yield* client["orchestration.dispatchCommand"]({
          type: "thread.archive",
          commandId: CommandId.make(`archive-${design.threadId}`),
          threadId: ThreadId.make(design.threadId),
        });
      }).pipe(Effect.scoped),
    );
    await expect(designCard).toBeHidden();
    await expect(notesCard).toBeVisible();
    expect(new URL(await browser.url()).pathname).toBe("/groups/launch-review");
  },
);
