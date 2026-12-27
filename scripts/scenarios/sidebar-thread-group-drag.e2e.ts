/**
 * [INPUT]: Three independent conversations on a server with thread groups enabled.
 * [OUTPUT]: Verifies side-aware sidebar drops, compact previews, column slides and grouping across a reload.
 * [POS]: Web scenario for the boundary between sidebar sorting and column dragging.
 * [PROTOCOL]: Update this header when making changes.
 */
/// <reference lib="dom" />
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB, type T3Thread } from "./t3.ts";

test(
  "Drag threads between the sidebar and a multi-column group",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("launch", { "notes.txt": "Launch checklist" });
    const thread = async (title: string, message: string, prompt = message) => ({
      ...(await t3.thread({ project, title, messages: [message] })),
      prompt,
    });
    const copy = await thread("Landing page copy", "Can you shorten the headline?");
    const notes = await thread(
      "Release notes",
      'See :codex-file-citation{path="notes.txt"}',
      "See notes.txt",
    );
    const review = await thread("Launch review", "What is left before launch?");
    const setGroupsEnabled = (enabled: boolean) =>
      runPromise(
        Effect.gen(function* () {
          const client = yield* rpcClient(T3_HOME, app.baseUrl);
          const { threadGroupsEnabled } = yield* client["server.getSettings"]({});
          yield* client["server.updateSettings"]({ patch: { threadGroupsEnabled: enabled } });
          return threadGroupsEnabled;
        }).pipe(Effect.scoped),
      );
    const previous = await setGroupsEnabled(true);
    await using _restore = {
      [Symbol.asyncDispose]: async () => {
        await setGroupsEnabled(previous);
      },
    };
    await browser.setViewport({ width: 1660, height: 840 });
    await browser.emulateMedia({ reducedMotion: "no-preference" });
    await t3.open(review, {
      desktopWorkspaceLayout: "multi-column",
      topTabBarEnabled: false,
      fileLinkOpenTarget: "panel",
    });

    const row = ({ threadId }: T3Thread) => `[data-sidebar-row$=":${threadId}"]`;
    const column = ({ threadId }: T3Thread) => `[data-thread-group-target$=":${threadId}"]`;
    const grip = ({ threadId }: T3Thread) => `[data-multi-column-drag-handle$=":${threadId}"]`;
    const sidebar = '[data-slot="sidebar"][data-side="left"] [data-slot="sidebar-container"]';
    const transition = browser.locator('[data-multi-column-transitioning="true"]');
    const file = '[data-multi-column-card-category="files"]';
    const card = browser.locator("[data-thread-group-drag-card]");
    const bounds = async (selector: string) => {
      const element = browser.locator(selector);
      await element.waitFor();
      const rect = await element.boundingBox();
      if (!rect) throw new Error(`Missing drag target ${selector}`);
      return rect;
    };
    const center = async (selector: string) => {
      const rect = await bounds(selector);
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    };
    const drag = async (
      from: typeof copy,
      to: string,
      action: "create" | "join" | "remove" | "reorder" | "reference",
      cancel: boolean | "return" = false,
      ...crossed: (typeof copy | string)[]
    ) => {
      await expect(transition).toBeHidden();
      const start = await center(
        action === "remove" || action === "reorder" ? grip(from) : row(from),
      );
      const end = await center(to);
      const grouping = action === "create" || action === "join";
      // The file can move under a stationary pointer when the preview opens another column.
      const right = grouping && (await browser.locator(file).count()) > 0;
      const targetWidth = grouping ? (await bounds(to)).width : 0;
      end.x += targetWidth * (right ? 0.3 : -0.25);
      const source = action === "reorder" ? await bounds(column(from)) : null;
      const neighbors = await Promise.all(
        crossed.map(async (thread) => {
          const selector = typeof thread === "string" ? thread : column(thread);
          return { element: browser.locator(selector), original: await bounds(selector) };
        }),
      );
      let destination: { x: number; width: number } | undefined;
      await browser.mouse.move(start.x, start.y);
      await browser.mouse.down();
      try {
        for (let step = 1; step <= 12; step++) {
          await browser.mouse.move(
            start.x + ((end.x - start.x) * step) / 12,
            start.y + ((end.y - start.y) * step) / 12,
          );
        }
        if (action === "reference") {
          await expect(browser.locator("[data-thread-context-over]")).toBeVisible();
          await expect(browser.locator("[data-thread-group-drop]")).toBeHidden();
          return;
        }
        const preview = browser.locator(`[data-thread-group-drop="${action}"]`);
        await expect(preview).toBeVisible();
        await expect(card).toBeVisible();
        if (action === "create" && cancel) {
          // Reverse a return to the sidebar while the same slot is still open.
          await expect(transition).toBeHidden();
          await browser.mouse.move(start.x, start.y);
          const x = end.x - targetWidth * 0.1;
          await browser.mouse.move(x, end.y);
          await expect
            .poll(async () => Math.abs((await center("[data-thread-group-drag-card]")).x - x))
            .toBeLessThan(2);
        } else if (action === "create" && !right) {
          // Return from the composer before the closing grid has finished expanding.
          await browser.mouse.move(end.x + targetWidth / 2, end.y);
          await expect(transition).toBeHidden();
          const input = await center(`${to} [data-thread-context-drop]`);
          await browser.mouse.move(input.x, input.y);
          await expect(browser.locator("[data-thread-context-over]")).toBeVisible();
          await browser.mouse.move(end.x + targetWidth * 0.15, end.y);
          await expect(preview).toBeVisible();
        }
        if (source) {
          const first = neighbors[0]!.original;
          const last = neighbors.at(-1)!.original;
          const movingRight = source.x < first.x;
          const shift = movingRight
            ? source.x - first.x
            : source.x + source.width - first.x - first.width;
          const checkSlides = async (count: number) => {
            for (const [index, { element, original }] of neighbors.entries()) {
              await expect(element).toBeVisible();
              const x = original.x + (index < count ? shift : 0);
              await expect.poll(() => element.boundingBox()).toEqual({ ...original, x });
            }
            const target = neighbors[count - 1]?.original ?? source;
            const slotX = movingRight ? target.x + target.width - source.width : target.x;
            expect(Math.abs((await preview.boundingBox())!.x - slotX)).toBeLessThan(1);
          };
          await checkSlides(neighbors.length);
          if (cancel === "return") {
            await browser.mouse.move(start.x, start.y);
            await checkSlides(0);
            return;
          }
          if (cancel && neighbors.length > 1) {
            await browser.mouse.move(first.x + first.width / 2, end.y);
            await checkSlides(1);
            const detour = await center(sidebar);
            await browser.mouse.move(detour.x, detour.y);
            await expect(browser.locator('[data-thread-group-drop="remove"]')).toBeVisible();
            await browser.mouse.move(last.x + last.width / 2, end.y);
            await expect(preview).toBeVisible();
            await expect(card).toContainText(from.prompt);
            await checkSlides(neighbors.length);
          }
        }
        if (cancel) {
          await browser.keyboard.press("Escape");
          await expect(preview).toBeHidden();
        } else {
          await expect(card).toContainText(from.prompt);
          if (action === "remove") {
            // The sidebar makes room for the new row under the group.
            const rowCenter = await center(to);
            await browser.mouse.move(rowCenter.x, rowCenter.y);
          }
          await expect(transition).toBeHidden();
          const slot = await preview.boundingBox();
          const lifted = await card.boundingBox();
          if (!slot || !lifted) throw new Error("The drag preview lost its destination");
          destination = slot;
          await app.screenshot(`${action}-preview`);
          if (grouping) {
            const target = await bounds(to);
            if (right) expect(slot.x).toBeGreaterThanOrEqual(target.x + target.width);
            else expect(slot.x + slot.width).toBeLessThanOrEqual(target.x);
          }
          if (action !== "remove") {
            expect(Math.abs(lifted.width - slot.width * (grouping ? 0.7 : 1))).toBeLessThan(2);
            expect(lifted.height).toBeLessThan(slot.height);
          }
          if (action === "remove")
            await expect(browser.locator('[data-slot="tooltip-popup"]')).toBeHidden();
        }
      } finally {
        await browser.mouse.up();
        if (destination) {
          const landing = await browser.evaluate(() => {
            const rect = document
              .querySelector("[data-thread-group-drag-card]")
              ?.getBoundingClientRect();
            return rect ? { x: rect.x, width: rect.width } : null;
          });
          if (landing) {
            expect(Math.abs(landing.width - destination.width)).toBeLessThan(2);
            if (grouping) expect(Math.abs(landing.x - destination.x)).toBeLessThan(2);
          }
        }
        await expect(card).toBeHidden();
      }
      if (cancel) {
        for (const { element, original } of neighbors)
          await expect.poll(() => element.boundingBox()).toEqual(original);
      }
    };

    await drag(copy, column(review), "create", true);
    await expect(browser.locator(row(copy))).toBeVisible();
    await drag(copy, column(review), "create");
    await browser.locator(grip(copy)).waitFor();
    await expect(browser.locator(row(copy))).toBeHidden();
    expect((await center(column(copy))).x).toBeLessThan((await center(column(review))).x);
    const groupUrl = await browser.url();
    await app.screenshot("two-columns");

    await drag(review, grip(copy), "reorder", "return", copy);
    expect((await center(grip(review))).x).toBeGreaterThan((await center(grip(copy))).x);
    await drag(review, grip(copy), "reorder", true, copy);
    expect((await center(grip(review))).x).toBeGreaterThan((await center(grip(copy))).x);
    await drag(review, grip(copy), "reorder", false, copy);
    expect((await center(grip(review))).x).toBeLessThan((await center(grip(copy))).x);
    const divider = await center("[data-multi-column-resize-handle]");
    await browser.mouse.move(divider.x, divider.y);
    await browser.mouse.down();
    await browser.mouse.move(divider.x - 130, divider.y);
    await browser.mouse.up();
    expect((await center("[data-multi-column-resize-handle]")).x).toBeLessThan(divider.x - 100);
    await drag(review, grip(copy), "reorder", false, copy);
    expect((await center(grip(review))).x).toBeGreaterThan((await center(grip(copy))).x);

    await drag(notes, column(review), "join");
    await browser.locator(grip(notes)).waitFor();
    expect((await center(grip(copy))).x).toBeLessThan((await center(grip(notes))).x);
    await drag(review, grip(copy), "reorder", true, notes, copy);
    expect((await center(grip(review))).x).toBeGreaterThan((await center(grip(notes))).x);
    await drag(review, grip(copy), "reorder", false, notes, copy);
    await expect
      .poll(async () => (await center(grip(review))).x < (await center(grip(copy))).x)
      .toBe(true);
    await drag(review, sidebar, "remove", true);
    await expect(browser.locator(column(review))).toBeVisible();
    expect((await center(grip(review))).x).toBeLessThan((await center(grip(notes))).x);
    await drag(review, sidebar, "remove");
    await expect(browser.locator(row(review))).toBeVisible();
    await expect(browser.locator(column(review))).toBeHidden();
    await browser.reload();
    await expect(browser.locator(column(copy))).toBeVisible();
    await expect(browser.locator(column(notes))).toBeVisible();
    await expect(browser.locator(row(review))).toBeVisible();
    expect(await browser.url()).toBe(groupUrl);
    await app.screenshot("after-removal");

    await browser.emulateMedia({ reducedMotion: "reduce" });
    await drag(review, column(notes), "join", true);
    await expect(browser.locator(row(review))).toBeVisible();
    const composer = `${column(copy)} [data-thread-context-drop]`;
    await drag(review, composer, "reference");
    await expect(browser.locator(`${composer} [aria-label="Thread, Launch review"]`)).toBeVisible();
    await expect(browser.locator(row(review))).toBeVisible();
    expect(await browser.url()).toBe(groupUrl);

    const expectDissolved = async (remaining: T3Thread) => {
      await expect(browser.locator(row(copy))).toBeVisible();
      await expect(browser.locator(row(notes))).toBeVisible();
      await expect(browser.locator(column(remaining))).toBeVisible();
      await expect(browser.locator(grip(remaining))).toBeHidden();
      await expect.poll(async () => (await browser.url()).includes("/groups/")).toBe(false);
    };
    await browser.emulateMedia({ reducedMotion: "no-preference" });
    await drag(notes, row(review), "remove");
    await expectDissolved(copy);
    await browser.reload();
    await expectDissolved(copy);
    await app.screenshot("dissolved");

    await drag(notes, column(copy), "create");
    await browser.locator(grip(notes)).waitFor();
    await browser
      .locator(column(copy))
      .getByRole("button", "Thread actions for Landing page copy")
      .tap();
    await screen.getByRole("menuitem", "Organize", { exact: true }).tap();
    await screen.getByRole("menuitem", "Remove from group", { exact: true }).tap();
    await expectDissolved(notes);

    await screen.getByRole("button", /^Agent See/).tap();
    await screen.getByRole("link", /^notes\.txt/).tap();
    await expect(browser.locator(file)).toBeVisible();
    await expect(transition).toBeHidden();
    const handle = await center(`${file} [data-multi-column-drag-handle]`);
    const chat = await center(column(notes));
    await browser.mouse.move(handle.x, handle.y);
    await browser.mouse.down();
    await browser.mouse.move(handle.x - 12, handle.y);
    await browser.mouse.move(chat.x, chat.y);
    await browser.mouse.up();
    await expect(browser.locator("[data-column-drag]")).toBeHidden();
    expect((await center(file)).x).toBeLessThan((await center(column(notes))).x);
    await browser.locator('[data-multi-column-maximize-card="chat"]').click();
    await expect(browser.locator(file)).toBeHidden();
    await drag(copy, column(notes), "create");
    await expect(browser.locator(grip(copy))).toBeVisible();
    expect((await center(file)).x).toBeLessThan((await center(column(notes))).x);
    await browser.reload();
    expect((await center(file)).x).toBeLessThan((await center(column(notes))).x);
    await drag(copy, file, "reorder", false, notes, file);
    expect((await center(column(copy))).x).toBeLessThan((await center(file)).x);
    await drag(review, column(copy), "join");
    await expect(browser.locator(grip(review))).toBeVisible();
    expect((await center(column(copy))).x).toBeLessThan((await center(column(review))).x);
    expect((await center(column(review))).x).toBeLessThan((await center(file)).x);
  },
);
