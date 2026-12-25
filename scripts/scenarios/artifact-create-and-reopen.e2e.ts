// oxlint-disable effecttsgo/node-builtin-import -- The scenario writes the scripted agent's turn file.
// An agent publishes a document through the real bottega_open_artifact MCP tool, and the user
// opens the card, a published link and an older reference to the same document.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect } from "e2e";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const agentScript = NodePath.join(
  import.meta.dirname,
  "support",
  "scripted-acp-agent",
  "scripted-acp-agent.ts",
);
const title = "Pilot notes";
const markdown = "# Pilot notes\n\nThe pilot checklist.\n";

test(
  "An artifact is published by the agent and its card reopens after a reload",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const project = await t3.project("demo");
    const script = NodePath.join(project, "artifact-turns.json");
    const transcript = NodePath.join(project, "artifact-turns.ndjson");
    const turns = [
      {
        match: "Write the pilot notes",
        calls: [
          {
            name: "bottega_open_artifact",
            arguments: {
              action: "publish",
              type_url: "open-artifact://type/docs",
              title,
            },
          },
          {
            name: "bottega_open_artifact",
            reuseResultUrl: true,
            arguments: {
              action: "call",
              name: "create",
              args: { call: { name: title, doc: { markdown } } },
            },
          },
        ],
        reply:
          "The [pilot notes]({{view_url}}) are ready. [Earlier link](http://127.0.0.1:41111/a/{{artifactId}}).",
      },
    ];
    await NodeFSP.writeFile(
      script,
      JSON.stringify({ modelId: "default", catalog: ["bottega_open_artifact"], turns }),
    );

    const settingsPath = NodePath.join(T3_HOME, "userdata/settings.json");
    const originalSettings = await NodeFSP.readFile(settingsPath, "utf8");
    const settings = JSON.parse(originalSettings);
    settings.providerInstances["artifact-agent"] = {
      driver: "acpRegistry",
      displayName: "Artifact Agent",
      enabled: true,
      config: {
        source: "local",
        commandPath: process.execPath,
        commandArgs: [agentScript, script, transcript],
        mcpTransport: "http",
        enabled: true,
      },
    };
    try {
      await NodeFSP.writeFile(settingsPath, JSON.stringify(settings));
      // The settings watcher registers the agent asynchronously; use it once the server lists it.
      await runPromise(
        Effect.gen(function* () {
          const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
          yield* client.subscribeServerConfig({}).pipe(
            Stream.filter((event) =>
              (event.type === "snapshot"
                ? event.config.providers
                : event.type === "providerStatuses"
                  ? event.payload.providers
                  : []
              ).some((provider) => provider.instanceId === "artifact-agent"),
            ),
            Stream.runHead,
          );
        }).pipe(Effect.scoped),
      );

      const { cli } = makeState(T3_HOME);
      const started = await runPromise(
        cli([
          "thread",
          "start",
          project,
          "Write the pilot notes",
          "--title",
          "Notes chat",
          "--provider",
          "artifact-agent",
          "--model",
          "default",
          "--json",
        ]),
      );
      const run = JSON.parse(started.stdout) as { threadId: string };

      await t3.open({ threadId: run.threadId });
      const card = screen
        .getByRole("region", { name: "Activity", exact: true })
        .getByRole("button", { name: `Open artifact ${title}`, exact: true });
      const editor = screen.getByRole("button", { name: title, exact: true });
      const published = screen.getByRole("link", { name: "pilot notes", exact: true });
      const earlier = screen.getByRole("link", { name: "Earlier link", exact: true });
      await published.waitFor({ timeout: 60_000 });
      await card.waitFor({ timeout: 60_000 });
      await app.screenshot("artifact-links");
      const href = await published.getAttribute("href");
      expect(href).toMatch(/^open-artifact:\/\/artifact\/art_[a-z0-9]+$/);
      expect(await earlier.getAttribute("href")).toBe(href);

      const daemon = JSON.parse(
        await NodeFSP.readFile(NodePath.join(T3_HOME, "open-artifact", "daemon.json"), "utf8"),
      ) as { port: number };
      const expectedUrl = `http://127.0.0.1:${daemon.port}/a/${href?.split("/").at(-1)}`;
      // In this harness the host loads the editor, but streamed pixels are a release check.
      const checkEditor = async () => {
        await editor.waitFor({ timeout: 15_000 });
        await expect
          .poll(
            () =>
              runPromise(
                Effect.gen(function* () {
                  const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
                  const { sessions } = yield* client["preview.list"]({
                    threadId: ThreadId.make(run.threadId),
                  });
                  return sessions.map(({ artifactItemId, navStatus }) =>
                    artifactItemId && navStatus._tag === "Success" && navStatus.title === title
                      ? navStatus.url.split("#")[0]
                      : null,
                  );
                }).pipe(Effect.scoped),
              ),
            { timeout: 15_000 },
          )
          .toEqual([expectedUrl]);
        await expect(browser.locator("[data-preview-url-input]")).toBeHidden();
      };

      await published.tap();
      await checkEditor();
      await card.tap();
      await checkEditor();
      await app.screenshot("artifact-open");
      await screen.getByRole("button", { name: `Close ${title}`, exact: true }).tap();
      await editor.waitFor({ state: "hidden" });

      await browser.evaluate(() => {
        location.reload();
        return null;
      });
      await card.waitFor({ timeout: 60_000 });
      await earlier.tap();
      await checkEditor();
      await card.tap();
      await checkEditor();
      await app.screenshot("artifact-reopen");
    } finally {
      await NodeFSP.writeFile(settingsPath, originalSettings);
    }
  },
);
