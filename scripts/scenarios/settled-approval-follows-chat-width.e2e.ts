/**
 * [INPUT]: A completed replay approval and two browser viewport widths.
 * [OUTPUT]: A check that a clipped approval can be opened after the chat narrows again.
 * [POS]: Web scenario for disclosure controls in the chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "A completed approval can be expanded each time the chat narrows",
  WEB,
  async ({ app, browser, screen, t3 }) => {
    const project = await t3.project("Review changes");
    const thread = await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl!);
        yield* client.subscribeServerConfig({}).pipe(
          Stream.filter((event) => {
            const providers =
              event.type === "snapshot"
                ? event.config.providers
                : event.type === "providerStatuses"
                  ? event.payload.providers
                  : [];
            return providers.some(
              (provider) =>
                provider.instanceId === "devReplay" &&
                provider.models?.some((model) => model.slug === "approval"),
            );
          }),
          Stream.runHead,
        );
        const { defaultRuntimeMode } = yield* client["server.getSettings"]({});
        yield* Effect.acquireRelease(
          client["server.updateSettings"]({ patch: { defaultRuntimeMode: "approval-required" } }),
          () =>
            client["server.updateSettings"]({ patch: { defaultRuntimeMode } }).pipe(Effect.orDie),
        );
        return yield* Effect.promise(() =>
          t3.thread({
            project,
            title: "Review a command",
            messages: ["Write the probe file"],
            model: "approval",
          }),
        );
      }).pipe(Effect.scoped),
    );
    await t3.open(thread);
    const approval = screen.getByRole("group", "Command approval");
    await approval.getByRole("button", "Approve", { exact: true }).tap();
    await screen.getByText("Created the requested probe file.", { exact: true }).waitFor();
    await screen.getByRole("button", /^Worked for/).tap();
    await screen.getByRole("button", "Ran 1 command").tap();
    const row = browser.locator('[data-v2-item-type="approval_request"]');
    const disclosure = row.getByRole("button");
    const narrow = { width: 375, height: 800 };
    await browser.setViewport(narrow);
    try {
      await expect(disclosure).toBeVisible();
      await browser.setViewport({ width: 1440, height: 800 });
      await expect(row).toBeVisible();
      await expect(disclosure).toHaveCount(0);
      await browser.setViewport(narrow);
      await expect(disclosure).toBeVisible();
      await disclosure.tap();
      await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    } finally {
      await app.screenshot("settled-approval");
    }
  },
);
