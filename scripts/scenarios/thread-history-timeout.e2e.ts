/**
 * [INPUT]: A paginated replay thread whose first history request fails and whose retry finishes after 7 seconds.
 * [OUTPUT]: A check that transport errors hide request details and that a slow >6s history response completes on retry.
 * [POS]: Web scenario for the shared history loader deadline and the timeline retry control.
 * [PROTOCOL]: Update this header when making changes.
 */
/// <reference lib="dom" />
import { CommandId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "A failed history page hides the cursor and finishes a slow retry past 6 seconds",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("notes");
    const thread = await t3.thread({
      project,
      title: "Review notes",
      messages: ["Review note 1"],
    });
    // CLI messages are agent-authored. Ten user turns put the first note outside the opening page.
    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl);
        const threadId = ThreadId.make(thread.threadId);
        for (let index = 2; index <= 11; index++) {
          const messageId = MessageId.make(`note-${index}`);
          const { sequence } = yield* client["orchestration.dispatchCommand"]({
            type: "message.dispatch",
            commandId: CommandId.make(`send-note-${index}`),
            threadId,
            messageId,
            text: `Review note ${index}`,
            createdBy: "user",
            creationSource: "web",
            attachments: [],
            dispatchMode: { type: "start_immediately" },
          });
          yield* client["orchestration.subscribeThread"]({
            threadId,
            afterSequence: sequence,
          }).pipe(
            Stream.filter(
              (item) =>
                item.kind === "event" &&
                item.event.type === "run.updated" &&
                item.event.payload.userMessageId === messageId &&
                item.event.payload.status === "completed",
            ),
            Stream.runHead,
          );
        }
      }).pipe(Effect.scoped),
    );
    await browser.addInitScript(() => {
      const fetch = window.fetch.bind(window);
      let attempt = 0;
      (window as Window & { __historyAttempts?: number }).__historyAttempts = 0;
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (!url.pathname.endsWith("/history") || !url.searchParams.has("cursor")) {
          return fetch(input, init);
        }
        attempt += 1;
        (window as Window & { __historyAttempts?: number }).__historyAttempts = attempt;
        if (attempt === 1) {
          return Promise.resolve(new Response(null, { status: 502 }));
        }
        if (attempt === 2) {
          const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
          return new Promise<Response>((resolve, reject) => {
            const onAbort = () => {
              window.clearTimeout(timer);
              reject(signal?.reason);
            };
            const timer = window.setTimeout(() => {
              signal?.removeEventListener("abort", onAbort);
              fetch(input, init).then(resolve, reject);
            }, 7_000);
            signal?.addEventListener("abort", onAbort, { once: true });
          });
        }
        return fetch(input, init);
      };
    });

    await t3.open(thread);
    await screen.getByText("Review note 11", { exact: true }).waitFor();
    const earlier = screen.getByRole("button", "Load earlier turns", { exact: true });
    await browser.evaluate(() => {
      document.querySelector(".messages-timeline-scroll")!.scrollTo(0, 0);
      return null;
    });
    await earlier.waitFor();
    // Scrolling up may already have fired attempt 1; only click if it did not.
    await browser.evaluate(() => {
      if ((window as Window & { __historyAttempts?: number }).__historyAttempts === 0) {
        document
          .querySelector<HTMLButtonElement>('button[aria-label="Load earlier turns"]')!
          .click();
      }
      return null;
    });
    const status = browser.locator('.chat-content-lane > p[role="status"]');
    await status.waitFor({ timeout: 15_000 });
    await app.screenshot("history-timeout");
    const statusText = await status.textContent();
    expect(statusText).not.toContain("cursor=");
    expect(statusText).not.toContain("http://");

    await earlier.tap();
    await expect(screen.getByText("Review note 1", { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(status).not.toBeVisible();
    await app.screenshot("earlier-turn-loaded");
  },
);
