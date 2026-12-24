/**
 * [INPUT]: An isolated replay thread and a delivered snooze letter.
 * [OUTPUT]: Checks a private postcard through a resize, a reply, time inspection and a cold reopen.
 * [POS]: Web scenario for the delivery and receipt timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import { CommandId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "A reply stamps the delivered postcard and reopening the thread folds it",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo");
    const thread = await t3.thread({
      project,
      title: "Search previews",
      messages: ["Save both previews"],
    });
    const threadId = ThreadId.make(thread.threadId);
    const snoozeNote = "Check whether long titles fit on small phones. Then try ⌘K on desktop.";
    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        yield* client["orchestration.dispatchCommand"]({
          type: "thread.snooze",
          threadId,
          commandId: CommandId.make(`snooze-${threadId}`),
          snoozedUntil: INDEFINITE_SNOOZE_UNTIL,
          snoozeNote,
        });
        yield* client["orchestration.dispatchCommand"]({
          type: "thread.unsnooze",
          threadId,
          commandId: CommandId.make(`wake-${threadId}`),
          reason: "user",
        });
      }).pipe(Effect.scoped),
    );
    await browser.setViewport({ width: 1250, height: 1120 });
    await t3.open(thread);
    await screen.getByRole("button", "Got it").waitFor();
    await app.screenshot("wide");
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByRole("button", "Got it").waitFor();
    await app.screenshot("delivered");
    const composer = screen.getByRole("textbox");
    await composer.fill("Let’s check mobile first.");
    await composer.press("Enter");
    await screen.getByText("second fixture turn complete", { exact: false }).waitFor();
    await app.screenshot("received");
    await expect(screen.getByText(snoozeNote)).toBeVisible();
    await expect(screen.getByRole("button", "Collapse note")).toBeVisible();
    await screen.getByRole("button", "View mailing and delivery times").tap();
    await screen.getByText("Received", { exact: true }).waitFor();
    await browser.locator('[data-slot="popover-popup"]:not([data-starting-style])').waitFor();
    await browser.evaluate(async () => {
      const popup = document.querySelector('[data-slot="popover-popup"]');
      await Promise.allSettled(popup?.getAnimations().map((animation) => animation.finished) ?? []);
      return null;
    });
    await app.screenshot("delivery-times");
    await browser.reload();
    const folded = screen.getByRole("button", "Expand note");
    await folded.waitFor();
    await app.screenshot("reopened");
    await folded.tap();
    await expect(screen.getByText(snoozeNote)).toBeVisible();
  },
);
