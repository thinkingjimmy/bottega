/**
 * [INPUT]: Real SpaceFolderService (in-memory SQLite), real OpenArtifact.Adapter over temp workspaces, and SpaceFoldersToolkit registered on McpServer.
 * [OUTPUT]: Integration tests verifying strict project/workspace isolation, folder redaction on list/update, personal Space draft DS discovery, symlink escape protection, colon-bearing ProjectIds, plan-mode guards, and deferred MCP discovery.
 * [POS]: End-to-end MCP security and behavior test suite for project-scoped bottega_space_folders.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates real temporary directories and symlinks to test realpath workspace boundaries.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_SPACE_FOLDERS_TOOLS,
  OpenArtifactId,
  formatBaseSpaceFolderItemKey,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { vi } from "vite-plus/test";

import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as SpaceFolderServiceModule from "../../../bottega/spaceFolders/SpaceFolderService.ts";
import { SpaceFolderService } from "../../../bottega/spaceFolders/SpaceFolderService.ts";
import * as ServerConfig from "../../../config.ts";
import * as Adapter from "../../../openArtifact/Adapter.ts";
import * as Daemon from "../../../openArtifact/Daemon.ts";
import * as FeedbackAuthorization from "../../../openArtifact/FeedbackAuthorization.ts";
import * as Harness from "../../../openArtifact/Harness.ts";
import { EventSinkV2 } from "../../../orchestration-v2/EventSink.ts";
import { ProjectStoreV2 } from "../../../orchestration-v2/ProjectStore.ts";
import * as PreviewManager from "../../../preview/Manager.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as McpToolExposure from "../../McpToolExposure.ts";
import * as SpaceFoldersHandlers from "./handlers.ts";
import { SpaceFoldersToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment-space-folders-test");

const mcpClient = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "space-folders-mcp-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "space-folders-mcp-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

const makeInvocation = (threadId: ThreadId) => ({
  environmentId,
  requestNamespace: `provider-session-${threadId}`,
  thread: {
    threadId,
    providerSessionId: `provider-session-${threadId}`,
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(["orchestration"] as const),
  issuedAt: 1,
});

const callSpaceFoldersTool = (threadId: ThreadId, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    return yield* server
      .callTool({
        name: BOTTEGA_SPACE_FOLDERS_TOOLS.folders,
        arguments: args,
      })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, makeInvocation(threadId)),
        Effect.provideService(McpSchema.McpServerClient, mcpClient),
      );
  });

const parseToolResult = (result: McpSchema.CallToolResult): Record<string, unknown> => {
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent as Record<string, unknown>;
  }
  const firstText = result.content.find((entry) => entry.type === "text");
  if (firstText && firstText.type === "text") {
    return JSON.parse(firstText.text) as Record<string, unknown>;
  }
  return {};
};

const seedProject = Effect.fn("spaceFoldersTest.seedProject")(function* (input: {
  readonly sequence: number;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly workspaceRoot: string;
}) {
  const projects = yield* ProjectStoreV2;
  yield* projects.apply({
    sequence: input.sequence,
    eventId: EventId.make(`seed:project:${input.projectId}`),
    aggregateKind: "project",
    aggregateId: input.projectId,
    occurredAt: "2026-12-21T00:00:00.000Z",
    commandId: null,
    causationEventId: null,
    correlationId: null,
    metadata: {},
    type: "project.created",
    payload: {
      projectId: input.projectId,
      title: input.title,
      workspaceRoot: input.workspaceRoot,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-12-21T00:00:00.000Z",
      updatedAt: "2026-12-21T00:00:00.000Z",
    },
  });
});

const seedLiveThread = Effect.fn("spaceFoldersTest.seedLiveThread")(function* (input: {
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly worktreePath?: string | null;
  readonly interactionMode?: ProviderInteractionMode;
}) {
  const eventSink = yield* EventSinkV2;
  const runId = RunId.make(`run:${input.threadId}`);
  const shell = {
    ...liveThreadShell(
      input.threadId,
      input.interactionMode !== undefined ? { interactionMode: input.interactionMode } : {},
    ),
    projectId: input.projectId,
    worktreePath: input.worktreePath ?? null,
  };
  const events: ReadonlyArray<OrchestrationV2DomainEvent> = [
    {
      id: EventId.make(`seed:thread:${input.threadId}`),
      type: "thread.created",
      threadId: input.threadId,
      occurredAt: DateTime.makeUnsafe(0),
      payload: idleThreadProjection(shell).thread,
    },
    {
      id: EventId.make(`seed:run:${input.threadId}`),
      type: "run.created",
      threadId: input.threadId,
      runId,
      occurredAt: DateTime.makeUnsafe(0),
      payload: {
        id: runId,
        threadId: input.threadId,
        ordinal: 1,
        providerInstanceId: ProviderInstanceId.make("codex"),
        modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
        providerThreadId: null,
        userMessageId: MessageId.make(`msg:${input.threadId}:1`),
        rootNodeId: null,
        activeAttemptId: null,
        status: "running",
        requestedAt: DateTime.makeUnsafe(0),
        startedAt: null,
        completedAt: null,
        checkpointId: null,
        contextHandoffId: null,
      },
    },
  ];
  yield* eventSink.write({ events });
});

describe("bottega_space_folders MCP toolkit", () => {
  it.effect(
    "enforces strict project/workspace isolation, redacts unauthorized DS on list & update, exposes readable personal draft DS, and enforces plan mode",
    () =>
      Effect.gen(function* () {
        const tmp = yield* Effect.promise(() =>
          NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-space-folders-mcp-")),
        );
        yield* Effect.addFinalizer(() =>
          Effect.promise(() => NodeFSP.rm(tmp, { recursive: true, force: true })),
        );

        const workspaceA = NodePath.join(tmp, "project-a");
        const workspaceB = NodePath.join(tmp, "project-b");
        const worktreeA = NodePath.join(tmp, "worktree-a");

        const artARoot = NodePath.join(workspaceA, ".bottega", "artifacts", "design-a");
        const dsARoot = NodePath.join(workspaceA, ".bottega", "artifacts", "ds-a");
        const artBRoot = NodePath.join(workspaceB, ".bottega", "artifacts", "design-b");
        const dsBRoot = NodePath.join(workspaceB, ".bottega", "artifacts", "ds-b");
        const artWtARoot = NodePath.join(worktreeA, ".bottega", "artifacts", "design-wta");
        const dsWtARoot = NodePath.join(worktreeA, ".bottega", "artifacts", "ds-wta");

        yield* Effect.forEach(
          [
            workspaceA,
            workspaceB,
            worktreeA,
            artARoot,
            dsARoot,
            artBRoot,
            dsBRoot,
            artWtARoot,
            dsWtARoot,
          ],
          (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
          { concurrency: "unbounded", discard: true },
        );

        // Use a colon-bearing ProjectId to also exercise lastIndexOf(":") Base key parsing.
        const projA = ProjectId.make("project:alpha");
        const projB = ProjectId.make("project:beta");
        const threadA = ThreadId.make("thread-proj-a");
        const threadAPlan = ThreadId.make("thread-proj-a-plan");
        const threadB = ThreadId.make("thread-proj-b");
        const threadWtA = ThreadId.make("thread-worktree-a");

        const artA = OpenArtifactId.make("art_projades0001");
        const dsA = OpenArtifactId.make("art_projads00001");
        const artB = OpenArtifactId.make("art_projbdes0001");
        const dsB = OpenArtifactId.make("art_projbds00001");
        const artWtA = OpenArtifactId.make("art_wtades000001");
        const dsWtA = OpenArtifactId.make("art_wtads0000001");
        const dsPersonal = OpenArtifactId.make("art_personalds01");
        const docPersonal = OpenArtifactId.make("art_personaldoc1");
        const dsEscaped = OpenArtifactId.make("art_escapedds001");

        const makeArtifactView = (input: {
          readonly id: typeof OpenArtifactId.Type;
          readonly title: string;
          readonly type: string;
          readonly root: string;
          readonly owner: {
            readonly harness: "bottega";
            readonly session: ThreadId;
            readonly workspace: string;
          } | null;
        }) => ({
          id: input.id,
          title: input.title,
          type: input.type,
          root: input.root,
          folderMissing: false,
          owner: input.owner,
          pinned: false,
          createdAt: "2026-12-21T00:00:00.000Z",
          updatedAt: "2026-12-21T00:00:00.000Z",
          openedAt: null,
          thumbnail: null,
        });

        const artifactRecords = new Map<string, ReturnType<typeof makeArtifactView>>();

        using _start = vi.spyOn(Daemon, "startDaemon").mockImplementation(async () => ({
          token: "test-token",
          origin: "http://127.0.0.1:9191",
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

        const daemonHttpLayer = Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, parsed) => {
            if (parsed.pathname === "/api/open-artifacts.artifacts") {
              const typeFilter = parsed.searchParams.get("type");
              const items = [...artifactRecords.values()].filter(
                (entry) => typeFilter === null || entry.type === typeFilter,
              );
              return Effect.succeed(
                HttpClientResponse.fromWeb(request, Response.json({ artifacts: items })),
              );
            }
            if (parsed.pathname === "/api/open-artifacts.artifact") {
              const id = parsed.searchParams.get("id") ?? "";
              const record = artifactRecords.get(id);
              return Effect.succeed(
                HttpClientResponse.fromWeb(
                  request,
                  record ? Response.json(record) : new Response("Not found", { status: 404 }),
                ),
              );
            }
            return Effect.succeed(
              HttpClientResponse.fromWeb(request, new Response("Not found", { status: 404 })),
            );
          }),
        );

        const baseSupport = McpToolkitSupport.makeMcpTestBaseLayer({
          prefix: "bottega-space-folders-mcp-",
          name: "space-folders-mcp-test",
        });

        const runtimeLayer = Layer.mergeAll(
          PreviewManager.layer,
          FeedbackAuthorization.layer,
          SpaceFolderServiceModule.layer,
        ).pipe(Layer.provideMerge(daemonHttpLayer), Layer.provideMerge(baseSupport));

        const testLayer = McpHttpServer.toolkitRegistration(
          SpaceFoldersToolkit,
          SpaceFoldersHandlers.layer,
        ).pipe(
          Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
          Layer.provideMerge(Adapter.layer),
          Layer.provideMerge(runtimeLayer),
        );

        yield* Effect.gen(function* () {
          const config = yield* ServerConfig.ServerConfig;
          const spaceArtifactsDir = NodePath.join(config.baseDir, "space-artifacts");
          const dsPersonalRoot = NodePath.join(spaceArtifactsDir, "ds-personal");
          const docPersonalRoot = NodePath.join(spaceArtifactsDir, "doc-personal");
          const escapedSymlinkRoot = NodePath.join(spaceArtifactsDir, "ds-escaped");

          yield* Effect.forEach(
            [spaceArtifactsDir, dsPersonalRoot, docPersonalRoot],
            (dir) => Effect.promise(() => NodeFSP.mkdir(dir, { recursive: true })),
            { concurrency: "unbounded", discard: true },
          );
          yield* Effect.promise(() => NodeFSP.symlink(dsBRoot, escapedSymlinkRoot));

          for (const view of [
            makeArtifactView({
              id: artA,
              title: "Project A Landing",
              type: "design",
              root: artARoot,
              owner: { harness: "bottega", session: threadA, workspace: workspaceA },
            }),
            makeArtifactView({
              id: dsA,
              title: "Project A Design System",
              type: "design-system",
              root: dsARoot,
              owner: { harness: "bottega", session: threadA, workspace: workspaceA },
            }),
            makeArtifactView({
              id: artB,
              title: "Project B Secret Roadmap",
              type: "design",
              root: artBRoot,
              owner: { harness: "bottega", session: threadB, workspace: workspaceB },
            }),
            makeArtifactView({
              id: dsB,
              title: "Project B Secret Design System",
              type: "design-system",
              root: dsBRoot,
              owner: { harness: "bottega", session: threadB, workspace: workspaceB },
            }),
            makeArtifactView({
              id: artWtA,
              title: "Worktree A Branch Mock",
              type: "design",
              root: artWtARoot,
              owner: { harness: "bottega", session: threadWtA, workspace: worktreeA },
            }),
            makeArtifactView({
              id: dsWtA,
              title: "Worktree A Private DS",
              type: "design-system",
              root: dsWtARoot,
              owner: { harness: "bottega", session: threadWtA, workspace: worktreeA },
            }),
            makeArtifactView({
              id: dsPersonal,
              title: "Personal Brand System",
              type: "design-system",
              root: dsPersonalRoot,
              owner: null,
            }),
            makeArtifactView({
              id: docPersonal,
              title: "Personal Scratch Doc",
              type: "docs",
              root: docPersonalRoot,
              owner: null,
            }),
            makeArtifactView({
              id: dsEscaped,
              title: "Symlink Escape DS",
              type: "design-system",
              root: escapedSymlinkRoot,
              owner: null,
            }),
          ]) {
            artifactRecords.set(view.id, view);
          }

          // Seed real projects and active threads in the real SQLite stores.
          yield* seedProject({
            sequence: 1,
            projectId: projA,
            title: "Project A",
            workspaceRoot: workspaceA,
          });
          yield* seedProject({
            sequence: 2,
            projectId: projB,
            title: "Project B",
            workspaceRoot: workspaceB,
          });
          yield* seedLiveThread({ threadId: threadA, projectId: projA });
          yield* seedLiveThread({
            threadId: threadAPlan,
            projectId: projA,
            interactionMode: "plan",
          });
          yield* seedLiveThread({ threadId: threadB, projectId: projB });
          yield* seedLiveThread({
            threadId: threadWtA,
            projectId: projA,
            worktreePath: worktreeA,
          });

          const spaceFolders = yield* SpaceFolderService;
          const metricsTableId = "tbl-metrics-a";
          const colonTableId = "tbl:v1:metrics";
          const secretsTableId = "tbl-secrets-b";
          const baseCatalog = new Map<
            string,
            ReadonlyArray<SpaceFolderServiceModule.SpaceBaseTableInfo>
          >([
            [
              projA,
              [
                { tableId: metricsTableId, name: "metrics_a" },
                { tableId: colonTableId, name: "v1:metrics" },
              ],
            ],
            [projB, [{ tableId: secretsTableId, name: "secrets_b" }]],
          ]);
          yield* spaceFolders.registerBaseTableCatalogLookup((projectId) =>
            Effect.succeed(baseCatalog.get(projectId) ?? []),
          );

          // Seed project-scoped folders across Project A, Project B, and Personal drafts.
          const folderAParent = yield* spaceFolders.createFolder({
            projectId: projA,
            name: "Project A Root",
            defaultDesignSystemId: dsPersonal,
          });
          const folderAWorktreeDs = yield* spaceFolders.createFolder({
            projectId: projA,
            name: "Project A Branch Experiments",
            parentId: folderAParent.id,
            defaultDesignSystemId: dsWtA,
          });
          const folderADs = yield* spaceFolders.createFolder({
            projectId: projA,
            name: "Project A Launch",
            defaultDesignSystemId: dsA,
          });
          const folderB = yield* spaceFolders.createFolder({
            projectId: projB,
            name: "Project B Secret Folder",
            defaultDesignSystemId: dsB,
          });
          const personalFolder = yield* spaceFolders.createFolder({
            projectId: null,
            name: "Personal Scratch Folder",
            defaultDesignSystemId: dsPersonal,
          });

          yield* spaceFolders.moveItems({
            folderId: folderAParent.id,
            items: [
              { kind: "artifact", artifactId: artA },
              { kind: "artifact", artifactId: artWtA },
              { kind: "base", projectId: projA, tableName: "metrics_a" },
              { kind: "base", projectId: projA, tableName: "v1:metrics" },
            ],
          });
          yield* spaceFolders.moveItems({
            folderId: folderB.id,
            items: [
              { kind: "artifact", artifactId: artB },
              { kind: "base", projectId: projB, tableName: "secrets_b" },
            ],
          });
          yield* spaceFolders.moveItems({
            folderId: personalFolder.id,
            items: [{ kind: "artifact", artifactId: docPersonal }],
          });

          // 1. Project A list: ONLY sees Project A folders, redacts worktree DS, exposes readable personal draft DS, never leaks Project B or personal folders.
          const listRes = yield* callSpaceFoldersTool(threadA, { action: "list" });
          expect(listRes.isError).toBe(false);
          const listed = parseToolResult(listRes) as {
            readonly folders: ReadonlyArray<{
              readonly id: string;
              readonly projectId: string | null;
              readonly defaultDesignSystemId: string | null;
            }>;
            readonly memberships: ReadonlyArray<{
              readonly kind: string;
              readonly itemKey: string;
              readonly folderId: string;
            }>;
            readonly artifacts: ReadonlyArray<{ readonly id: string; readonly title: string }>;
            readonly baseTables: ReadonlyArray<{
              readonly tableId: string;
              readonly name: string;
              readonly folderId: string;
            }>;
            readonly availableDesignSystems: ReadonlyArray<{
              readonly id: string;
              readonly title: string;
              readonly scope: string;
            }>;
          };

          expect(listed.folders.map((f) => f.id).sort()).toEqual(
            [folderAParent.id, folderAWorktreeDs.id, folderADs.id].sort(),
          );
          expect(listed.folders.every((f) => f.projectId === projA)).toBe(true);
          expect(
            listed.folders.find((f) => f.id === folderAWorktreeDs.id)?.defaultDesignSystemId,
          ).toBeNull();
          expect(listed.folders.find((f) => f.id === folderAParent.id)?.defaultDesignSystemId).toBe(
            dsPersonal,
          );
          expect(listed.folders.find((f) => f.id === folderADs.id)?.defaultDesignSystemId).toBe(
            dsA,
          );
          expect(listed.memberships.map((m) => `${m.kind}:${m.itemKey}`).sort()).toEqual(
            [
              `artifact:${artA}`,
              `base:${formatBaseSpaceFolderItemKey(projA, metricsTableId)}`,
              `base:${formatBaseSpaceFolderItemKey(projA, colonTableId)}`,
            ].sort(),
          );
          expect(listed.baseTables).toEqual(
            expect.arrayContaining([
              { tableId: metricsTableId, name: "metrics_a", folderId: folderAParent.id },
              { tableId: colonTableId, name: "v1:metrics", folderId: folderAParent.id },
            ]),
          );
          expect(listed.artifacts.map((a) => a.id)).toEqual([artA]);
          // F3: availableDesignSystems includes workspace DS and readable personal draft DS (never Project B or symlink escape).
          expect(listed.availableDesignSystems).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                id: dsA,
                title: "Project A Design System",
                scope: "workspace",
              }),
              expect.objectContaining({
                id: dsPersonal,
                title: "Personal Brand System",
                scope: "personal_draft",
              }),
            ]),
          );
          expect(listed.availableDesignSystems).toHaveLength(2);

          const serializedList = JSON.stringify(listed);
          expect(serializedList).not.toContain(folderB.id);
          expect(serializedList).not.toContain(personalFolder.id);
          expect(serializedList).not.toContain(artB);
          expect(serializedList).not.toContain(dsB);
          expect(serializedList).not.toContain(artWtA);
          expect(serializedList).not.toContain(dsWtA);
          expect(serializedList).not.toContain(dsEscaped);
          expect(serializedList).not.toContain("Project B Secret");
          expect(serializedList).not.toContain("secrets_b");

          // F1: update on a same-project folder holding an unauthorized worktree DS MUST redact defaultDesignSystemId on return.
          const renameWorktreeFolder = yield* callSpaceFoldersTool(threadA, {
            action: "update",
            folder_id: folderAWorktreeDs.id,
            name: "Project A Branch Renamed",
          });
          expect(renameWorktreeFolder.isError).toBe(false);
          expect(parseToolResult(renameWorktreeFolder)).toMatchObject({
            folder: {
              id: folderAWorktreeDs.id,
              name: "Project A Branch Renamed",
              defaultDesignSystemId: null,
            },
          });

          // F1: ALL actions targeting foreign-project or personal-draft folders are denied (no mutation, no movedItemCount leak).
          for (const foreignFolderId of [folderB.id, personalFolder.id]) {
            for (const foreignCall of [
              { action: "list", folder_id: foreignFolderId },
              { action: "create", name: "Nested Foreign", parent_id: foreignFolderId },
              { action: "update", folder_id: foreignFolderId, name: "Hacked" },
              { action: "update", folder_id: folderADs.id, parent_id: foreignFolderId },
              { action: "delete", folder_id: foreignFolderId },
              {
                action: "move_item",
                item_kind: "artifact",
                artifact_id: artA,
                folder_id: foreignFolderId,
              },
              {
                action: "set_default_design_system",
                folder_id: foreignFolderId,
                design_system_id: dsPersonal,
              },
              { action: "resolve_default_design_system", folder_id: foreignFolderId },
            ]) {
              const res = yield* callSpaceFoldersTool(threadA, foreignCall);
              expect(res.isError).toBe(true);
              expect(parseToolResult(res)).toMatchObject({ code: "capability_denied" });
            }
          }
          // Verify foreign folders were untouched.
          expect((yield* spaceFolders.getFolder(folderB.id))?.name).toBe("Project B Secret Folder");
          expect((yield* spaceFolders.getFolder(personalFolder.id))?.name).toBe(
            "Personal Scratch Folder",
          );

          // 2. resolve_default_design_system walks folder -> ancestor (skipping unauthorized worktree DS -> inherits personal draft DS from parent).
          const resolvedInherited = yield* callSpaceFoldersTool(threadA, {
            action: "resolve_default_design_system",
            folder_id: folderAWorktreeDs.id,
          });
          expect(resolvedInherited.isError).toBe(false);
          expect(parseToolResult(resolvedInherited)).toEqual({
            default_design_system: {
              artifact_id: dsPersonal,
              url: `open-artifact://artifact/${dsPersonal}`,
              title: "Personal Brand System",
              source: "inherited",
              source_folder_id: folderAParent.id,
            },
          });

          // Omitting folder_id returns null (no global default).
          expect(
            parseToolResult(
              yield* callSpaceFoldersTool(threadA, { action: "resolve_default_design_system" }),
            ),
          ).toEqual({ default_design_system: null });

          // 3. set_default_design_system requires a non-null folder_id; rejects foreign/symlink/non-DS.
          const missingFolderIdRes = yield* callSpaceFoldersTool(threadA, {
            action: "set_default_design_system",
            design_system_id: dsPersonal,
          });
          expect(missingFolderIdRes.isError).toBe(true);
          expect(parseToolResult(missingFolderIdRes)).toMatchObject({ code: "invalid_request" });

          const setPersonalOnFolder = yield* callSpaceFoldersTool(threadA, {
            action: "set_default_design_system",
            folder_id: folderADs.id,
            design_system_id: dsPersonal,
          });
          expect(setPersonalOnFolder.isError).toBe(false);
          expect(parseToolResult(setPersonalOnFolder)).toEqual({
            folderId: folderADs.id,
            defaultDesignSystemId: dsPersonal,
          });

          for (const badDs of [dsB, dsWtA, dsEscaped, docPersonal]) {
            const res = yield* callSpaceFoldersTool(threadA, {
              action: "set_default_design_system",
              folder_id: folderADs.id,
              design_system_id: badDs,
            });
            expect(res.isError).toBe(true);
            expect(parseToolResult(res)).toMatchObject({ code: "invalid_request" });
          }

          // 4. move_item allows authorized Project A items and blocks foreign artifacts / worktree / foreign Base tables.
          const moveOwnArt = yield* callSpaceFoldersTool(threadA, {
            action: "move_item",
            item_kind: "artifact",
            artifact_id: artA,
            folder_id: folderADs.id,
          });
          expect(moveOwnArt.isError).toBe(false);
          expect(parseToolResult(moveOwnArt)).toEqual({
            folderId: folderADs.id,
            movedCount: 1,
          });

          const moveOwnBase = yield* callSpaceFoldersTool(threadA, {
            action: "move_item",
            item_kind: "base",
            table_name: "METRICS_A",
            folder_id: folderADs.id,
          });
          expect(moveOwnBase.isError).toBe(false);

          // Nonexistent Base table is rejected (F7).
          const moveGhostBase = yield* callSpaceFoldersTool(threadA, {
            action: "move_item",
            item_kind: "base",
            table_name: "phantom_table",
            folder_id: folderADs.id,
          });
          expect(moveGhostBase.isError).toBe(true);
          expect(parseToolResult(moveGhostBase)).toMatchObject({ code: "orchestration_error" });

          // Stable table_id membership appears under folderADs along with live table name in baseTables.
          const afterBaseMove = parseToolResult(
            yield* callSpaceFoldersTool(threadA, { action: "list", folder_id: folderADs.id }),
          ) as {
            readonly memberships: ReadonlyArray<{
              readonly kind: string;
              readonly itemKey: string;
            }>;
            readonly baseTables: ReadonlyArray<{
              readonly tableId: string;
              readonly name: string;
              readonly folderId: string;
            }>;
          };
          expect(afterBaseMove.memberships.map((m) => `${m.kind}:${m.itemKey}`).sort()).toEqual(
            [
              `artifact:${artA}`,
              `base:${formatBaseSpaceFolderItemKey(projA, metricsTableId)}`,
            ].sort(),
          );
          expect(afterBaseMove.baseTables).toEqual([
            { tableId: metricsTableId, name: "metrics_a", folderId: folderADs.id },
          ]);

          for (const deniedMove of [
            {
              action: "move_item",
              item_kind: "artifact",
              artifact_id: artB,
              folder_id: folderADs.id,
            },
            {
              action: "move_item",
              item_kind: "artifact",
              artifact_id: artWtA,
              folder_id: folderADs.id,
            },
            {
              action: "move_item",
              item_kind: "artifact",
              artifact_id: docPersonal,
              folder_id: folderADs.id,
            },
            {
              action: "move_item",
              item_kind: "base",
              project_id: projB,
              table_name: "secrets_b",
              folder_id: folderADs.id,
            },
          ]) {
            const res = yield* callSpaceFoldersTool(threadA, deniedMove);
            expect(res.isError).toBe(true);
            expect(parseToolResult(res)).toMatchObject({ code: "capability_denied" });
          }

          // 5. Folder CRUD (create, update, delete) binds to caller.projectId for default-mode thread.
          const createdRes = yield* callSpaceFoldersTool(threadA, {
            action: "create",
            name: "Agent Created",
            description: "Created via MCP",
            parent_id: folderADs.id,
            design_system_id: dsA,
          });
          expect(createdRes.isError).toBe(false);
          const createdFolder = (
            parseToolResult(createdRes) as {
              readonly folder: { readonly id: string; readonly projectId: string | null };
            }
          ).folder;
          expect(createdFolder.projectId).toBe(projA);

          const deletedRes = yield* callSpaceFoldersTool(threadA, {
            action: "delete",
            folder_id: createdFolder.id,
          });
          expect(deletedRes.isError).toBe(false);
          expect(parseToolResult(deletedRes)).toMatchObject({
            deletedId: createdFolder.id,
            targetParentId: folderADs.id,
          });

          // 6. Plan mode allows reads and blocks all mutations.
          const planList = yield* callSpaceFoldersTool(threadAPlan, { action: "list" });
          expect(planList.isError).toBe(false);
          const planResolve = yield* callSpaceFoldersTool(threadAPlan, {
            action: "resolve_default_design_system",
            folder_id: folderADs.id,
          });
          expect(planResolve.isError).toBe(false);

          for (const writeArgs of [
            { action: "create", name: "Blocked" },
            { action: "update", folder_id: folderADs.id, name: "Blocked" },
            { action: "delete", folder_id: folderADs.id },
            {
              action: "move_item",
              item_kind: "artifact",
              artifact_id: artA,
              folder_id: null,
            },
            {
              action: "set_default_design_system",
              folder_id: folderADs.id,
              design_system_id: null,
            },
          ]) {
            const res = yield* callSpaceFoldersTool(threadAPlan, writeArgs);
            expect(res.isError).toBe(true);
            expect(parseToolResult(res)).toMatchObject({ code: "capability_denied" });
          }
        }).pipe(Effect.provide(testLayer));
      }),
  );

  it.effect("keeps bottega_space_folders deferred until discovered via tool_search", () =>
    Effect.gen(function* () {
      const tool = SpaceFoldersToolkit.tools[BOTTEGA_SPACE_FOLDERS_TOOLS.folders];
      const exposure = McpToolExposure.make(
        () => [
          {
            name: tool.name,
            description: tool.description ?? "",
            inputSchema: {},
          },
        ],
        () => Effect.void,
      );

      expect(exposure.isListed("session-1", tool.name, "deferred")).toBe(false);
      expect(exposure.isListed("session-1", tool.name, "deferred-proxy")).toBe(false);

      const found = yield* exposure.search("session-1", "space folders");
      expect(found.tools.map((entry) => entry.name)).toEqual([BOTTEGA_SPACE_FOLDERS_TOOLS.folders]);
      expect(exposure.isListed("session-1", tool.name, "deferred")).toBe(true);
    }),
  );
});
