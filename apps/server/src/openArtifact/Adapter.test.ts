/**
 * [INPUT]: Two threads in one project, SpaceFolderService, and an event-driven fixture for the artifact daemon.
 * [OUTPUT]: Checks stable chat links, artifact ownership, versioned thumbnail URLs, shared daemon startup, reconnection, cleanup, and Space folder / default Design System integration.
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
import { ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, SpaceFolderId } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2ServerCommand,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { vi } from "vite-plus/test";
import {
  SpaceFolderService,
  make as makeSpaceFolderService,
} from "../bottega/spaceFolders/SpaceFolderService.ts";
import * as ServerConfig from "../config.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import { ProjectStoreV2, type ProjectRow } from "../orchestration-v2/ProjectStore.ts";
import {
  ThreadManagementService,
  type ThreadManagementSendInput,
  type ThreadManagementSendResult,
} from "../orchestration-v2/ThreadManagementService.ts";
import Migration0005 from "../persistence/bottega/005_SpaceFolders.ts";
import { OrchestrationEventStore } from "../persistence/OrchestrationEventStore.ts";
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
            case "bottega.projectRoots":
              return { ok: true };
            case "session.attach":
              return { key: `bottega:${(params as { session: string }).session}` };
            case "session.detach":
              detachments.push(params);
              return {};
            case "tools.call": {
              const view_url = `${daemon.origin}/a/${artifact}`;
              const { action } = (params as { arguments: { action: string } }).arguments;
              if (action === "open") return { opened: true, view_url };
              if (action === "list") return { artifacts: [{ url, view_url }] };
              return {
                url,
                view_url,
                document: artifact,
                caller: "caller" in params ? params.caller : undefined,
                bottegaProjectRoots:
                  "bottegaProjectRoots" in params ? params.bottegaProjectRoots : undefined,
              };
            }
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
          list: ({ threadId }) =>
            Effect.succeed({
              sessions: [
                {
                  threadId,
                  tabId: "space-tab",
                  navStatus: { _tag: "Loading", url, title: "" },
                  canGoBack: false,
                  canGoForward: false,
                  updatedAt: "2026-11-26T09:35:00.000Z",
                },
              ],
              serverEpoch: "test",
              revision: 0,
            }),
          open: (input) =>
            Effect.succeed({
              threadId: input.threadId,
              tabId: "desktop-card",
              navStatus: { _tag: "Loading", url: input.url!, title: "" },
              canGoBack: false,
              canGoForward: false,
              updatedAt: "2026-11-26T09:35:00.000Z",
            }),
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
            if (request.url.includes("/api/open-artifacts.artifacts")) {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({
                    artifacts: [
                      {
                        id: artifact,
                        title: "Design",
                        type: "design",
                        root: artifactRoot,
                        createdAt: "2026-11-26T09:35:00.000Z",
                        updatedAt: "2026-11-26T09:35:00.000Z",
                        contentAt: "revision-1",
                      },
                    ],
                  }),
                ),
              );
            }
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
          view_url: url,
          document: artifact,
          caller: { session: sameWorkspaceNeighbor },
          bottegaProjectRoots: [workspaceA, workspaceB],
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
        // Links in chat survive restarts, while the editor still needs the live port.
        expect(yield* adapter.call(owner, "Artifact", { action: "list" })).toMatchObject({
          artifacts: [{ url, view_url: url }],
        });
        expect(yield* adapter.call(owner, "Artifact", { action: "open", url })).toMatchObject({
          opened: true,
          view_url: url,
        });
        expect(yield* adapter.resolveCard({ threadId: owner, artifactItemId: cardId })).toEqual({
          url: `http://127.0.0.1:9172/a/${artifact}`,
        });
        expect((yield* adapter.listArtifacts({}, true)).mobilePreview?.desktop).toBeUndefined();
        yield* adapter.openCard({ threadId: owner, artifactItemId: cardId, fromDesktop: true });
        expect((yield* adapter.listArtifacts({})).mobilePreview).toBeUndefined();
        const phone = yield* adapter.listArtifacts({}, true);
        expect(phone.mobilePreview).toMatchObject({
          origin: "http://127.0.0.1:9172",
          desktop: { id: artifact },
        });
        expect(phone.artifacts[0]?.contentAt).toBe("revision-1");
        yield* TestClock.adjust("1 second");
        yield* adapter.activateArtifact({ id: artifact, tabId: "closed-tab" });
        expect((yield* adapter.listArtifacts({}, true)).mobilePreview?.desktop).toEqual(
          phone.mobilePreview?.desktop,
        );
        yield* adapter.activateArtifact({ id: artifact, tabId: "space-tab" });
        expect(
          (yield* adapter.listArtifacts({}, true)).mobilePreview?.desktop?.openedAt,
        ).not.toEqual(phone.mobilePreview?.desktop?.openedAt);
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
          if (method === "bottega.projectRoots") return { ok: true };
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
        // bottega: A replay cannot follow a different owner or omit permission.
        for (const check of [
          { feedbackThreadId: archivedThreadId },
          { pendingRequestId: "pending-req-1" },
        ]) {
          const blocked = yield* adapter
            .resolveChat({ id: archivedArtifactId, mode: "feedback", ...check }, "session-a")
            .pipe(Effect.exit);
          expect(blocked._tag).toBe("Failure");
        }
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

it.effect(
  "integrates Space folders and workspace-filtered default Design Systems across createArtifact, publish, quickstart, and read-only personal drafts",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "artifact-adapter-folders-")),
      );
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => NodeFSP.rm(tmp, { recursive: true, force: true })),
      );
      const baseDir = NodePath.join(tmp, "base");
      const spaceArtifactsDir = NodePath.join(baseDir, "space-artifacts");
      const workspaceA = NodePath.join(tmp, "project-a");
      const worktreeA = NodePath.join(workspaceA, "worktrees", "feat-1");
      const workspaceB = NodePath.join(tmp, "project-b");
      const dsARoot = NodePath.join(workspaceA, ".bottega", "artifacts", "ds-a");
      const dsWtARoot = NodePath.join(worktreeA, ".bottega", "artifacts", "ds-wt-a");
      const dsBRoot = NodePath.join(workspaceB, ".bottega", "artifacts", "ds-b");
      const dsPersonalRoot = NodePath.join(spaceArtifactsDir, "ds-personal");
      const docPersonalRoot = NodePath.join(spaceArtifactsDir, "doc-personal");
      const docARoot = NodePath.join(workspaceA, ".bottega", "artifacts", "doc-a");

      yield* Effect.forEach(
        [
          baseDir,
          NodePath.join(baseDir, "open-artifact", "artifacts"),
          spaceArtifactsDir,
          workspaceA,
          worktreeA,
          workspaceB,
          dsARoot,
          dsWtARoot,
          dsBRoot,
          dsPersonalRoot,
          docPersonalRoot,
          docARoot,
        ],
        (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
        { concurrency: "unbounded", discard: true },
      );

      const projA = ProjectId.make("proj-a");
      const projB = ProjectId.make("proj-b");
      const threadA = ThreadId.make("thread-folders-a");
      const threadWtA = ThreadId.make("thread-folders-wt-a");
      const threadB = ThreadId.make("thread-folders-b");

      const dsA = OpenArtifactId.make("art_folderdsa001");
      const dsWtA = OpenArtifactId.make("art_folderdsw001");
      const dsB = OpenArtifactId.make("art_folderdsb001");
      const dsPersonal = OpenArtifactId.make("art_folderdsp001");
      const docPersonal = OpenArtifactId.make("art_folderdcp001");
      const docA = OpenArtifactId.make("art_folderdoc001");
      const publishedId = OpenArtifactId.make("art_pubinfld0001");
      let createSeq = 0;

      const artifactViews = new Map<string, Record<string, unknown>>([
        [
          dsA,
          {
            id: dsA,
            title: "Workspace A DS",
            type: "design-system",
            root: dsARoot,
            folderMissing: false,
            owner: { harness: "bottega", session: threadA, workspace: workspaceA },
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          dsWtA,
          {
            id: dsWtA,
            title: "Worktree A DS",
            type: "design-system",
            root: dsWtARoot,
            folderMissing: false,
            owner: { harness: "bottega", session: threadWtA, workspace: worktreeA },
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          dsB,
          {
            id: dsB,
            title: "Workspace B DS",
            type: "design-system",
            root: dsBRoot,
            folderMissing: false,
            owner: { harness: "bottega", session: threadB, workspace: workspaceB },
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          dsPersonal,
          {
            id: dsPersonal,
            title: "Personal Space DS",
            type: "design-system",
            root: dsPersonalRoot,
            folderMissing: false,
            owner: null,
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          docPersonal,
          {
            id: docPersonal,
            title: "Personal Draft Doc",
            type: "docs",
            root: docPersonalRoot,
            folderMissing: false,
            owner: null,
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
        [
          docA,
          {
            id: docA,
            title: "Workspace A Doc",
            type: "docs",
            root: docARoot,
            folderMissing: false,
            owner: { harness: "bottega", session: threadA, workspace: workspaceA },
            pinned: false,
            createdAt: "2026-12-21T00:00:00.000Z",
            updatedAt: "2026-12-21T00:00:00.000Z",
            openedAt: null,
            thumbnail: null,
          },
        ],
      ]);

      yield* Effect.promise(() =>
        NodeFSP.writeFile(
          NodePath.join(baseDir, "open-artifact", "artifacts", `${docPersonal}.json`),
          `${JSON.stringify(artifactViews.get(docPersonal))}\n`,
          "utf8",
        ),
      );

      const harnessCalls: Array<{
        readonly name: string;
        readonly arguments: Record<string, unknown>;
      }> = [];
      let daemonCreateCount = 0;
      let onDaemonCreate: (() => Promise<void>) | undefined;
      let onHarnessPublish: (() => Promise<void>) | undefined;
      let threadAInteractionMode: "default" | "plan" = "default";

      using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => ({
        token: "test-token",
        origin: "http://127.0.0.1:9195",
        alive: () => true,
        close: async () => {},
      }));
      using _harness = vi.spyOn(Harness, "connectHarness").mockImplementation(async () => ({
        alive: () => true,
        close: () => {},
        async call(method, params) {
          if (method === "tools.list") {
            return {
              tools: ["Artifact", "ArtifactData", "ArtifactComments"].map((name) => ({ name })),
            };
          }
          if (method === "bottega.projectRoots") return { ok: true };
          if (method === "session.attach") {
            return { key: `bottega:${(params as { session: string }).session}` };
          }
          if (method === "session.detach") return {};
          if (method === "tools.call") {
            const callParams = params as {
              readonly name: string;
              readonly arguments: Record<string, unknown>;
            };
            harnessCalls.push(callParams);
            if (callParams.name === "Artifact" && callParams.arguments.action === "publish") {
              const publishedRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "pub-1");
              await NodeFSP.mkdir(publishedRoot, { recursive: true });
              artifactViews.set(publishedId, {
                id: publishedId,
                title: "Agent Mockup",
                type: "design",
                root: publishedRoot,
                folderMissing: false,
                owner: { harness: "bottega", session: threadA, workspace: workspaceA },
                pinned: false,
                createdAt: "2026-12-21T00:00:00.000Z",
                updatedAt: "2026-12-21T00:00:00.000Z",
                openedAt: null,
                thumbnail: null,
              });
              if (onHarnessPublish) {
                const hook = onHarnessPublish;
                onHarnessPublish = undefined;
                await hook();
              }
              return { url: `open-artifact://artifact/${publishedId}` };
            }
            if (callParams.name === "Artifact" && callParams.arguments.action === "quickstart") {
              return { instructions: "Use this artifact type." };
            }
            return { ok: true };
          }
          throw new Error(`Unexpected harness call: ${method}`);
        },
      }));

      const projectRows: ReadonlyArray<ProjectRow> = [
        {
          projectId: projA,
          title: "Project A",
          workspaceRoot: workspaceA,
          archivedAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
        {
          projectId: projB,
          title: "Project B",
          workspaceRoot: workspaceB,
          archivedAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
      ];

      const spaceFoldersLayer = Layer.effect(
        SpaceFolderService,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`PRAGMA foreign_keys = ON`;
          yield* Migration0005;
          return yield* makeSpaceFolderService();
        }),
      ).pipe(Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })));

      const eventBus = yield* PubSub.unbounded<{
        readonly sequence: number;
        readonly event: {
          readonly type: string;
          readonly threadId: ThreadId;
          readonly payload?: Record<string, unknown>;
        };
      }>();
      const dynamicThreadProjects = new Map<ThreadId, ProjectId>([
        [threadA, projA],
        [threadWtA, projA],
        [threadB, projB],
      ]);

      let failProjectList = false;

      const services = Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), baseDir).pipe(Layer.provide(NodeServices.layer)),
        Layer.mock(EventSinkV2)({
          latestSequence: () => Effect.succeed(0),
          stream: () => Stream.fromPubSub(eventBus) as never,
        }),
        Layer.mock(ProjectStoreV2)({
          list: () =>
            failProjectList
              ? Effect.fail(new Error("transient project store failure") as never)
              : Effect.succeed(projectRows),
          get: (id) =>
            Effect.succeed(Option.fromNullishOr(projectRows.find((p) => p.projectId === id))),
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
          getThreadShell: (id) =>
            Effect.succeed({
              ...liveThreadShell(id, {
                interactionMode: id === threadA ? threadAInteractionMode : "default",
              }),
              projectId: dynamicThreadProjects.get(id) ?? projA,
              worktreePath: id === threadWtA ? worktreeA : null,
            }),
          dispatch: (command) =>
            Effect.sync(() => {
              if (command.type === "thread.create") {
                dynamicThreadProjects.set(command.threadId, command.projectId);
              }
              return { sequence: 1 } as never;
            }),
        }),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, parsed) => {
            if (parsed.pathname === "/api/open-artifacts.artifacts") {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({ artifacts: [...artifactViews.values()] }),
                ),
              );
            }
            if (
              parsed.pathname === "/api/open-artifacts.artifact" ||
              parsed.pathname === "/api/open-artifact.artifact"
            ) {
              const id = parsed.searchParams.get("id") ?? "";
              return Effect.promise(async () => {
                let record = artifactViews.get(id);
                const diskPath = NodePath.join(baseDir, "open-artifact", "artifacts", `${id}.json`);
                try {
                  const raw = await NodeFSP.readFile(diskPath, "utf8");
                  record = JSON.parse(raw) as Record<string, unknown>;
                  artifactViews.set(id, record);
                } catch {
                  // Keep in-memory view when no on-disk JSON fixture exists.
                }
                return HttpClientResponse.fromWeb(
                  request,
                  record ? Response.json(record) : new Response("Not found", { status: 404 }),
                );
              });
            }
            if (parsed.pathname === "/api/open-artifacts.artifacts.restore") {
              const body =
                request.body._tag === "Uint8Array"
                  ? (JSON.parse(new TextDecoder().decode(request.body.body)) as { id: string })
                  : { id: "" };
              const record = artifactViews.get(body.id);
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  record ? Response.json(record) : new Response("Not found", { status: 404 }),
                ),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.artifacts.create") {
              daemonCreateCount += 1;
              const body =
                request.body._tag === "Uint8Array"
                  ? (JSON.parse(new TextDecoder().decode(request.body.body)) as {
                      type: string;
                      title?: string;
                      folder: string;
                    })
                  : { type: "design", folder: spaceArtifactsDir };
              createSeq += 1;
              const id = OpenArtifactId.make(`art_created0000${createSeq}`);
              const created = {
                id,
                title: body.title ?? `Created ${createSeq}`,
                type: body.type,
                root: body.folder,
                folderMissing: false,
                owner: null,
                pinned: false,
                createdAt: "2026-12-21T00:00:00.000Z",
                updatedAt: "2026-12-21T00:00:00.000Z",
                openedAt: null,
                thumbnail: null,
              };
              artifactViews.set(id, created);
              return Effect.promise(async () => {
                await NodeFSP.mkdir(body.folder, { recursive: true });
                await NodeFSP.writeFile(
                  NodePath.join(baseDir, "open-artifact", "artifacts", `${id}.json`),
                  `${JSON.stringify(created)}\n`,
                  "utf8",
                );
                if (onDaemonCreate) {
                  const hook = onDaemonCreate;
                  onDaemonCreate = undefined;
                  await hook();
                }
                return HttpClientResponse.fromWeb(request, Response.json(created));
              });
            }
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("Not found", { status: 404 })),
            );
          }),
        ),
        IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer)),
        NodeCrypto.layer,
        spaceFoldersLayer,
      );

      yield* Effect.gen(function* () {
        const adapter = yield* Adapter.OpenArtifact;
        const spaceFolders = yield* SpaceFolderService;

        const folderA = yield* spaceFolders.createFolder({
          projectId: projA,
          name: "Folder A",
          defaultDesignSystemId: dsA,
        });
        const folderAChild = yield* spaceFolders.createFolder({
          projectId: projA,
          name: "Folder A Child",
          parentId: folderA.id,
        });
        const folderAWorktreeChild = yield* spaceFolders.createFolder({
          projectId: projA,
          name: "Folder A Worktree Child",
          parentId: folderA.id,
          defaultDesignSystemId: dsWtA,
        });
        const folderB = yield* spaceFolders.createFolder({
          projectId: projB,
          name: "Folder B",
          defaultDesignSystemId: dsB,
        });
        const personalFolder = yield* spaceFolders.createFolder({
          projectId: null,
          name: "Personal Drafts",
          defaultDesignSystemId: dsPersonal,
        });

        // 1. createArtifact validates folderId (same project) and designSystemId (compatible with project) before calling daemon.
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              folderId: SpaceFolderId.make("sfld_missing001"),
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "not_found" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              folderId: folderB.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              folderId: folderA.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              designSystemId: docA,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              designSystemId: dsB,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              designSystemId: dsA,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        // Nested designOptions.designSystemId and inaccessible worktree DS are rejected (F2).
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              designOptions: { designSystemId: dsB },
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* adapter
            .createArtifact({
              type: "design",
              projectId: projA,
              designSystemId: dsWtA,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(daemonCreateCount).toBe(0);

        // 2. createArtifact assigns folder membership, resolves workspace-accessible inherited folder defaults
        //    (skipping inaccessible worktree defaults to reach accessible ancestor), and respects overrides/opt-outs (F2).
        const createdDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Launch Hero",
          projectId: projA,
          folderId: folderA.id,
          designSystemId: dsA,
          designOptions: { style: "stripe" },
        });
        const createdSlides = yield* adapter.createArtifact({
          type: "slides",
          title: "Launch Deck",
          folderId: personalFolder.id,
          designSystemId: dsPersonal,
        });
        const inheritedDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Inherited Child Design",
          projectId: projA,
          folderId: folderAChild.id,
        });
        const inheritedSkippingWorktreeDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Skipped Worktree DS",
          projectId: projA,
          folderId: folderAWorktreeChild.id,
        });
        const inheritedSlides = yield* adapter.createArtifact({
          type: "slides",
          title: "Inherited Child Slides",
          projectId: projA,
          folderId: folderAChild.id,
        });
        const optedOutNullDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Opted Out Null",
          projectId: projA,
          folderId: folderA.id,
          designSystemId: null,
        });
        const optedOutStyleNoneDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Opted Out Style None",
          projectId: projA,
          folderId: folderA.id,
          designOptions: { style: "none" },
        });
        const overriddenDesign = yield* adapter.createArtifact({
          type: "design",
          title: "Overridden With Personal DS",
          projectId: projA,
          folderId: folderA.id,
          designSystemId: dsPersonal,
        });

        const snapshotAfterCreate = yield* spaceFolders.list();
        expect(
          snapshotAfterCreate.memberships
            .filter((m) => m.folderId === folderA.id)
            .map((m) => m.itemKey)
            .sort(),
        ).toEqual(
          [
            createdDesign.id,
            optedOutNullDesign.id,
            optedOutStyleNoneDesign.id,
            overriddenDesign.id,
          ].sort(),
        );
        expect(
          snapshotAfterCreate.memberships
            .filter((m) => m.folderId === folderAChild.id)
            .map((m) => m.itemKey)
            .sort(),
        ).toEqual([inheritedDesign.id, inheritedSlides.id].sort());
        expect(
          snapshotAfterCreate.memberships
            .filter((m) => m.folderId === personalFolder.id)
            .map((m) => m.itemKey),
        ).toEqual([createdSlides.id]);

        const pendingJson = JSON.parse(
          yield* Effect.promise(() =>
            NodeFSP.readFile(
              NodePath.join(baseDir, "open-artifact", "pending-design-options.json"),
              "utf8",
            ),
          ),
        ) as {
          readonly version: number;
          readonly entries: ReadonlyArray<{
            readonly id: string;
            readonly options?: { readonly style?: string; readonly designSystemId?: string };
            readonly artifactType?: string;
          }>;
        };
        expect(pendingJson.entries.find((entry) => entry.id === createdDesign.id)).toMatchObject({
          options: { style: "stripe", designSystemId: dsA },
        });
        expect(pendingJson.entries.find((entry) => entry.id === createdSlides.id)).toMatchObject({
          artifactType: "slides",
          options: { designSystemId: dsPersonal },
        });
        expect(pendingJson.entries.find((entry) => entry.id === inheritedDesign.id)).toMatchObject({
          options: { designSystemId: dsA },
        });
        expect(
          pendingJson.entries.find((entry) => entry.id === inheritedSkippingWorktreeDesign.id),
        ).toMatchObject({
          options: { designSystemId: dsA },
        });
        expect(pendingJson.entries.find((entry) => entry.id === inheritedSlides.id)).toMatchObject({
          artifactType: "slides",
          options: { designSystemId: dsA },
        });
        expect(
          pendingJson.entries.find((entry) => entry.id === optedOutNullDesign.id),
        ).toBeUndefined();
        expect(
          pendingJson.entries.find((entry) => entry.id === optedOutStyleNoneDesign.id),
        ).toEqual({
          id: optedOutStyleNoneDesign.id,
          options: { style: "none" },
          threadId: null,
        });
        expect(pendingJson.entries.find((entry) => entry.id === overriddenDesign.id)).toMatchObject(
          {
            options: { designSystemId: dsPersonal },
          },
        );

        // resolveChat({ mode: "new" }) surfaces authorized pendingDesignOptions for first Ask Agent seeding
        // without consuming the store entry so in-canvas comment replay continues working.
        const resolvedInheritedDesign = yield* adapter.resolveChat({
          id: inheritedDesign.id,
          mode: "new",
        });
        expect(resolvedInheritedDesign.pendingDesignOptions).toEqual({
          designSystemId: dsA,
          artifactId: inheritedDesign.id,
        });
        const resolvedPersonalSlides = yield* adapter.resolveChat({
          id: createdSlides.id,
          mode: "new",
          projectId: projA,
        });
        expect(resolvedPersonalSlides.pendingDesignOptions).toEqual({
          designSystemId: dsPersonal,
          artifactId: createdSlides.id,
        });
        const pendingAfterResolve = JSON.parse(
          yield* Effect.promise(() =>
            NodeFSP.readFile(
              NodePath.join(baseDir, "open-artifact", "pending-design-options.json"),
              "utf8",
            ),
          ),
        ) as {
          readonly entries: ReadonlyArray<{
            readonly id: string;
            readonly threadId: string | null;
          }>;
        };
        expect(
          pendingAfterResolve.entries.find((entry) => entry.id === inheritedDesign.id)?.threadId,
        ).toBe(resolvedInheritedDesign.threadId);
        expect(
          pendingAfterResolve.entries.find((entry) => entry.id === createdSlides.id)?.threadId,
        ).toBe(resolvedPersonalSlides.threadId);

        // 3. publish with invalid, unknown, or cross-project folder_id fails before calling daemon.
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              type_url: "open-artifact://type/design",
              folder_id: "not-a-folder-id",
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "invalid_folder" });
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              type_url: "open-artifact://type/design",
              folder_id: SpaceFolderId.make("sfld_missing001"),
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "folder_not_found" });
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              type_url: "open-artifact://type/design",
              folder_id: folderB.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "folder_not_found" });
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              type_url: "open-artifact://type/design",
              folder_id: personalFolder.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "folder_not_found" });
        // Updating an existing artifact URL with folder_id is rejected before daemon call (F5).
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              url: `open-artifact://artifact/${docA}`,
              files: { "notes.txt": "updated" },
              folder_id: folderA.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "folder_update_unsupported" });
        // Plan mode blocks publish with folder_id before daemon call (F5).
        threadAInteractionMode = "plan";
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "publish",
              type_url: "open-artifact://type/design",
              folder_id: folderA.id,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "plan_mode_readonly" });
        threadAInteractionMode = "default";
        expect(harnessCalls).toHaveLength(0);

        // 3b. read-captions and coverage confine file/meta/out/source to workspace, block symlink
        // escapes, and require write permission when read-captions writes an `out` transcript.
        const captionsInWs = NodePath.join(workspaceA, "captions.vtt");
        const metaInWs = NodePath.join(workspaceA, "video.meta.json");
        const outsideFile = NodePath.join(workspaceB, "outside.vtt");
        const outsideOut = NodePath.join(workspaceB, "escaped-out.txt");
        const symlinkDirToB = NodePath.join(workspaceA, "escape-dir");
        const symlinkFileToB = NodePath.join(workspaceA, "escape-file.txt");
        yield* Effect.promise(async () => {
          await NodeFSP.writeFile(captionsInWs, "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHi\n");
          await NodeFSP.writeFile(metaInWs, '{"title":"Episode 1"}\n');
          await NodeFSP.writeFile(outsideFile, "WEBVTT\n");
          await NodeFSP.writeFile(outsideOut, "secret\n");
          await NodeFSP.symlink(workspaceB, symlinkDirToB);
          await NodeFSP.symlink(outsideOut, symlinkFileToB);
        });
        const validOutInWs = NodePath.join(workspaceA, "nested", "transcript.txt");
        const docUrlA = `open-artifact://artifact/${docA}`;

        for (const badCall of [
          {
            name: "read-captions",
            args: { file: outsideFile, out: validOutInWs },
          },
          {
            name: "read-captions",
            args: { file: captionsInWs, meta: outsideFile, out: validOutInWs },
          },
          {
            name: "read-captions",
            args: { file: captionsInWs, out: outsideOut },
          },
          {
            name: "read-captions",
            args: { file: captionsInWs, out: NodePath.join(symlinkDirToB, "sub", "out.txt") },
          },
          {
            name: "read-captions",
            args: { file: captionsInWs, out: symlinkFileToB },
          },
          {
            name: "coverage",
            args: { tab: "main", source: outsideFile },
          },
          {
            name: "coverage",
            args: { tab: "main", source: symlinkFileToB },
          },
        ]) {
          expect(
            yield* adapter
              .call(threadA, "Artifact", {
                action: "call",
                url: docUrlA,
                name: badCall.name,
                args: badCall.args,
              })
              .pipe(Effect.flip),
          ).toMatchObject({ reason: "outside_workspace" });
        }

        // Plan mode rejects read-captions when writing `out`, while allowing read-only `meta` lookup.
        threadAInteractionMode = "plan";
        expect(
          yield* adapter
            .call(threadA, "Artifact", {
              action: "call",
              url: docUrlA,
              name: "read-captions",
              args: { file: captionsInWs, out: validOutInWs },
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "plan_mode_readonly" });
        expect(harnessCalls).toHaveLength(0);
        yield* adapter.call(threadA, "Artifact", {
          action: "call",
          url: docUrlA,
          name: "read-captions",
          args: { meta: metaInWs },
        });
        expect(harnessCalls).toHaveLength(1);
        threadAInteractionMode = "default";

        // Valid in-workspace read-captions (creating nested parent dir) and coverage pass canonical paths.
        const realWorkspaceA = yield* Effect.promise(() => NodeFSP.realpath(workspaceA));
        yield* adapter.call(threadA, "Artifact", {
          action: "call",
          url: docUrlA,
          name: "read-captions",
          args: { file: captionsInWs, meta: metaInWs, out: validOutInWs },
        });
        expect(harnessCalls.at(-1)?.arguments).toMatchObject({
          action: "call",
          name: "read-captions",
          args: {
            file: NodePath.join(realWorkspaceA, "captions.vtt"),
            meta: NodePath.join(realWorkspaceA, "video.meta.json"),
            out: NodePath.join(realWorkspaceA, "nested", "transcript.txt"),
          },
        });
        yield* adapter.call(threadA, "Artifact", {
          action: "call",
          url: docUrlA,
          name: "coverage",
          args: { tab: "main", source: captionsInWs },
        });
        expect(harnessCalls.at(-1)?.arguments).toMatchObject({
          action: "call",
          name: "coverage",
          args: {
            tab: "main",
            source: NodePath.join(realWorkspaceA, "captions.vtt"),
          },
        });
        harnessCalls.length = 0;

        // 4. publish with valid same-project folder_id strips folder_id before daemon call and assigns the created artifact.
        const published = yield* adapter.call(threadA, "Artifact", {
          action: "publish",
          type_url: "open-artifact://type/design",
          title: "Agent Mockup",
          folder_id: folderA.id,
        });
        expect(published).toMatchObject({
          url: `open-artifact://artifact/${publishedId}`,
          folder_id: folderA.id,
        });
        expect(harnessCalls[0]?.arguments).not.toHaveProperty("folder_id");
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === publishedId)?.folderId,
        ).toBe(folderA.id);

        // 5. quickstart for design/slides resolves same-project folder/inherited default DS and strips folder_id.
        const qsDesignFolderA = yield* adapter.call(threadA, "Artifact", {
          action: "quickstart",
          type_url: "open-artifact://type/design",
          folder_id: folderA.id,
        });
        expect(harnessCalls.at(-1)?.arguments).not.toHaveProperty("folder_id");
        expect(qsDesignFolderA).toMatchObject({
          instructions: "Use this artifact type.",
          default_design_system: {
            artifact_id: dsA,
            url: `open-artifact://artifact/${dsA}`,
            title: "Workspace A DS",
            source: "folder",
            source_folder_id: folderA.id,
          },
        });

        // Inherited folder default resolves along ancestor chain for slides.
        const qsSlidesChild = yield* adapter.call(threadA, "Artifact", {
          action: "quickstart",
          type_url: "open-artifact://type/slides",
          folder_id: folderAChild.id,
        });
        expect(qsSlidesChild).toMatchObject({
          default_design_system: {
            artifact_id: dsA,
            url: `open-artifact://artifact/${dsA}`,
            title: "Workspace A DS",
            source: "inherited",
            source_folder_id: folderA.id,
          },
        });

        // Omitted folder_id, cross-project folder_id, personal folder_id, or non-design/slides types never attach default_design_system.
        for (const args of [
          { action: "quickstart", type_url: "open-artifact://type/design" },
          { action: "quickstart", type_url: "open-artifact://type/slides", folder_id: folderB.id },
          {
            action: "quickstart",
            type_url: "open-artifact://type/design",
            folder_id: personalFolder.id,
          },
          { action: "quickstart", type_url: "open-artifact://type/docs", folder_id: folderA.id },
        ]) {
          const qs = yield* adapter.call(threadA, "Artifact", args);
          expect(qs).not.toHaveProperty("default_design_system");
        }

        // 6. Read-only access to unowned personal Space draft DS is allowed; writes and foreign project DS reads are denied.
        const personalDsUrl = `open-artifact://artifact/${dsPersonal}`;
        const foreignDsUrl = `open-artifact://artifact/${dsB}`;
        expect(
          yield* adapter.call(threadA, "Artifact", { action: "read", url: personalDsUrl }),
        ).toEqual({ ok: true });
        expect(
          yield* adapter.call(threadA, "ArtifactData", { action: "get", url: personalDsUrl }),
        ).toEqual({ ok: true });
        expect(
          yield* adapter
            .call(threadA, "ArtifactData", { action: "set", url: personalDsUrl })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "outside_thread" });
        expect(
          yield* adapter
            .call(threadA, "Artifact", { action: "read", url: foreignDsUrl })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "outside_thread" });

        // 7. Partial-failure resilience: if target folder disappears mid-create or mid-publish,
        //    the created artifact, library notification, and pending design options are preserved (F6).
        const libraryEvents = yield* Queue.unbounded<string | undefined>();
        const subscribed = yield* Deferred.make<void>();
        const subscriptionFiber = yield* adapter.subscribeLibrary("test-session").pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              yield* Queue.offer(libraryEvents, event.id);
              yield* Deferred.succeed(subscribed, undefined);
            }),
          ),
          Effect.forkScoped,
        );
        yield* Deferred.await(subscribed);
        expect(yield* Queue.take(libraryEvents)).toBeUndefined();

        const ephemeralCreateFolder = yield* spaceFolders.createFolder({
          projectId: projA,
          name: "Ephemeral Create Folder",
          defaultDesignSystemId: dsA,
        });
        const createReached = Promise.withResolvers<void>();
        const createProceed = Promise.withResolvers<void>();
        onDaemonCreate = async () => {
          createReached.resolve();
          await createProceed.promise;
        };
        const createFiber = yield* adapter
          .createArtifact({
            type: "design",
            title: "Survived Folder Delete",
            projectId: projA,
            folderId: ephemeralCreateFolder.id,
          })
          .pipe(Effect.forkChild);
        yield* Effect.promise(() => createReached.promise);
        yield* spaceFolders.deleteFolder({ id: ephemeralCreateFolder.id });
        createProceed.resolve();
        const createdDespiteDeletedFolder = yield* Fiber.join(createFiber);
        expect(createdDespiteDeletedFolder.title).toBe("Survived Folder Delete");
        expect(yield* Queue.take(libraryEvents)).toBe(createdDespiteDeletedFolder.id);
        const pendingAfterPartial = JSON.parse(
          yield* Effect.promise(() =>
            NodeFSP.readFile(
              NodePath.join(baseDir, "open-artifact", "pending-design-options.json"),
              "utf8",
            ),
          ),
        ) as {
          readonly entries: ReadonlyArray<{
            readonly id: string;
            readonly options?: { readonly designSystemId?: string };
          }>;
        };
        expect(
          pendingAfterPartial.entries.find((entry) => entry.id === createdDespiteDeletedFolder.id),
        ).toMatchObject({
          options: { designSystemId: dsA },
        });
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.itemKey === createdDespiteDeletedFolder.id,
          ),
        ).toBeUndefined();

        const ephemeralPublishFolder = yield* spaceFolders.createFolder({
          projectId: projA,
          name: "Ephemeral Publish Folder",
        });
        const publishReached = Promise.withResolvers<void>();
        const publishProceed = Promise.withResolvers<void>();
        onHarnessPublish = async () => {
          publishReached.resolve();
          await publishProceed.promise;
        };
        const publishFiber = yield* adapter
          .call(threadA, "Artifact", {
            action: "publish",
            type_url: "open-artifact://type/design",
            title: "Published Despite Folder Delete",
            folder_id: ephemeralPublishFolder.id,
          })
          .pipe(Effect.forkChild);
        yield* Effect.promise(() => publishReached.promise);
        yield* spaceFolders.deleteFolder({ id: ephemeralPublishFolder.id });
        publishProceed.resolve();
        const publishedDespiteDeletedFolder = yield* Fiber.join(publishFiber);
        expect(publishedDespiteDeletedFolder).toMatchObject({
          url: `open-artifact://artifact/${publishedId}`,
        });
        expect(publishedDespiteDeletedFolder).not.toHaveProperty("folder_id");
        expect(typeof publishedDespiteDeletedFolder.folder_assignment_warning).toBe("string");
        expect(yield* Queue.take(libraryEvents)).toBe(publishedId);

        // 8. Reconciling artifact ownership/project changes clears mismatched folder memberships (F11):
        //    (a) adopting a filed personal draft into Project A removes its personalFolder membership;
        //    (b) moving an owning thread from Project A to Project B removes its folderA membership.
        yield* spaceFolders.moveItems({
          folderId: personalFolder.id,
          items: [{ kind: "artifact", artifactId: docPersonal }],
        });
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docPersonal)?.folderId,
        ).toBe(personalFolder.id);
        yield* adapter.resolveChat({ id: docPersonal, mode: "new", projectId: projA });
        expect(yield* Queue.take(libraryEvents)).toBe(docPersonal);
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docPersonal),
        ).toBeUndefined();

        yield* spaceFolders.moveItems({
          folderId: folderA.id,
          items: [{ kind: "artifact", artifactId: docA }],
        });
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docA)?.folderId,
        ).toBe(folderA.id);

        // Failed projects.list() during thread.metadata-updated must NOT wipe valid memberships (F15).
        failProjectList = true;
        yield* PubSub.publish(eventBus, {
          sequence: 2,
          event: {
            type: "thread.metadata-updated",
            threadId: threadA,
            payload: { projectId: projA },
          },
        });
        expect(yield* Queue.take(libraryEvents)).toBeUndefined();
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docA)?.folderId,
        ).toBe(folderA.id);
        failProjectList = false;

        // Moving the owning thread from Project A to Project B clears stale folderA membership (F11).
        dynamicThreadProjects.set(threadA, projB);
        yield* PubSub.publish(eventBus, {
          sequence: 3,
          event: {
            type: "thread.metadata-updated",
            threadId: threadA,
            payload: { projectId: projB },
          },
        });
        expect(yield* Queue.take(libraryEvents)).toBeUndefined();
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docA),
        ).toBeUndefined();

        // Restoring an artifact whose owning thread moved while trashed reconciles stale membership (F11).
        dynamicThreadProjects.set(threadA, projA);
        yield* spaceFolders.moveItems({
          folderId: folderA.id,
          items: [{ kind: "artifact", artifactId: docA }],
        });
        dynamicThreadProjects.set(threadA, projB);
        yield* adapter.restoreArtifact({ id: docA });
        expect(yield* Queue.take(libraryEvents)).toBe(docA);
        expect(
          (yield* spaceFolders.list()).memberships.find((m) => m.itemKey === docA),
        ).toBeUndefined();
        yield* Fiber.interrupt(subscriptionFiber);
      }).pipe(Effect.provide(Adapter.layer.pipe(Layer.provideMerge(services))));
    }),
);

it.effect(
  "forwards bottegaProjectRoots, fails closed when projects.list fails, and guards cross-thread 3rd-column feedback",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "artifact-adapter-guard-")),
      );
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => NodeFSP.rm(tmp, { recursive: true, force: true })),
      );
      const workspaceA = NodePath.join(tmp, "project-a");
      const nestedSubproject = NodePath.join(workspaceA, "apps", "nested");
      const workspaceB = NodePath.join(tmp, "project-b");
      const activeRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "doc-active");
      const archivedRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "doc-archived");
      const settledRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "doc-settled");
      const unownedRoot = NodePath.join(workspaceA, ".bottega", "artifacts", "doc-unowned");
      yield* Effect.forEach(
        [
          workspaceA,
          nestedSubproject,
          workspaceB,
          activeRoot,
          archivedRoot,
          settledRoot,
          unownedRoot,
        ],
        (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
        { concurrency: "unbounded", discard: true },
      );

      const projA = ProjectId.make("proj-a");
      const projNested = ProjectId.make("proj-nested");
      const projB = ProjectId.make("proj-b");
      const ownerActive = ThreadId.make("thread-active-owner");
      const viewerSibling = ThreadId.make("thread-active-sibling");
      const ownerArchived = ThreadId.make("thread-archived-owner");
      const ownerSettled = ThreadId.make("thread-settled-owner");

      const artActive = OpenArtifactId.make("art_active000001");
      const artArchived = OpenArtifactId.make("art_archived0002");
      const artSettled = OpenArtifactId.make("art_settled00003");
      const artUnowned = OpenArtifactId.make("art_unowned00004");

      const projectRows: ReadonlyArray<ProjectRow> = [
        {
          projectId: projA,
          title: "Project A",
          workspaceRoot: workspaceA,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
        {
          projectId: projNested,
          title: "Nested App",
          workspaceRoot: nestedSubproject,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
        {
          projectId: projB,
          title: "Project B",
          workspaceRoot: workspaceB,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as ProjectRow,
      ];

      const artifactRecords: Record<
        string,
        {
          readonly id: typeof OpenArtifactId.Type;
          readonly title: string;
          readonly type: "docs";
          readonly root: string;
          readonly owner: {
            readonly harness: "bottega";
            readonly session: ThreadId;
            readonly workspace: string;
          } | null;
          readonly createdAt: string;
          readonly updatedAt: string;
        }
      > = {
        [artActive]: {
          id: artActive,
          title: "Active Owner Doc",
          type: "docs",
          root: activeRoot,
          owner: { harness: "bottega", session: ownerActive, workspace: workspaceA },
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        [artArchived]: {
          id: artArchived,
          title: "Archived Owner Doc",
          type: "docs",
          root: archivedRoot,
          owner: { harness: "bottega", session: ownerArchived, workspace: workspaceA },
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        [artSettled]: {
          id: artSettled,
          title: "Settled Owner Doc",
          type: "docs",
          root: settledRoot,
          owner: { harness: "bottega", session: ownerSettled, workspace: workspaceA },
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        [artUnowned]: {
          id: artUnowned,
          title: "Unowned Space Doc",
          type: "docs",
          root: unownedRoot,
          owner: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      };

      let failProjectList = false;
      const attachedSessions: string[] = [];
      const capturedToolCalls: Array<Record<string, unknown>> = [];
      const syncedProjectRoots: Array<ReadonlyArray<string> | null> = [];
      let capturedBridge: Parameters<FeedbackAuthorization["Service"]["setBridge"]>[0] = null;
      const eventBus = yield* PubSub.unbounded<{
        readonly sequence: number;
        readonly event: { readonly type: string; readonly threadId?: ThreadId };
      }>();
      const projectEventBus = yield* PubSub.unbounded<
        | { readonly kind: "event"; readonly sequence: number; readonly type: string }
        | { readonly kind: "fail" }
      >();
      const worktreeNested = NodePath.join(workspaceA, "worktrees", "wt-archived");
      const wtArtifactRoot = NodePath.join(worktreeNested, ".bottega", "artifacts", "wt-doc");
      yield* Effect.promise(() => NodeFSP.mkdir(wtArtifactRoot, { recursive: true }));
      const artWorktree = OpenArtifactId.make("art_worktree0005");
      const ownerWorktreeArchived = ThreadId.make("thread-wt-archived");
      const dynamicThreads = new Map<ThreadId, OrchestrationV2ThreadShell>();
      let testBaseDir = "";
      const startupOrder: string[] = [];
      let currentAppSequence = 41;
      const streamAfterSequences: Array<number | undefined> = [];
      let projectRootsRpcMode: "ok" | "fail-non-null" | "fail-all" = "ok";
      let daemonStarts = 0;
      let daemonCloses = 0;
      const initialProjectStreamReady = yield* Deferred.make<void>();
      let onNextNullRoots: (() => void) | null = null;
      let nextResubscribeDeferred: Deferred.Deferred<void> | null = null;

      using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => {
        daemonStarts += 1;
        let open = true;
        return {
          token: "unused",
          origin: "http://127.0.0.1:9199",
          alive: () => open,
          close: async () => {
            if (open) {
              open = false;
              daemonCloses += 1;
            }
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
            case "bottega.projectRoots": {
              const roots = (params as { projectRoots: ReadonlyArray<string> | null }).projectRoots;
              if (
                projectRootsRpcMode === "fail-all" ||
                (projectRootsRpcMode === "fail-non-null" && roots !== null)
              ) {
                throw new Error("simulated projectRoots RPC failure");
              }
              syncedProjectRoots.push(roots);
              if (roots === null && onNextNullRoots) {
                const notify = onNextNullRoots;
                onNextNullRoots = null;
                notify();
              }
              return { ok: true };
            }
            case "session.attach": {
              const session = (params as { session: string }).session;
              attachedSessions.push(session);
              return { key: `bottega:${session}` };
            }
            case "session.detach":
              return {};
            case "tools.call":
              capturedToolCalls.push(params as Record<string, unknown>);
              return { ok: true };
            default:
              throw new Error(`Unexpected harness call: ${method}`);
          }
        },
      }));

      const services = Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), { prefix: "artifact-adapter-guard-" }).pipe(
          Layer.provide(NodeServices.layer),
        ),
        Layer.mock(EventSinkV2)({
          latestSequence: () => Effect.succeed(0),
          stream: () => Stream.fromPubSub(eventBus) as never,
        }),
        Layer.mock(OrchestrationEventStore)({
          eventLogId: "test-event-log",
          holdsCursor: () => true,
          latestApplicationSequence: Effect.sync(() => {
            startupOrder.push("latestApplicationSequence");
            return currentAppSequence;
          }),
          streamApplicationEvents: (input) => {
            streamAfterSequences.push(input?.afterSequence);
            return Stream.unwrap(
              Effect.gen(function* () {
                const subscription = yield* PubSub.subscribe(projectEventBus);
                if (streamAfterSequences.length === 1) {
                  yield* Deferred.succeed(initialProjectStreamReady, undefined);
                } else if (streamAfterSequences.length > 1 && nextResubscribeDeferred) {
                  const ready = nextResubscribeDeferred;
                  nextResubscribeDeferred = null;
                  yield* Deferred.succeed(ready, undefined);
                }
                return Stream.fromSubscription(subscription).pipe(
                  Stream.mapEffect((message) =>
                    message.kind === "fail"
                      ? Effect.fail(new Error("simulated project stream failure") as never)
                      : Effect.succeed({ sequence: message.sequence, type: message.type }),
                  ),
                );
              }),
            ) as never;
          },
        }),
        Layer.mock(ProjectStoreV2)({
          list: () => {
            startupOrder.push("projects.list");
            return failProjectList
              ? Effect.fail(new Error("project store offline") as never)
              : Effect.succeed(projectRows);
          },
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
          setBridge: (bridge) => {
            capturedBridge = bridge;
          },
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
          dispatch: (command: OrchestrationV2ServerCommand) =>
            Effect.sync(() => {
              if (command.type === "thread.create") {
                dynamicThreads.set(command.threadId, {
                  ...liveThreadShell(command.threadId),
                  projectId: command.projectId,
                  title: command.title,
                  worktreePath: command.worktreePath ?? null,
                });
              }
              return { sequence: 1 } as never;
            }),
          getThreadShell: (id) => {
            const dynamic = dynamicThreads.get(id);
            if (dynamic) return Effect.succeed(dynamic);
            const base = {
              ...liveThreadShell(id),
              projectId: projA,
              worktreePath: null,
            };
            if (id === ownerWorktreeArchived) {
              return Effect.succeed({
                ...base,
                title: "Archived Worktree Owner",
                worktreePath: worktreeNested,
                archivedAt: DateTime.makeUnsafe("2026-01-02T00:00:00Z"),
              });
            }
            if (id === ownerArchived) {
              return Effect.succeed({
                ...base,
                title: "Archived Owner",
                archivedAt: DateTime.makeUnsafe("2026-01-02T00:00:00Z"),
              });
            }
            if (id === ownerSettled) {
              return Effect.succeed({
                ...base,
                title: "Settled Owner",
                settledAt: DateTime.makeUnsafe("2026-01-02T00:00:00Z"),
              });
            }
            if (id === ThreadId.make("thread-deleted-owner")) {
              return Effect.succeed(null);
            }
            return Effect.succeed(base);
          },
        }),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, parsed) => {
            if (
              parsed.pathname === "/api/open-artifacts.artifacts" ||
              parsed.pathname === "/api/open-artifact.artifacts"
            ) {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({ artifacts: Object.values(artifactRecords) }),
                ),
              );
            }
            const id = parsed.searchParams.get("id") ?? "";
            return Effect.promise(async () => {
              let record: unknown = artifactRecords[id];
              if (testBaseDir && id === artWorktree) {
                const diskPath = NodePath.join(
                  testBaseDir,
                  "open-artifact",
                  "artifacts",
                  `${id}.json`,
                );
                try {
                  record = JSON.parse(await NodeFSP.readFile(diskPath, "utf8"));
                } catch {
                  // Fall back to in-memory record if not written yet.
                }
              }
              return HttpClientResponse.fromWeb(
                request,
                record ? Response.json(record) : new Response("not found", { status: 404 }),
              );
            });
          }),
        ),
        IdAllocator.layer,
      );

      yield* Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        testBaseDir = config.baseDir;
        const adapter = yield* Adapter.OpenArtifact;

        // 1. Authoritative projectRoots sync captures event cursor before the initial snapshot (F3).
        yield* Deferred.await(initialProjectStreamReady);
        expect(startupOrder.indexOf("latestApplicationSequence")).toBe(0);
        expect(startupOrder.indexOf("projects.list")).toBeGreaterThan(0);
        expect(streamAfterSequences).toEqual([41]);
        expect(
          yield* adapter.call(viewerSibling, "Artifact", { action: "list", scope: "mine" }),
        ).toEqual({ ok: true });
        expect(syncedProjectRoots[0]).toEqual([workspaceA, nestedSubproject, workspaceB]);
        expect(capturedToolCalls.at(-1)).toMatchObject({
          name: "Artifact",
          arguments: { action: "list", scope: "mine" },
          caller: { session: viewerSibling, workspace: workspaceA },
          bottegaProjectRoots: [workspaceA, nestedSubproject, workspaceB],
        });

        // 2. When projects.list() fails, workspace-scoped authorization and daemon calls fail closed.
        failProjectList = true;
        expect(
          yield* adapter
            .call(viewerSibling, "Artifact", { action: "list", scope: "mine" })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "unavailable" });
        expect(
          yield* adapter
            .call(viewerSibling, "Artifact", {
              action: "read",
              url: `open-artifact://artifact/${artActive}`,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "outside_thread" });
        expect(
          yield* adapter.isArtifactAuthorizedForThread({
            threadId: viewerSibling,
            artifactId: artActive,
          }),
        ).toBe(false);
        expect(
          yield* adapter.listAuthorizedArtifactsForThread(viewerSibling).pipe(Effect.flip),
        ).toMatchObject({ code: "unavailable" });
        failProjectList = false;

        // 3. Cross-thread 3rd-column feedback inspects owner state and includes tabId; pre-persistence
        //    checkOwnerThread enforces the same boundary for direct/tunnel previews (F1, F5).
        expect(capturedBridge).not.toBeNull();
        expect(
          yield* Effect.promise(() =>
            capturedBridge!.checkOwnerThread!({ threadId: ownerActive, artifactId: artActive }),
          ),
        ).toEqual({ action: "forward" });
        expect(
          yield* Effect.promise(() =>
            capturedBridge!.checkOwnerThread!({ threadId: ownerSettled, artifactId: artSettled }),
          ),
        ).toMatchObject({ action: "block", status: 409, body: { code: "thread_settled" } });
        expect(
          yield* Effect.promise(() =>
            capturedBridge!.checkOwnerThread!({ threadId: ownerArchived, artifactId: artArchived }),
          ),
        ).toMatchObject({ action: "block", status: 409, body: { code: "thread_archived" } });
        expect(
          yield* Effect.promise(() =>
            capturedBridge!.checkOwnerThread!({
              threadId: ThreadId.make("thread-deleted-owner"),
              artifactId: artUnowned,
            }),
          ),
        ).toMatchObject({ action: "block", status: 409, body: { code: "no_owner_conversation" } });

        const sessionEvents = yield* Queue.unbounded<{
          readonly reason: string;
          readonly threadId?: ThreadId | null | undefined;
          readonly tabId?: string | undefined;
        }>();
        const subscribed = yield* Deferred.make<void>();
        const subscriptionFiber = yield* adapter.subscribeLibrary("viewer-session").pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              yield* Queue.offer(sessionEvents, {
                reason: event.reason,
                threadId: event.threadId,
                tabId: event.tabId,
              });
              yield* Deferred.succeed(subscribed, undefined);
            }),
          ),
          Effect.forkScoped,
        );
        yield* Deferred.await(subscribed);
        expect(yield* Queue.take(sessionEvents)).toMatchObject({ reason: "library" });

        // Project lifecycle event refreshes synced daemon projectRoots, and sync RPC failure
        // invalidates to fail-closed `null` or drops the stale connection if invalidation fails (F3).
        yield* PubSub.publish(projectEventBus, {
          kind: "event",
          sequence: 42,
          type: "project.created",
        });
        expect(yield* Queue.take(sessionEvents)).toMatchObject({ reason: "library" });
        expect(syncedProjectRoots.length).toBeGreaterThanOrEqual(2);

        projectRootsRpcMode = "fail-non-null";
        yield* PubSub.publish(projectEventBus, {
          kind: "event",
          sequence: 43,
          type: "project.created",
        });
        expect(yield* Queue.take(sessionEvents)).toMatchObject({ reason: "library" });
        expect(syncedProjectRoots.at(-1)).toBeNull();

        const startsBeforeDrop = daemonStarts;
        const closesBeforeDrop = daemonCloses;
        projectRootsRpcMode = "fail-all";
        yield* PubSub.publish(projectEventBus, {
          kind: "event",
          sequence: 44,
          type: "project.deleted",
        });
        expect(yield* Queue.take(sessionEvents)).toMatchObject({ reason: "library" });
        expect(daemonCloses).toBe(closesBeforeDrop + 1);

        // Next call transparently reconnects to a fresh daemon and syncs fresh projectRoots.
        projectRootsRpcMode = "ok";
        expect(
          yield* adapter.call(viewerSibling, "Artifact", { action: "list", scope: "mine" }),
        ).toEqual({ ok: true });
        expect(daemonStarts).toBe(startsBeforeDrop + 1);
        expect(syncedProjectRoots.at(-1)).toEqual([workspaceA, nestedSubproject, workspaceB]);

        // Project lifecycle stream failure invalidates daemon roots, backs off, captures a fresh
        // cursor before re-syncing, resubscribes, and observes subsequent project events (F3).
        currentAppSequence = 45;
        startupOrder.length = 0;
        const invalidatedAfterStreamError = new Promise<void>((resolve) => {
          onNextNullRoots = resolve;
        });
        const resubscribedAfterStreamError = yield* Deferred.make<void>();
        nextResubscribeDeferred = resubscribedAfterStreamError;

        yield* PubSub.publish(projectEventBus, { kind: "fail" });
        yield* Effect.promise(() => invalidatedAfterStreamError);
        expect(syncedProjectRoots.at(-1)).toBeNull();

        yield* TestClock.adjust("250 millis");
        yield* Deferred.await(resubscribedAfterStreamError);
        expect(streamAfterSequences).toEqual([41, 45]);
        expect(startupOrder.indexOf("latestApplicationSequence")).toBe(0);
        expect(startupOrder.indexOf("projects.list")).toBeGreaterThan(0);
        expect(syncedProjectRoots.at(-1)).toEqual([workspaceA, nestedSubproject, workspaceB]);

        const syncsBeforePostRecovery = syncedProjectRoots.length;
        yield* PubSub.publish(projectEventBus, {
          kind: "event",
          sequence: 46,
          type: "project.created",
        });
        expect(yield* Queue.take(sessionEvents)).toMatchObject({ reason: "library" });
        expect(syncedProjectRoots.length).toBeGreaterThan(syncsBeforePostRecovery);

        const activeDecision = yield* Effect.promise(() =>
          capturedBridge!.inspectSend({
            artifactId: artActive,
            mode: "thread",
            tabId: "tab-viewer-1",
            sourceThreadId: viewerSibling,
            sessionId: "viewer-session",
            holdPendingRequest: () => "unused",
          }),
        );
        expect(activeDecision).toEqual({ action: "forward" });
        expect(attachedSessions).toContain(ownerActive);

        const archivedDecision = yield* Effect.promise(() =>
          capturedBridge!.inspectSend({
            artifactId: artArchived,
            mode: "thread",
            tabId: "tab-viewer-1",
            sourceThreadId: viewerSibling,
            sessionId: "viewer-session",
            holdPendingRequest: () => "unused",
          }),
        );
        expect(archivedDecision).toMatchObject({
          action: "block",
          status: 409,
          body: { code: "thread_archived" },
        });

        const settledDecision = yield* Effect.promise(() =>
          capturedBridge!.inspectSend({
            artifactId: artSettled,
            mode: "thread",
            tabId: "tab-viewer-1",
            sourceThreadId: viewerSibling,
            sessionId: "viewer-session",
            holdPendingRequest: () => "unused",
          }),
        );
        expect(settledDecision).toMatchObject({
          action: "block",
          status: 409,
          body: { code: "thread_settled" },
        });
        expect(yield* Queue.take(sessionEvents)).toMatchObject({
          reason: "settled_send_blocked",
          threadId: ownerSettled,
          tabId: "tab-viewer-1",
        });

        const unownedDecision = yield* Effect.promise(() =>
          capturedBridge!.inspectSend({
            artifactId: artUnowned,
            mode: "thread",
            tabId: "tab-viewer-1",
            sourceThreadId: viewerSibling,
            sessionId: "viewer-session",
            holdPendingRequest: () => "unused",
          }),
        );
        expect(unownedDecision).toMatchObject({
          action: "block",
          status: 409,
          body: { code: "no_owner_conversation" },
        });

        // 4. Adopting an archived nested-worktree artifact via Space preserves bottegaBoundaryWorkspace
        //    so the adopting thread can access it while sibling main-workspace threads remain blocked (F4).
        const wtRecordPath = NodePath.join(
          testBaseDir,
          "open-artifact",
          "artifacts",
          `${artWorktree}.json`,
        );
        yield* Effect.promise(() =>
          NodeFSP.mkdir(NodePath.dirname(wtRecordPath), { recursive: true }),
        );
        yield* Effect.promise(() =>
          NodeFSP.writeFile(
            wtRecordPath,
            JSON.stringify({
              id: artWorktree,
              title: "Worktree Doc",
              type: "docs",
              root: wtArtifactRoot,
              owner: {
                harness: "bottega",
                session: ownerWorktreeArchived,
                workspace: worktreeNested,
              },
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            }),
            "utf8",
          ),
        );
        const adopted = yield* adapter.resolveChat({
          id: artWorktree,
          mode: "new",
          projectId: projA,
        });
        const persistedAdopted = JSON.parse(
          yield* Effect.promise(() => NodeFSP.readFile(wtRecordPath, "utf8")),
        ) as {
          readonly owner?: { readonly session?: string; readonly workspace?: string };
          readonly bottegaBoundaryWorkspace?: string;
        };
        expect(persistedAdopted.owner).toMatchObject({
          session: adopted.threadId,
          workspace: workspaceA,
        });
        expect(persistedAdopted.bottegaBoundaryWorkspace).toBe(worktreeNested);

        // Adopting thread retains access; sibling main-workspace thread stays isolated.
        expect(
          yield* adapter.call(adopted.threadId, "Artifact", {
            action: "read",
            url: `open-artifact://artifact/${artWorktree}`,
          }),
        ).toEqual({ ok: true });
        expect(
          yield* adapter
            .call(viewerSibling, "Artifact", {
              action: "read",
              url: `open-artifact://artifact/${artWorktree}`,
            })
            .pipe(Effect.flip),
        ).toMatchObject({ reason: "outside_thread" });

        yield* Fiber.interrupt(subscriptionFiber);
      }).pipe(
        Effect.provide(
          Adapter.layer.pipe(Layer.provideMerge(services), Layer.provide(NodeCrypto.layer)),
        ),
      );
    }),
);

it.effect(
  "openArtifact skips duplicate detail and localhost warm on desktop and listArtifacts pre-warms the most recent server type once",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "artifact-adapter-fast-")),
      );
      yield* Effect.addFinalizer(() =>
        Effect.promise(() => NodeFSP.rm(tmp, { recursive: true, force: true })),
      );
      const workspace = NodePath.join(tmp, "project");
      const docRoot = NodePath.join(workspace, ".bottega", "artifacts", "doc-1");
      const designRoot = NodePath.join(workspace, ".bottega", "artifacts", "design-1");
      yield* Effect.forEach(
        [workspace, docRoot, designRoot],
        (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
        { concurrency: "unbounded", discard: true },
      );

      const docId = OpenArtifactId.make("art_docfast00001");
      const designId = OpenArtifactId.make("art_dsgnfast0002");
      const daemonOrigin = "http://127.0.0.1:9410";
      const docView = {
        id: docId,
        title: "Spec Doc",
        type: "docs",
        root: docRoot,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
        openedAt: "2026-12-24T12:00:00.000Z",
      };
      const designView = {
        id: designId,
        title: "Older Design",
        type: "design",
        root: designRoot,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
        openedAt: "2026-12-22T12:00:00.000Z",
      };
      let includeInlineArtifact = true;
      let detailFetchCount = 0;
      let localhostBootCount = 0;
      let warmAttempt = 0;
      const warmedTypes: Array<string> = [];
      const warmQueue = yield* Queue.unbounded<number>();
      const localhostBootSignal = yield* Deferred.make<void>();

      using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => ({
        token: "test-token",
        origin: daemonOrigin,
        alive: () => true,
        close: async () => {},
      }));
      using _harness = vi.spyOn(Harness, "connectHarness").mockImplementation(async () => ({
        alive: () => true,
        close: () => {},
        async call(method) {
          if (method === "tools.list") return { tools: [] };
          return { ok: true };
        },
      }));

      const previewLayer = Layer.succeed(PreviewManager, {
        open: (input: { readonly url?: string; readonly runtime?: "desktop" | "server" }) =>
          Effect.succeed({
            tabId: "tab-fast-1",
            runtime: input.runtime ?? "server",
            navStatus: { _tag: "Loaded", url: input.url ?? "", title: "Spec Doc" },
          }),
        registerBeforeClose: () => Effect.void,
      } as unknown as PreviewManager["Service"]);

      const services = Layer.mergeAll(
        ServerConfig.layerTest(tmp, { prefix: "artifact-adapter-fast-" }).pipe(
          Layer.provide(NodeServices.layer),
        ),
        NodeServices.layer,
        IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer)),
        Layer.succeed(FeedbackAuthorization, {
          daemonEnv: {},
          setAllowlist: () => {},
          setBridge: () => {},
          registerSpaceToolbar: () => Effect.void,
          unregisterSpaceToolbar: () => {},
        } as unknown as FeedbackAuthorization["Service"]),
        previewLayer,
        Layer.succeed(EventSinkV2, {
          publish: () => Effect.void,
          latestSequence: () => Effect.succeed(0),
          stream: () => Stream.empty,
        } as unknown as EventSinkV2["Service"]),
        Layer.succeed(ProjectStoreV2, {
          list: () => Effect.succeed([]),
        } as unknown as ProjectStoreV2["Service"]),
        Layer.succeed(ThreadManagementService, {
          getThreadShell: () => Effect.succeed(null),
        } as unknown as ThreadManagementService["Service"]),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, parsed) => {
            if (parsed.pathname === "/api/open-artifacts.artifacts") {
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({ artifacts: [designView, docView] }),
                ),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.types.warm") {
              const body =
                request.body._tag === "Uint8Array"
                  ? (JSON.parse(new TextDecoder().decode(request.body.body)) as { type?: string })
                  : {};
              warmAttempt += 1;
              const attempt = warmAttempt;
              if (body.type) warmedTypes.push(body.type);
              const response =
                attempt === 1
                  ? new Response("upstream failure", { status: 500 })
                  : attempt === 2
                    ? Response.json({ ok: true, ready: false })
                    : Response.json({ ok: true, ready: true });
              return Queue.offer(warmQueue, attempt).pipe(
                Effect.as(HttpClientResponse.fromWeb(request, response)),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.artifacts.open") {
              const body =
                request.body._tag === "Uint8Array"
                  ? (JSON.parse(new TextDecoder().decode(request.body.body)) as { id: string })
                  : { id: docId };
              const view = body.id === docId ? docView : designView;
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  Response.json({
                    view_url: `${daemonOrigin}/a/${body.id}`,
                    ...(includeInlineArtifact ? { artifact: view } : {}),
                  }),
                ),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.artifact") {
              detailFetchCount += 1;
              const id = parsed.searchParams.get("id");
              const view = id === docId ? docView : designView;
              return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(view)));
            }
            if (parsed.pathname === "/api/open-artifact.artifacts.boot") {
              localhostBootCount += 1;
              return Deferred.succeed(localhostBootSignal, undefined).pipe(
                Effect.as(HttpClientResponse.fromWeb(request, Response.json({}))),
              );
            }
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("Not found", { status: 404 })),
            );
          }),
        ),
      );

      yield* Effect.gen(function* () {
        const adapter = yield* Adapter.OpenArtifact;

        // 1. Failed HTTP 500 warm does not poison subsequent listings.
        yield* adapter.listArtifacts({});
        expect(yield* Queue.take(warmQueue)).toBe(1);
        yield* Effect.yieldNow;

        // 2. ready: false does not mark the type warmed either; next listing retries and succeeds.
        yield* adapter.listArtifacts({});
        expect(yield* Queue.take(warmQueue)).toBe(2);
        yield* Effect.yieldNow;

        yield* adapter.listArtifacts({});
        expect(yield* Queue.take(warmQueue)).toBe(3);
        yield* Effect.yieldNow;

        // 3. Successful warm suppresses immediate duplicate warms until the TTL expires.
        yield* adapter.listArtifacts({});
        yield* Effect.yieldNow;
        expect(warmedTypes).toEqual(["docs", "docs", "docs"]);

        // 4. After TTL expiry, listing re-warms the type server cleanly.
        yield* TestClock.adjust("11 minutes");
        yield* adapter.listArtifacts({});
        expect(yield* Queue.take(warmQueue)).toBe(4);
        expect(warmedTypes).toEqual(["docs", "docs", "docs", "docs"]);

        // Desktop openArtifact uses inline artifact from artifacts.open and skips localhost boot warm.
        const desktopOpened = yield* adapter.openArtifact({ id: docId, runtime: "desktop" });
        expect(desktopOpened.artifact.id).toBe(docId);
        expect(detailFetchCount).toBe(0);
        expect(localhostBootCount).toBe(0);

        // Legacy daemon omitting inline artifact falls back to GET artifact; server runtime still warms localhost.
        includeInlineArtifact = false;
        const serverOpened = yield* adapter.openArtifact({ id: designId, runtime: "server" });
        expect(serverOpened.artifact.id).toBe(designId);
        expect(detailFetchCount).toBe(1);
        yield* Deferred.await(localhostBootSignal);
        expect(localhostBootCount).toBe(1);
      }).pipe(
        Effect.provide(
          Adapter.layer.pipe(Layer.provideMerge(services), Layer.provide(NodeCrypto.layer)),
        ),
      );
    }),
);
