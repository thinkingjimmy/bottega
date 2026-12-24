/**
 * [INPUT]: A replay conversation and a user message edited after its reply.
 * [OUTPUT]: A chat capture after the provider recovers in a new native session.
 * [POS]: Exercises context recovery through the web client's message editor.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "The same model resumes a conversation without a handoff divider",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const project = await t3.project("demo");
    const rpc = rpcClient(T3_HOME, app.baseUrl ?? "");
    // A freshly started replay provider lists its recordings after model discovery.
    await runPromise(
      rpc.pipe(
        Effect.flatMap((client) =>
          client.subscribeServerConfig({}).pipe(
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
                  provider.models.some((model) => model.slug === "multi-turn"),
              );
            }),
            Stream.runHead,
          ),
        ),
        Effect.scoped,
      ),
    );
    const thread = await t3.thread({
      project,
      title: "Review",
      messages: ["Keep this turn"],
    });
    await t3.open(thread);
    const composer = screen.getByRole("textbox");
    await composer.fill("Revise this turn");
    await composer.press("Enter");
    await screen.getByText("second fixture turn complete").waitFor();
    await screen.getByRole("button", "Edit from here").tap();
    await screen.getByRole("button", "Revert and keep changes").tap();
    const editor = browser.locator("[data-inline-message-editor]").getByRole("textbox");
    await editor.fill("Continue the review");
    await editor.press("Enter");

    // Replay opens a new native session after a rewind and sends its first reply again.
    await screen.getByText("first fixture turn complete").nth(1).waitFor();
    const projection = await runPromise(
      rpc.pipe(
        Effect.flatMap((client) =>
          client["orchestration.getThreadProjection"]({
            threadId: ThreadId.make(thread.threadId),
          }),
        ),
        Effect.scoped,
      ),
    );
    if (!projection.visibleTurnItems.some(({ item }) => item.type === "handoff")) {
      throw new Error("The replay conversation did not recover after the rewind.");
    }
    await app.screenshot("recovered-conversation");
    await expect(screen.getByText("Context handoff", { exact: true })).toHaveCount(0);
  },
);
