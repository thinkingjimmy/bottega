// oxlint-disable effecttsgo/node-builtin-import -- Seed a local recording for the dev Replay agent and the files it shows.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { makeState, rpcClient, runPromise, test, WEB } from "./t3.ts";

const svg = (width: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="80"><rect width="100%" height="100%" fill="teal"/></svg>`;

const turn = (text: string) => [
  { type: "expect_outbound", frame: { kind: "request", method: "session/prompt" } },
  {
    type: "emit_inbound",
    frame: {
      kind: "notification",
      method: "session/update",
      params: {
        sessionId: "<session-id>",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
      },
    },
  },
  {
    type: "emit_inbound",
    frame: { kind: "response", method: "session/prompt", result: { stopReason: "end_turn" } },
  },
];

test(
  "A reply keeps the image it showed after the file is overwritten and deleted",
  WEB,
  async ({ t3, app, screen, browser }) => {
    const replayAgent = await NodeFSP.readFile(
      new URL("../../apps/server/scripts/dev-replay-agent.ts", import.meta.url),
      "utf8",
    );
    // A workspace path is the same on every machine that runs this.
    const project = await t3.project("demo", {
      "shot.svg": svg(120),
      "replay/dev-replay-agent.ts": replayAgent,
      "replay/dev-replay/showcase_transcript.ndjson": [
        ...turn("![First draft](shot.svg)"),
        ...turn("![Second draft](shot.svg)"),
      ]
        .map((entry) => JSON.stringify(entry))
        .join("\n"),
    });
    const shot = NodePath.join(project, "shot.svg");
    const instanceId = ProviderInstanceId.make("scenario-reply-image-agent");
    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        yield* client["server.updateSettings"]({
          patch: {},
          providerInstanceMutation: {
            operation: "upsert",
            instanceId,
            instance: {
              driver: ProviderDriverKind.make("acpRegistry"),
              displayName: "Reply image fixture",
              enabled: true,
              config: {
                source: "local",
                commandPath: process.execPath,
                commandArgs: [NodePath.join(project, "replay/dev-replay-agent.ts")],
              },
            },
          },
        });
      }).pipe(Effect.scoped),
    );
    const { cli } = makeState(T3_HOME);
    const started = await runPromise(
      cli([
        "thread",
        "start",
        project,
        "Draw a banner",
        "--provider",
        instanceId,
        "--model",
        "default",
        "--local",
        "--wait",
        "--json",
      ]),
    );
    const { threadId } = JSON.parse(started.stdout) as { threadId: string };
    await NodeFSP.writeFile(shot, svg(240));
    await runPromise(cli(["thread", "send", threadId, "Make it wider", "--wait"]));
    await NodeFSP.rm(shot);
    await t3.open({ threadId });

    // A failed image keeps its name in its label, so this waits for either outcome.
    await screen.getByText("Make it wider").waitFor();
    const widths = () =>
      browser.evaluate(() =>
        ["First draft", "Second draft"].map(
          (alt) => document.querySelector<HTMLImageElement>(`img[alt="${alt}"]`)?.naturalWidth ?? 0,
        ),
      );
    await expect.poll(widths).toEqual([120, 240]);
    await app.screenshot("reopened");
  },
);
