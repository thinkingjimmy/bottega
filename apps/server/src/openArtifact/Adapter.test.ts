/**
 * [INPUT]: Two threads in one project and an event-driven fixture for the artifact daemon.
 * [OUTPUT]: Checks artifact ownership, versioned thumbnail URLs, shared daemon startup, reconnection, and cleanup.
 * [POS]: Unit test for the Open Artifact adapter.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates real temporary directories to test realpath workspace boundaries and on-disk records.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  OpenArtifactId,
  ProjectId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { HttpClient, HttpClientResponse } from "effect/http";
import { vi } from "vite-plus/test";
import * as ServerConfig from "../config.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import { ProjectStoreV2, type ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import {
  ThreadManagementService,
  type ThreadManagementSendInput,
  type ThreadManagementSendResult,
} from "../orchestration-v2/ThreadManagementService.ts";
import { PreviewManager } from "../preview/Manager.ts";
import * as Adapter from "./Adapter.ts";
import * as Daemon from "./Daemon.ts";
import { FeedbackAuthorization } from "./FeedbackAuthorization.ts";
import * as Harness from "./Harness.ts";

it.effect(
  "authorizes same-workspace threads, isolates projects/worktrees, and replaces a dead daemon once",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "artifact-adapter-ws-")),
      );
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => NodeFSP.rm(tmp, { recursive: true, force: true })),
      );
      const workspaceA = NodePath.join(tmp, "project-a");
      const workspaceB = NodePath.join(tmp, "project-b");
      const worktreeA = NodePath.join(tmp, "worktree-a");
      const artifactRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "design-1");
      yield* Effect.forEach(
        [workspaceA, workspaceB, worktreeA, artifactRoot],
        (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
        { concurrency: "unbounded", discard: true },
      );

      const owner = ThreadId.make("artifact-owner");
      const sameWorkspaceNeighbor = ThreadId.make("artifact-same-ws");
      const otherProjectNeighbor = ThreadId.make("artifact-other-project");
      const otherWorktreeNeighbor = ThreadId.make("artifact-other-worktree");
      const artifact = OpenArtifactId.make("art_0123456789");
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
              return { key: `bottega:${(params as { session: string }).session}` };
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
      const projectRows: ReadonlyArray<ProjectRow> = [
        {
          projectId: ProjectId.make("proj-a"),
          title: "Project A",
          workspaceRoot: workspaceA,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
        {
          projectId: ProjectId.make("proj-b"),
          title: "Project B",
          workspaceRoot: workspaceB,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
      ];
      const services = Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), { prefix: "artifact-adapter-" }).pipe(
          Layer.provide(NodeServices.layer),
        ),
        Layer.mock(EventSinkV2)({
          latestSequence: () => Effect.succeed(0),
          stream: () => Stream.never,
        }),
        Layer.mock(ProjectStoreV2)({
          list: () => Effect.succeed(projectRows),
          get: (projectId) =>
            Effect.succeed(
              Option.fromNullishOr(projectRows.find((project) => project.projectId === projectId)),
            ),
        }),
        Layer.mock(PreviewManager)({
          registerBeforeClose: () => Effect.void,
        }),
        Layer.mock(FeedbackAuthorization)({
          daemonEnv: {},
          setBridge: () => {},
          registerSpaceToolbar: () => {},
          registerThreadToolbar: () => {},
          clearSpaceToolbar: () => {},
          clearThreadToolbar: () => {},
          syncThreadToolbarController: () => {},
          setSpaceToolbar: () => Effect.void,
          replayPendingRequest: () => Effect.succeed(false),
          guardStream: async () => {},
        }),
        Layer.mock(ThreadManagementService)({
          getThreadShell: (id) => {
            if (id === otherProjectNeighbor) {
              return Effect.succeed({
                ...liveThreadShell(id),
                projectId: ProjectId.make("proj-b"),
                worktreePath: null,
              });
            }
            if (id === otherWorktreeNeighbor) {
              return Effect.succeed({
                ...liveThreadShell(id),
                projectId: ProjectId.make("proj-a"),
                worktreePath: worktreeA,
              });
            }
            return Effect.succeed({
              ...liveThreadShell(id),
              projectId: ProjectId.make("proj-a"),
              worktreePath: null,
            });
          },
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
                  root: artifactRoot,
                  owner: { harness: "bottega", session: owner, workspace: workspaceA },
                }),
              ),
            );
          }),
        ),
        IdAllocator.layer,
      );

      yield* Effect.gen(function* () {
        const adapter = yield* Adapter.OpenArtifact;
        // Same-workspace neighbor can read and edit artifacts created in another thread.
        expect(
          yield* adapter.call(sameWorkspaceNeighbor, "Artifact", { action: "read", url }),
        ).toMatchObject({
          document: artifact,
          caller: { session: sameWorkspaceNeighbor },
        });
        // Cross-project and separate-worktree threads remain strictly isolated.
        for (const foreignThread of [otherProjectNeighbor, otherWorktreeNeighbor]) {
          for (const [tool, action] of [
            ["Artifact", "read"],
            ["ArtifactData", "set"],
            ["ArtifactComments", "reply"],
          ] as const) {
            expect(
              yield* adapter.call(foreignThread, tool, { action, url }).pipe(Effect.flip),
            ).toMatchObject({
              reason: "outside_thread",
            });
          }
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
      }).pipe(
        Effect.provide(
          Adapter.layer.pipe(Layer.provide(services), Layer.provide(NodeCrypto.layer)),
        ),
      );

      expect(daemons.map(({ closed }) => closed)).toEqual([true, true]);
      expect(detachments).toContainEqual({ session: owner, workspace: workspaceA });
    }),
);

it.effect(
  "retains archived/settled artifacts in Space list and resolves chats via new adoption or reopen",
  () =>
    Effect.gen(function* () {
      const when = DateTime.makeUnsafe("2026-11-26T09:35:00Z");
      const projectId = ProjectId.make("proj-space");
      const archivedThreadId = ThreadId.make("thread-archived");
      const settledThreadId = ThreadId.make("thread-settled");
      const deletedThreadId = ThreadId.make("thread-deleted");
      const archivedArtifactId = OpenArtifactId.make("art_archived12345");
      const settledArtifactId = OpenArtifactId.make("art_settled123456");
      const deletedArtifactId = OpenArtifactId.make("art_deleted123456");
      const missingFolderId = OpenArtifactId.make("art_missing123456");
      const dispatched: OrchestrationV2ServerCommand[] = [];
      const sent: ThreadManagementSendInput[] = [];
      const testBaseDir = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "artifact-space-home-")),
      );
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => NodeFSP.rm(testBaseDir, { recursive: true, force: true })),
      );
      const artifactsStoreDir = NodePath.join(testBaseDir, "open-artifact", "artifacts");
      yield* Effect.promise(() => NodeFSP.mkdir(artifactsStoreDir, { recursive: true }));

      const shells = new Map<ThreadId, OrchestrationV2ThreadShell>([
        [
          archivedThreadId,
          {
            ...liveThreadShell(archivedThreadId),
            projectId,
            title: "Archived design chat",
            archivedAt: when,
            settledAt: null,
            settledOverride: null,
            deletedAt: null,
            worktreePath: "/tmp/stale-worktree",
          },
        ],
        [
          settledThreadId,
          {
            ...liveThreadShell(settledThreadId),
            projectId,
            title: "Settled deck chat",
            archivedAt: null,
            settledAt: when,
            settledOverride: "settled",
            deletedAt: null,
            worktreePath: null,
          },
        ],
        [
          deletedThreadId,
          {
            ...liveThreadShell(deletedThreadId),
            projectId,
            title: "Deleted chat",
            archivedAt: null,
            settledAt: null,
            settledOverride: null,
            deletedAt: when,
            worktreePath: null,
          },
        ],
      ]);

      const artifactRecords = new Map<string, Record<string, unknown>>([
        [
          archivedArtifactId,
          {
            id: archivedArtifactId,
            title: "Archived Mockup",
            type: "design",
            root: "/work/space/.bottega/artifacts/archived",
            folderMissing: false,
            owner: { harness: "bottega", session: archivedThreadId, workspace: "/work/space" },
            pinned: false,
            createdAt: "2026-05-01T10:00:00.000Z",
            updatedAt: "2026-05-02T10:00:00.000Z",
            openedAt: "2026-05-03T10:00:00.000Z",
            contentAt: "2026-05-04T10:00:00.000Z",
            thumbnail: null,
          },
        ],
        [
          settledArtifactId,
          {
            id: settledArtifactId,
            title: "Settled Slides",
            type: "slides",
            root: "/work/space/.bottega/artifacts/settled",
            folderMissing: false,
            owner: { harness: "bottega", session: settledThreadId, workspace: "/work/space" },
            pinned: false,
            createdAt: "2026-05-01T10:00:00.000Z",
            updatedAt: "2026-05-02T10:00:00.000Z",
            openedAt: "2026-05-03T10:00:00.000Z",
            thumbnail: "/api/open-artifacts.artifacts.thumbnail?v=old",
            contentAt: "2026-05-05T10:00:00.000Z",
          },
        ],
        [
          deletedArtifactId,
          {
            id: deletedArtifactId,
            title: "Deleted Thread Artifact",
            type: "docs",
            root: "/work/space/.bottega/artifacts/deleted",
            folderMissing: false,
            owner: { harness: "bottega", session: deletedThreadId, workspace: "/work/space" },
            pinned: false,
            createdAt: "2026-05-01T10:00:00.000Z",
            updatedAt: "2026-05-02T10:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          missingFolderId,
          {
            id: missingFolderId,
            title: "Missing Folder Artifact",
            type: "docs",
            root: "/work/space/.bottega/artifacts/missing",
            folderMissing: true,
            owner: { harness: "bottega", session: archivedThreadId, workspace: "/work/space" },
            pinned: false,
            createdAt: "2026-05-01T10:00:00.000Z",
            updatedAt: "2026-05-02T10:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
      ]);

      using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => ({
        token: "test-token",
        origin: "http://127.0.0.1:9188",
        alive: () => true,
        close: async () => {},
      }));
      using _harness = vi.spyOn(Harness, "connectHarness").mockImplementation(async () => ({
        alive: () => true,
        close: () => {},
        async call(method, params) {
          if (method === "tools.list") return { tools: [] };
          if (method === "session.attach") {
            return { key: `bottega:${(params as { session: string }).session}` };
          }
          if (method === "session.detach") return {};
          throw new Error(`Unexpected harness call: ${method}`);
        },
      }));

      const archivedProjectId = ProjectId.make("proj-archived");
      const archivedProjectRow: ProjectRow = {
        projectId: archivedProjectId,
        title: "Archived Repo",
        workspaceRoot: "/work/archived",
        archivedAt: "2026-04-01T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      } as ProjectRow;
      const projectRow: ProjectRow = {
        projectId,
        title: "Space Repo",
        workspaceRoot: "/work/space",
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      } as ProjectRow;

      const personalDraftId = OpenArtifactId.make("art_personal12345");
      artifactRecords.set(personalDraftId, {
        id: personalDraftId,
        title: "Personal Draft",
        type: "docs",
        root: "/home/user/.bottega/space-artifacts/docs-1",
        folderMissing: false,
        owner: null,
        pinned: false,
        createdAt: "2026-05-01T10:00:00.000Z",
        updatedAt: "2026-05-02T10:00:00.000Z",
        openedAt: null,
        thumbnail: null,
      });

      yield* Effect.forEach(
        [...artifactRecords.entries()],
        ([id, record]) =>
          Effect.promise(() =>
            NodeFSP.writeFile(
              NodePath.join(artifactsStoreDir, `${id}.json`),
              JSON.stringify(record, null, 2),
              "utf8",
            ),
          ),
        { concurrency: "unbounded", discard: true },
      );

      const replayedRequests: Array<{
        readonly pendingRequestId: string;
        readonly artifactId: string;
        readonly sessionId?: string | undefined;
      }> = [];
      let registeredBridge: import("./FeedbackAuthorization.ts").ArtifactInteractionBridge | null =
        null;

      const services = Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), testBaseDir).pipe(Layer.provide(NodeServices.layer)),
        Layer.mock(EventSinkV2)({
          latestSequence: () => Effect.succeed(0),
          stream: () => Stream.never,
        }),
        Layer.mock(ProjectStoreV2)({
          list: () => Effect.succeed([archivedProjectRow, projectRow]),
          get: (id) =>
            Effect.succeed(
              id === projectId
                ? Option.some(projectRow)
                : id === archivedProjectId
                  ? Option.some(archivedProjectRow)
                  : Option.none(),
            ),
        }),
        Layer.mock(PreviewManager)({
          registerBeforeClose: () => Effect.void,
        }),
        Layer.mock(FeedbackAuthorization)({
          daemonEnv: {},
          setBridge: (next) => {
            registeredBridge = next;
          },
          registerSpaceToolbar: () => {},
          registerThreadToolbar: () => {},
          clearSpaceToolbar: () => {},
          clearThreadToolbar: () => {},
          syncThreadToolbarController: () => {},
          setSpaceToolbar: () => Effect.void,
          replayPendingRequest: (input) =>
            Effect.sync(() => {
              replayedRequests.push(input);
              return true;
            }),
          guardStream: async () => {},
        }),
        Layer.mock(ThreadManagementService)({
          getThreadShell: (id) => Effect.succeed(shells.get(id) ?? null),
          dispatch: (command) =>
            Effect.sync(() => {
              dispatched.push(command);
              if (command.type === "thread.create") {
                shells.set(command.threadId, {
                  ...liveThreadShell(command.threadId),
                  projectId: command.projectId,
                  title: command.title,
                  archivedAt: null,
                  settledAt: null,
                  settledOverride: null,
                  deletedAt: null,
                  worktreePath: command.worktreePath,
                });
              } else if (command.type === "thread.unarchive") {
                const existing = shells.get(command.threadId);
                if (existing) shells.set(command.threadId, { ...existing, archivedAt: null });
              } else if (command.type === "thread.unsettle") {
                const existing = shells.get(command.threadId);
                if (existing) {
                  shells.set(command.threadId, {
                    ...existing,
                    settledAt: null,
                    settledOverride: null,
                  });
                }
              }
              return { sequence: dispatched.length } as never;
            }),
          sendToThread: (input) =>
            Effect.sync(() => {
              sent.push(input);
              return { delivery: "queued" } as ThreadManagementSendResult;
            }),
        }),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, parsed) => {
            if (parsed.pathname === "/api/open-artifacts.artifacts") {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({ artifacts: [...artifactRecords.values()] }),
                ),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.artifact") {
              const id = parsed.searchParams.get("id") ?? "";
              return Effect.promise(async () => {
                try {
                  const diskRaw = await NodeFSP.readFile(
                    NodePath.join(artifactsStoreDir, `${id}.json`),
                    "utf8",
                  );
                  return HttpClientResponse.fromWeb(
                    request,
                    new Response(diskRaw, {
                      status: 200,
                      headers: { "content-type": "application/json" },
                    }),
                  );
                } catch {
                  return HttpClientResponse.fromWeb(
                    request,
                    new Response("Not found", { status: 404 }),
                  );
                }
              });
            }
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("Not found", { status: 404 })),
            );
          }),
        ),
        IdAllocator.layer,
      );

      yield* Effect.gen(function* () {
        const adapter = yield* Adapter.OpenArtifact;
        const listed = yield* adapter.listArtifacts({});
        expect(listed.artifacts.map((item) => item.id)).toEqual([
          archivedArtifactId,
          settledArtifactId,
          personalDraftId,
        ]);
        expect(listed.artifacts.map((item) => item.thumbnailUrl)).toEqual([
          `/api/open-artifacts/thumbnail/${archivedArtifactId}?v=2026-05-04T10%3A00%3A00.000Z~f2`,
          `/api/open-artifacts/thumbnail/${settledArtifactId}?v=2026-05-05T10%3A00%3A00.000Z`,
          `/api/open-artifacts/thumbnail/${personalDraftId}?v=2026-05-02T10%3A00%3A00.000Z`,
        ]);
        expect(listed.artifacts[0]).toMatchObject({
          id: archivedArtifactId,
          threadId: archivedThreadId,
          threadState: "archived",
          threadTitle: "Archived design chat",
        });
        expect(listed.artifacts[1]).toMatchObject({
          id: settledArtifactId,
          threadId: settledThreadId,
          threadState: "settled",
          threadTitle: "Settled deck chat",
        });

        // Adopt archived artifact into a new thread in the project's main workspace (worktreePath: null)
        // and replay the held authorized editor POST request through FeedbackAuthorization.
        const adopted = yield* adapter.resolveChat(
          {
            id: archivedArtifactId,
            mode: "new",
            pendingRequestId: "pending-req-1",
          },
          "session-a",
        );
        expect(adopted.projectId).toBe(projectId);
        expect(adopted.threadId).not.toBe(archivedThreadId);
        expect(adopted.artifact.threadId).toBe(adopted.threadId);
        expect(adopted.artifact.threadState).toBe("active");
        const createCmd = dispatched.find((cmd) => cmd.type === "thread.create");
        expect(createCmd).toMatchObject({
          type: "thread.create",
          projectId,
          worktreePath: null,
          branch: null,
        });
        const diskRecord = JSON.parse(
          yield* Effect.promise(() =>
            NodeFSP.readFile(
              NodePath.join(artifactsStoreDir, `${archivedArtifactId}.json`),
              "utf8",
            ),
          ),
        ) as { owner?: { harness?: string; session?: string; workspace?: string } };
        expect(diskRecord.owner).toEqual({
          harness: "bottega",
          session: adopted.threadId,
          workspace: "/work/space",
        });
        expect(replayedRequests[0]).toEqual({
          pendingRequestId: "pending-req-1",
          artifactId: archivedArtifactId,
          sessionId: "session-a",
        });

        // Reopen a settled thread: automatically unsettles and replays held feedback request.
        const reopened = yield* adapter.resolveChat(
          {
            id: settledArtifactId,
            mode: "reopen",
            pendingRequestId: "pending-req-2",
          },
          "session-b",
        );
        expect(reopened.threadId).toBe(settledThreadId);
        expect(reopened.artifact.threadState).toBe("active");
        expect(dispatched.some((cmd) => cmd.type === "thread.unsettle")).toBe(true);
        expect(replayedRequests[1]).toEqual({
          pendingRequestId: "pending-req-2",
          artifactId: settledArtifactId,
          sessionId: "session-b",
        });

        // Concurrent resolveChat({ mode: "new" }) calls on the same personal draft deduplicate to one thread.
        const createsBefore = dispatched.filter((cmd) => cmd.type === "thread.create").length;
        const [firstAdopted, secondAdopted] = yield* Effect.all(
          [
            adapter.resolveChat({ id: personalDraftId, mode: "new" }, "session-a"),
            adapter.resolveChat({ id: personalDraftId, mode: "new" }, "session-a"),
          ],
          { concurrency: "unbounded" },
        );
        expect(firstAdopted.projectId).toBe(projectId);
        expect(secondAdopted.threadId).toBe(firstAdopted.threadId);
        expect(dispatched.filter((cmd) => cmd.type === "thread.create").length).toBe(
          createsBefore + 1,
        );

        // Session-scoped interaction events only reach the initiating subscriber, not other sessions.
        expect(registeredBridge).not.toBeNull();
        const sessionAReady = yield* Deferred.make<void>();
        const sessionBReady = yield* Deferred.make<void>();
        const sessionAAskReceived = yield* Deferred.make<void>();
        const sessionBEvents: Array<{ reason: string; id?: string }> = [];
        const subA = yield* adapter.subscribeLibrary("session-a").pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              if (event.reason === "library") {
                yield* Deferred.succeed(sessionAReady, undefined);
              } else if (event.reason === "ask_agent" && event.id === personalDraftId) {
                yield* Deferred.succeed(sessionAAskReceived, undefined);
              }
            }),
          ),
          Effect.forkScoped,
        );
        const subB = yield* adapter.subscribeLibrary("session-b").pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              if (event.reason === "library") {
                yield* Deferred.succeed(sessionBReady, undefined);
              } else {
                sessionBEvents.push({
                  reason: event.reason,
                  ...(event.id ? { id: event.id } : {}),
                });
              }
            }),
          ),
          Effect.forkScoped,
        );
        yield* Deferred.await(sessionAReady);
        yield* Deferred.await(sessionBReady);
        registeredBridge!.onAskAgent({ artifactId: personalDraftId, sessionId: "session-a" });
        yield* Deferred.await(sessionAAskReceived);
        expect(sessionBEvents.some((e) => e.reason === "ask_agent")).toBe(false);
        void subA;
        void subB;
      }).pipe(
        Effect.provide(
          Adapter.layer.pipe(Layer.provide(services), Layer.provide(NodeCrypto.layer)),
        ),
      );
    }),
);
