/**
 * [INPUT]: A replayed reply and a local provider fixture with inline questions enabled.
 * [OUTPUT]: A selection, an expanding draft and a conversation reopened from its comment button.
 * [POS]: Web scenario for the inline question composer.
 * [PROTOCOL]: Update this header when making changes.
 */
/// <reference lib="dom" />
import { CommandId, ThreadId, TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "A multiline question reopens by its comment and stays there across follow-ups",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("Reading");
    const thread = await t3.thread({
      project,
      title: "Review changes",
      messages: ["Explain the changes"],
    });
    // Replay supplies the reply. Only the local, non-running fixture supports inline questions.
    await runPromise(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        const instanceId = ProviderInstanceId.make("scenario-inline");
        yield* client["server.updateSettings"]({
          patch: {},
          providerInstanceMutation: {
            operation: "upsert",
            instanceId,
            instance: {
              driver: ProviderDriverKind.make("codex"),
              enabled: true,
              displayName: "Reading fixture",
              config: {
                setupMode: "existing",
                binaryPath: path.join(T3_HOME, "bin/no-model"),
                homePath: path.join(T3_HOME, "reading"),
              },
            },
          },
        });
        yield* client["orchestration.dispatchCommand"]({
          type: "thread.model-selection.set",
          commandId: CommandId.make("inline-" + thread.threadId),
          threadId: ThreadId.make(thread.threadId),
          modelSelection: { instanceId, model: TrimmedNonEmptyString.make("default") },
        });
      }).pipe(Effect.scoped),
    );
    await browser.setViewport({ width: 1360, height: 890 });
    await t3.open(thread);
    await expect(browser.locator('[data-testid="composer-editor"]')).toBeFocused();
    await screen.getByRole("button", "Dismiss Reading fixture notice").tap();
    await browser.locator("[data-assistant-citation-source] p").waitFor();
    const rect = await browser.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector("[data-assistant-citation-source] p")!);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, y: top + height / 2 };
    });
    await browser.mouse.move(rect.left + 1, rect.y);
    await browser.mouse.down();
    await browser.mouse.move(rect.right - 1, rect.y);
    await browser.mouse.up();
    await screen.getByRole("button", "Ask an inline question").tap();
    const composer = browser.locator('[data-testid="inline-question-overlay"] textarea');
    await composer.waitFor();
    const height = () =>
      browser.evaluate(
        () =>
          document.querySelector('[data-testid="inline-question-overlay"] textarea')!.clientHeight,
      );
    const initial = await height();
    await app.screenshot("shortcuts");
    await composer.fill(
      "What would happen if two changes arrive at the same time?\nHow can we check that both are saved?",
    );
    await app.screenshot("draft");
    expect(await height()).toBeGreaterThan(initial);
    await browser.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await browser.setViewport({ width: 390, height: 844 });
    await composer.fill(
      "What happens when the document is edited in two places at once?\nCould you also explain how I can preview the result before saving the whole document?",
    );
    await app.screenshot("narrow");
    const send = await browser.evaluate(() => {
      const button = document.querySelector(
        '[data-testid="inline-question-overlay"] button[aria-label="Send"]',
      )!;
      return button.getBoundingClientRect().right <= innerWidth;
    });
    expect(send).toBe(true);
    await composer.fill("Why?");
    expect(await height()).toBe(initial);
    await browser.setViewport({ width: 1360, height: 890 });
    await browser.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await browser.keyboard.press("Enter");
    await expect(composer).toBeHidden();
    const marker = browser.locator('[data-testid="inline-question-edge-pill"]');
    await marker.waitFor();
    await marker.tap();
    await expect(composer).toBeFocused();
    await expect(
      browser.locator('[data-testid="inline-question-overlay"] [role="log"]'),
    ).toBeVisible();
    await expect(
      browser.locator('[data-testid="inline-question-overlay"] [role="alert"]'),
    ).toBeVisible();
    await app.screenshot("conversation");
    const position = () =>
      browser.evaluate(() => {
        const popup = document.querySelector<HTMLElement>(
          '[data-testid="inline-question-overlay"]',
        )!;
        const marker = document
          .querySelector('[data-testid="inline-question-edge-pill"]')!
          .getBoundingClientRect();
        const box = popup.getBoundingClientRect();
        return {
          side: popup.dataset.placement ?? "",
          right: box.right,
          markerRight: marker.right,
          top: box.top,
          left: box.left,
        };
      });
    const before = await position();
    expect(Math.abs(before.right - before.markerRight)).toBeLessThan(1);
    await composer.fill("Does it still work?\nWhat about a busy writer?\nWhat happens next?");
    await app.screenshot("follow-up");
    const after = await position();
    expect(after.side).toBe(before.side);
    expect(after.right).toBe(before.right);
    expect(after.top).toBe(before.top);
    await browser.keyboard.press("Enter");
    await expect(
      browser.locator('[data-testid="inline-question-overlay"] [data-inline-answer]'),
    ).toHaveCount(2);
    await expect(composer).toBeFocused();
    const next = await position();
    expect(next.top).toBe(before.top);
    expect(next.right).toBe(before.right);
    await browser.setViewport({ width: 2740, height: 890 });
    await expect(browser.locator('[data-testid="inline-question-overlay"]')).toHaveAttribute(
      "data-placement",
      "right",
    );
    await app.screenshot("gutter");
    const wide = await position();
    expect(Math.abs(wide.left - wide.markerRight - 8)).toBeLessThan(1);
    await marker.tap();
    await expect(composer).toBeHidden();
    await marker.tap();
    await expect(
      browser.locator('[data-testid="inline-question-overlay"] [data-inline-answer]'),
    ).toHaveCount(2);
    await browser.keyboard.press("Escape");
    await expect(composer).toBeHidden();
  },
);
