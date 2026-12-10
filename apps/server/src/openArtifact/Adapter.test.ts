/**
 * [INPUT]: Two threads in one project and an event-driven fixture for the artifact daemon.
 * [OUTPUT]: Checks artifact ownership, shared daemon startup, reconnection, and cleanup.
 * [POS]: Unit test for the Open Artifact adapter.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ThreadId, TurnItemId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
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
    const cardId = TurnItemId.make(
      "artifact-2f3d0f7847c6a6ad5d0dde1b2bbf10334e462bb5579f40ad94e8c77c2f8b69fe",
    );
    const when = DateTime.makeUnsafe("2026-11-26T09:35:00Z");
    const url = `open-artifact://artifact/${artifact}`;
    const daemons: Array<{ alive: boolean; closed: boolean }> = [];
    const detachments: object[] = [];
    let serversMode: "ok" | "null" | "stall" = "ok";
    using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => {
      const state = { alive: true, closed: false };
      daemons.push(state);
      return {
        token: "unused",
        origin: `http://127.0.0.1:${9170 + daemons.length}`,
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
        getTurnItem: ({ threadId, itemId }) =>
          Effect.succeed({
            item:
              threadId === owner && itemId === cardId
                ? {
                    type: "system_notice",
                    id: cardId,
                    threadId: owner,
                    runId: null,
                    nodeId: null,
                    providerThreadId: null,
                    providerTurnId: null,
                    nativeItemRef: null,
                    parentItemId: null,
                    ordinal: 0,
                    status: "completed",
                    title: "Design",
                    message: "Design",
                    level: "info",
                    startedAt: when,
                    completedAt: when,
                    updatedAt: when,
                    openArtifactId: artifact,
                    openArtifactType: "design",
                  }
                : null,
          }),
      }),
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) => {
          if (request.url.includes("/api/open-artifact.types.servers")) {
            if (serversMode === "null") {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  new Response("null", {
                    status: 200,
                    headers: { "content-type": "application/json" },
                  }),
                ),
              );
            }
            if (serversMode === "stall") {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  new Response(new ReadableStream({ start() {} }), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                  }),
                ),
              );
            }
            return Effect.succeed(
              HttpClientResponse.fromWeb(
                request,
                Response.json({
                  servers: [
                    { state: "running", url: "http://127.0.0.1:9201/" },
                    { state: "stopped", url: "http://127.0.0.1:9202/" },
                  ],
                }),
              ),
            );
          }
          return Effect.succeed(
            HttpClientResponse.fromWeb(
              request,
              Response.json({
                id: artifact,
                type: "design",
                owner: { harness: "bottega", session: owner },
              }),
            ),
          );
        }),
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
      expect(yield* adapter.resolveCard({ threadId: owner, artifactItemId: cardId })).toEqual({
        url: `http://127.0.0.1:9172/a/${artifact}`,
      });
      expect(yield* adapter.isLiveServicePort(9172)).toBe(true);
      expect(yield* adapter.isLiveServicePort(9201)).toBe(true);
      expect(yield* adapter.isLiveServicePort(9202)).toBe(false);
      expect(yield* adapter.isLiveServicePort(9999)).toBe(false);

      serversMode = "null";
      expect(yield* adapter.isLiveServicePort(9201)).toBe(false);

      serversMode = "stall";
      const stalledProbe = yield* Effect.forkChild(adapter.isLiveServicePort(9201));
      yield* TestClock.adjust("500 millis");
      expect(yield* Fiber.join(stalledProbe)).toBe(false);

      serversMode = "ok";
      daemons[1]!.alive = false;
      expect(yield* adapter.isLiveServicePort(9172)).toBe(false);
      expect(yield* adapter.isLiveServicePort(9201)).toBe(false);
    }).pipe(Effect.provide(Adapter.layer.pipe(Layer.provide(services))));

    expect(daemons.map(({ closed }) => closed)).toEqual([true, true]);
    expect(detachments).toContainEqual({ session: owner, workspace: "/fixture" });
  }),
);
