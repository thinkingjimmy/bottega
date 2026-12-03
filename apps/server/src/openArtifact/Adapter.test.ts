/**
 * [INPUT]: Two threads in one project and an event-driven fixture for the artifact daemon.
 * [OUTPUT]: Checks artifact ownership, shared daemon startup, reconnection, and cleanup.
 * [POS]: Unit test for the Open Artifact adapter.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientResponse } from "effect/http";
import { vi } from "vite-plus/test";
import * as ServerConfig from "../config.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { PreviewManager } from "../preview/Manager.ts";
import * as Adapter from "./Adapter.ts";
import * as Daemon from "./Daemon.ts";
import { FeedbackAuthorization } from "./FeedbackAuthorization.ts";
import * as Harness from "./Harness.ts";

it.effect("checks thread ownership before reading and replaces a dead daemon once", () =>
  Effect.gen(function* () {
    const owner = ThreadId.make("artifact-owner");
    const neighbor = ThreadId.make("artifact-neighbor");
    const artifact = "art_0123456789";
    const url = `open-artifact://artifact/${artifact}`;
    const daemons: Array<{ alive: boolean; closed: boolean }> = [];
    const detachments: object[] = [];
    using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => {
      const state = { alive: true, closed: false };
      daemons.push(state);
      return {
        token: "unused",
        origin: "http://127.0.0.1:9170",
        alive: () => state.alive,
        close: async () => {
          state.closed = true;
          state.alive = false;
        },
      };
    });
    using _harness = vi.spyOn(Harness, "connectHarness").mockImplementation(async (daemon) => ({
      alive: daemon.alive,
      close: () => {},
      async call(method, params) {
        switch (method) {
          case "tools.list":
            return {
              tools: ["Artifact", "ArtifactData", "ArtifactComments"].map((name) => ({ name })),
            };
          case "session.attach":
            return { key: "attached" };
          case "session.detach":
            detachments.push(params);
            return {};
          case "tools.call":
            return { document: artifact, caller: "caller" in params ? params.caller : undefined };
          default:
            throw new Error(`Unexpected harness call: ${method}`);
        }
      },
    }));
    const services = Layer.mergeAll(
      ServerConfig.layerTest(process.cwd(), { prefix: "artifact-adapter-" }).pipe(
        Layer.provide(NodeServices.layer),
      ),
      Layer.mock(EventSinkV2)({
        latestSequence: () => Effect.succeed(0),
        stream: () => Stream.never,
      }),
      Layer.mock(ProjectStoreV2)({}),
      Layer.mock(PreviewManager)({}),
      Layer.mock(FeedbackAuthorization)({ daemonEnv: {}, guardStream: async () => {} }),
      Layer.mock(ThreadManagementService)({
        getThreadShell: (id) =>
          Effect.succeed({ ...liveThreadShell(id), worktreePath: "/fixture" }),
      }),
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.succeed(
            HttpClientResponse.fromWeb(
              request,
              Response.json({
                id: artifact,
                type: "design",
                owner: { harness: "bottega", session: owner },
              }),
            ),
          ),
        ),
      ),
      IdAllocator.layer,
    );

    yield* Effect.gen(function* () {
      const adapter = yield* Adapter.OpenArtifact;
      for (const [tool, action] of [
        ["Artifact", "read"],
        ["ArtifactData", "set"],
        ["ArtifactComments", "reply"],
      ] as const) {
        expect(
          yield* adapter.call(neighbor, tool, { action, url }).pipe(Effect.flip),
        ).toMatchObject({
          reason: "outside_thread",
        });
      }
      expect(yield* adapter.call(owner, "Artifact", { action: "read", url })).toMatchObject({
        document: artifact,
        caller: { session: owner },
      });
      expect(daemons).toHaveLength(1);
      daemons[0]!.alive = false;
      const read = adapter.call(owner, "Artifact", { action: "read", url });
      expect(yield* Effect.all([read, read], { concurrency: 2 })).toHaveLength(2);
      expect(daemons.map(({ closed }) => closed)).toEqual([true, false]);
    }).pipe(Effect.provide(Adapter.layer.pipe(Layer.provide(services))));

    expect(daemons.map(({ closed }) => closed)).toEqual([true, true]);
    expect(detachments).toContainEqual({ session: owner, workspace: "/fixture" });
  }),
);
