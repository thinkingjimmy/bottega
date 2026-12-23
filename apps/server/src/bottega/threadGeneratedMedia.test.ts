/**
 * [INPUT]: Host SQLite migrations (007), ProjectDb, ThreadGeneratedMedia, BaseHandlers, ProjectionStoreV2, ResourceCleanupService, and client-runtime Base route/summary helpers.
 * [OUTPUT]: End-to-end and unit verification of PR 2b generated-image registration, 1:1 pending writebacks, attribution safety, three-window crash recovery, pre-copy checks, GC, and cross-thread Base edits.
 * [POS]: Regression suite for Tech Design §10.1 PR 2b and the core storyboard cross-thread E2E workflow.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test fixtures create real temp PNG files and verify project .bottega/files disk state.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCryptoLayer from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { baseTargetFromRoute } from "@t3tools/contracts/baseRoutes";
import {
  EnvironmentId,
  EventId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_TOOLS, ProjectDbError } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { IdAllocatorV2 } from "@t3tools/provider-core/server/IdAllocator";
import { baseRouteForTool } from "../../../../packages/client-runtime/src/bottega/baseToolRoute.ts";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { AppRegistry } from "../apps/AppRegistry.ts";
import { ASSET_ROUTE_PREFIX, issueAssetUrl, resolveAsset } from "../assets/AssetAccess.ts";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as NativeAppIconResolver from "../assets/NativeAppIconResolver.ts";
import * as WorkspacePreviewRevisions from "../assets/WorkspacePreviewRevisions.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  createAttachmentId,
  resolveAttachmentPathById,
  toSafeThreadAttachmentSegment,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { DeviceService } from "../device/DeviceService.ts";
import { layerInProcessMcpServer, toolkitRegistration } from "../mcp/McpHttpServer.ts";
import { McpInvocationContext } from "../mcp/McpInvocationContext.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import * as BaseHandlers from "../mcp/toolkits/base/handlers.ts";
import { BaseToolkit } from "../mcp/toolkits/base/tools.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import * as EventStore from "../orchestration-v2/EventStore.ts";
import { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProjectionMaintenance from "../orchestration-v2/ProjectionMaintenance.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ResourceCleanupService from "../orchestration-v2/ResourceCleanupService.ts";
import { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import * as TurnItemPositionStore from "../orchestration-v2/TurnItemPositionStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { PreviewManager } from "../preview/Manager.ts";
import * as ProjectFaviconResolver from "../project/ProjectFaviconResolver.ts";
import * as T3ProjectFileLoader from "../project/T3ProjectFileLoader.ts";
import * as ProjectDbModule from "../projectDb/ProjectDb.ts";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import { ScheduledTaskService } from "../scheduledTasks/ScheduledTaskService.ts";
import { ServerRuntimeStartup } from "../serverRuntimeStartup.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import { TerminalManager } from "../terminal/Manager.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import { onCodexImageGenerationStarted } from "./codexGeneratedMedia.ts";
import {
  layerStartup as threadGeneratedMediaLayerStartup,
  make as makeThreadGeneratedMedia,
  ThreadGeneratedMedia,
  type ThreadGeneratedMediaOptions,
} from "./threadGeneratedMedia.ts";

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makePngBytes(tag: string): Buffer {
  return Buffer.concat([PNG_HEADER, Buffer.from(`IHDR-${tag}`, "utf8")]);
}

function sha256PngId(tag: string): string {
  return `${NodeCrypto.createHash("sha256").update(makePngBytes(tag)).digest("hex")}.png`;
}

async function writeTempPng(dir: string, filename: string, tag: string): Promise<string> {
  const fullPath = NodePath.join(dir, filename);
  await NodeFSP.writeFile(fullPath, makePngBytes(tag));
  return fullPath;
}

async function listProjectFiles(projectRoot: string): Promise<string[]> {
  const filesDir = NodePath.join(projectRoot, ".bottega", "files");
  try {
    return (await NodeFSP.readdir(filesDir)).filter((name) => !name.startsWith(".")).sort();
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      return [];
    }
    throw cause;
  }
}

const baseMetadataMigration = `
CREATE TABLE IF NOT EXISTS _base_fields (
  table_name TEXT NOT NULL, column_name TEXT NOT NULL, kind TEXT NOT NULL,
  options TEXT, position INTEGER, hidden INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (table_name, column_name)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS _base_views (
  id TEXT PRIMARY KEY, table_name TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL, config TEXT NOT NULL, position INTEGER NOT NULL
);
CREATE TABLE shots (
  id     INTEGER PRIMARY KEY,
  prompt TEXT NOT NULL,
  frames TEXT
);
`;

const baseMetadataTables = [
  { name: "_base_fields", description: "How Base displays each column." },
  { name: "_base_views", description: "Saved Base views for each table." },
  { name: "shots", description: "Storyboard shots" },
];

interface Harness {
  readonly projectId: ProjectId;
  readonly projectRoot: string;
  readonly attachmentsDir: string;
  readonly tempDir: string;
  readonly sql: SqlClient.SqlClient;
  readonly projectDb: ProjectDbModule.ProjectDb["Service"];
  readonly media: ThreadGeneratedMedia["Service"];
  readonly emittedEvents: OrchestrationV2DomainEvent[];
  readonly emittedItems: () => OrchestrationV2TurnItem[];
  readonly tableId: string;
  readonly readShot: (id: number) => Effect.Effect<{
    readonly row: Record<string, unknown> | undefined;
    readonly revision: string | undefined;
    readonly frames: ReadonlyArray<{ id: string; name: string; type: string; size: number }>;
  }>;
  readonly rebuildMedia: (
    opts?: ThreadGeneratedMediaOptions,
  ) => Effect.Effect<ThreadGeneratedMedia["Service"]>;
}

const makeHarness = Effect.fn("threadGeneratedMedia.test.makeHarness")(function* (
  options: {
    readonly mediaOptions?: ThreadGeneratedMediaOptions;
    readonly overrideProjectDb?: (
      real: ProjectDbModule.ProjectDb["Service"],
    ) => ProjectDbModule.ProjectDb["Service"];
    readonly eventSink?: EventSinkV2["Service"];
  } = {},
) {
  const root = yield* Effect.promise(() =>
    NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-tgm-test-")),
  );
  yield* Effect.addFinalizer(() =>
    Effect.promise(() => NodeFSP.rm(root, { recursive: true, force: true })),
  );

  const projectRoot = NodePath.join(root, "project");
  const stateDir = NodePath.join(root, "state");
  const attachmentsDir = NodePath.join(stateDir, "attachments");
  const tempDir = NodePath.join(root, "temp");
  yield* Effect.promise(() =>
    Promise.all([
      NodeFSP.mkdir(projectRoot, { recursive: true }),
      NodeFSP.mkdir(attachmentsDir, { recursive: true }),
      NodeFSP.mkdir(tempDir, { recursive: true }),
    ]),
  );

  const projectId = ProjectId.make("proj-storyboard");
  const createdAt = "2026-12-21T00:00:00.000Z";
  const emittedEvents: OrchestrationV2DomainEvent[] = [];
  let nextEventSeq = 1;

  const eventSink =
    options.eventSink ??
    EventSinkV2.of({
      write: ({ events }: { readonly events: ReadonlyArray<OrchestrationV2DomainEvent> }) =>
        Effect.sync(() => {
          emittedEvents.push(...events);
          return { acceptedEventIds: events.map((event) => event.id) };
        }),
      readThreadEvents: () => Effect.succeed([]),
      readEventsAfter: () => Effect.succeed([]),
    } as never);

  const idAllocator = IdAllocatorV2.of({
    allocate: {
      event: () => Effect.sync(() => EventId.make(`evt-tgm-${nextEventSeq++}`)),
    },
  } as never);

  const sql = yield* SqlClient.SqlClient;
  const harnessScope = yield* Effect.scope;
  const projectLocation = {
    title: "Storyboard Project",
    workspaceRoot: projectRoot,
    createdAt,
  };
  const projectStore = ProjectStore.ProjectStoreV2.of({
    get: (id: ProjectId) =>
      Effect.succeed(id === projectId ? Option.some(projectLocation as never) : Option.none()),
  } as never);

  const realProjectDb = yield* ProjectDbModule.make((id) =>
    Effect.succeed(id === projectId ? Option.some(projectLocation) : Option.none()),
  );
  const projectDb = options.overrideProjectDb
    ? options.overrideProjectDb(realProjectDb)
    : realProjectDb;

  yield* realProjectDb.migrate({
    projectId,
    name: "init_shots",
    sql: baseMetadataMigration,
    source: "agent",
    tables: baseMetadataTables,
  });
  yield* realProjectDb.exec({
    projectId,
    sql: "INSERT INTO _base_fields (table_name, column_name, kind, position) VALUES ('shots', 'prompt', 'text', 1), ('shots', 'frames', 'attachment', 2)",
    source: "agent",
  });
  yield* realProjectDb.exec({
    projectId,
    sql: "INSERT INTO shots (id, prompt, frames) VALUES (1, 'Shot 1 intro', '[]'), (2, 'Shot 2 hero', '[]'), (3, 'Shot 3 outro', '[]')",
    source: "agent",
  });
  const tables = yield* realProjectDb.tables({ projectId });
  const tableId = tables.find((entry) => entry.name === "shots")!.tableId!;

  const serverConfig = ServerConfig.ServerConfig.of({
    stateDir,
    attachmentsDir,
  } as never);

  const buildMedia = (opts: ThreadGeneratedMediaOptions = {}) =>
    makeThreadGeneratedMedia({
      autoScheduleRetries: false,
      retryBaseDelayMs: 0,
      ...opts,
    }).pipe(
      Effect.provideService(Scope.Scope, harnessScope),
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.provideService(ServerConfig.ServerConfig, serverConfig),
      Effect.provideService(ProjectStore.ProjectStoreV2, projectStore),
      Effect.provideService(ProjectDbModule.ProjectDb, projectDb),
      Effect.provideService(EventSinkV2, eventSink),
      Effect.provideService(IdAllocatorV2, idAllocator),
    );

  const media = yield* buildMedia(options.mediaOptions);

  const readShot = (id: number) =>
    realProjectDb
      .query({
        projectId,
        sql: "SELECT id, prompt, frames FROM shots WHERE id = ?",
        params: [id],
        withRecordIdentity: "shots",
      })
      .pipe(
        Effect.map((result) => {
          const row = result.rows[0];
          const rawFrames = typeof row?.frames === "string" ? row.frames : "[]";
          return {
            row,
            revision: result.recordIdentity?.rowRevisions[0],
            frames: JSON.parse(rawFrames) as ReadonlyArray<{
              id: string;
              name: string;
              type: string;
              size: number;
            }>,
          };
        }),
        Effect.orDie,
      );

  return {
    projectId,
    projectRoot,
    attachmentsDir,
    tempDir,
    sql,
    projectDb,
    media,
    emittedEvents,
    emittedItems: () =>
      emittedEvents.flatMap((event) => (event.type === "turn-item.updated" ? [event.payload] : [])),
    tableId,
    readShot,
    rebuildMedia: buildMedia,
  } satisfies Harness;
});

const baseTestLayer = SqlitePersistence.layerMemory.pipe(Layer.provide(NodeServices.layer));

function makeEventSinkTestLayer() {
  const db = SqlitePersistence.layerMemory.pipe(Layer.provide(NodeServices.layer));
  const es = EventStore.layer.pipe(Layer.provideMerge(db));
  const ps = ProjectionStore.layer.pipe(
    Layer.provide(NodeCryptoLayer.layer),
    Layer.provideMerge(db),
  );
  const pos = TurnItemPositionStore.layer.pipe(Layer.provideMerge(db));
  const sink = EventSink.layer.pipe(Layer.provide(Layer.mergeAll(db, es, ps, pos)));
  return Layer.mergeAll(db, es, ps, pos, sink);
}

it.effect(
  "handles all 5 multi-image pending writeback sequences without cross-writes or candidate leaks",
  () =>
    Effect.gen(function* () {
      const sequences = ["A,B", "B,A", "A,A,B", "candidate,A,B", "cancelA,B"] as const;

      for (const seq of sequences) {
        const h = yield* makeHarness();
        const threadId = ThreadId.make(`thread-seq-${seq.replace(/[^a-z0-9]/gi, "-")}`);
        const runId = RunId.make(`run-seq-${seq.replace(/[^a-z0-9]/gi, "-")}`);
        const rev2 = (yield* h.readShot(2)).revision!;
        const rev3 = (yield* h.readShot(3)).revision!;

        const fileA = yield* Effect.promise(() =>
          writeTempPng(h.tempDir, `${seq}-a.png`, `A-${seq}`),
        );
        const fileB = yield* Effect.promise(() =>
          writeTempPng(h.tempDir, `${seq}-b.png`, `B-${seq}`),
        );
        const fileCand = yield* Effect.promise(() =>
          writeTempPng(h.tempDir, `${seq}-cand.png`, `CAND-${seq}`),
        );

        if (seq === "candidate,A,B") {
          // Candidate starts and completes with no armed job -> must never touch Base or .bottega/files/.
          yield* h.media.onImageGenerationStarted({
            threadId,
            runId,
            sourceItemId: "item-cand",
            attribution: "exclusive_serial",
          });
          const regCand = yield* h.media.registerGeneratedImage({
            threadId,
            sourceItemId: "item-cand",
            sourcePath: fileCand,
          });
          yield* h.media.onImageGenerationCompleted({
            threadId,
            runId,
            sourceItemId: "item-cand",
            threadAttachmentId: regCand.threadAttachmentId,
            savedPath: fileCand,
          });
          expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual([]);
        }

        // Serial arm(Row 2) -> start(A) -> arm(Row 3) -> start(B).
        yield* h.media.armPendingWriteback({
          projectId: h.projectId,
          threadId,
          runId,
          table: "shots",
          tableId: h.tableId,
          key: [{ column: "id", storage: "integer", value: 2 }],
          recordRevision: rev2,
          column: "frames",
          operationId: `op-row2-${seq}`,
          onGeneratedImage: { name: "shot2.png" },
        });
        yield* h.media.onImageGenerationStarted({
          threadId,
          runId,
          sourceItemId: "item-A",
          attribution: "exclusive_serial",
        });

        yield* h.media.armPendingWriteback({
          projectId: h.projectId,
          threadId,
          runId,
          table: "shots",
          tableId: h.tableId,
          key: [{ column: "id", storage: "integer", value: 3 }],
          recordRevision: rev3,
          column: "frames",
          operationId: `op-row3-${seq}`,
          onGeneratedImage: { name: "shot3.png" },
        });
        yield* h.media.onImageGenerationStarted({
          threadId,
          runId,
          sourceItemId: "item-B",
          attribution: "exclusive_serial",
        });

        const regA = yield* h.media.registerGeneratedImage({
          threadId,
          sourceItemId: "item-A",
          sourcePath: fileA,
        });
        const regB = yield* h.media.registerGeneratedImage({
          threadId,
          sourceItemId: "item-B",
          sourcePath: fileB,
        });

        const completeA = h.media.onImageGenerationCompleted({
          threadId,
          runId,
          sourceItemId: "item-A",
          threadAttachmentId: regA.threadAttachmentId,
          savedPath: fileA,
        });
        const completeB = h.media.onImageGenerationCompleted({
          threadId,
          runId,
          sourceItemId: "item-B",
          threadAttachmentId: regB.threadAttachmentId,
          savedPath: fileB,
        });

        if (seq === "A,B" || seq === "candidate,A,B") {
          yield* completeA;
          yield* completeB;
        } else if (seq === "B,A") {
          yield* completeB;
          yield* completeA;
        } else if (seq === "A,A,B") {
          yield* completeA;
          yield* completeA; // Duplicate completion of A must never claim Row 3 or duplicate Row 2.
          yield* completeB;
        } else if (seq === "cancelA,B") {
          yield* h.media.onImageGenerationTerminated({
            threadId,
            runId,
            sourceItemId: "item-A",
            outcome: "cancelled",
          });
          yield* completeB;
        }

        const shot2 = yield* h.readShot(2);
        const shot3 = yield* h.readShot(3);
        const expectedIdA = sha256PngId(`A-${seq}`);
        const expectedIdB = sha256PngId(`B-${seq}`);
        if (seq === "cancelA,B") {
          expect(shot2.frames).toEqual([]);
          expect(shot3.frames.map((item) => item.name)).toEqual(["shot3.png"]);
          expect(shot3.frames[0]!.id).toBe(expectedIdB);
          expect((yield* h.media.getPendingWriteback(`op-row2-${seq}`))?.state).toBe("cancelled");
          expect((yield* h.media.getPendingWriteback(`op-row3-${seq}`))?.state).toBe("completed");
        } else {
          expect(shot2.frames.map((item) => item.name)).toEqual(["shot2.png"]);
          expect(shot3.frames.map((item) => item.name)).toEqual(["shot3.png"]);
          expect(shot2.frames[0]!.id).toBe(expectedIdA);
          expect(shot3.frames[0]!.id).toBe(expectedIdB);
          expect(expectedIdA).not.toBe(expectedIdB);
          expect((yield* h.media.getPendingWriteback(`op-row2-${seq}`))?.state).toBe("completed");
          expect((yield* h.media.getPendingWriteback(`op-row3-${seq}`))?.state).toBe("completed");
        }
      }
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "enforces idempotent registration, rejects ambiguous attribution without auto-writing, and allows parallel requestId matching",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const threadId = ThreadId.make("thread-attribution");
      const runId = RunId.make("run-attribution");
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      // 1. Idempotent registration replay & fingerprint conflict.
      const armed1 = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-idem-1",
        onGeneratedImage: { name: "shot1.png" },
      });
      expect(armed1.status).toBe("armed");
      expect(armed1.replayed).toBeUndefined();

      const replayed1 = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-idem-1",
        onGeneratedImage: { name: "shot1.png" },
      });
      expect(replayed1).toEqual({
        status: "armed",
        jobId: armed1.jobId,
        operationId: "op-idem-1",
        replayed: true,
      });

      const mismatch = yield* h.media
        .armPendingWriteback({
          projectId: h.projectId,
          threadId,
          runId,
          table: "shots",
          tableId: h.tableId,
          key: [{ column: "id", storage: "integer", value: 1 }],
          recordRevision: rev1,
          column: "frames",
          operationId: "op-idem-1",
          onGeneratedImage: { name: "different-name.png" },
        })
        .pipe(Effect.flip);
      expect(mismatch.code).toBe("conflict");

      // 2. Rejects second unbound no-requestId arm in the same run.
      const secondUnbound = yield* h.media
        .armPendingWriteback({
          projectId: h.projectId,
          threadId,
          runId,
          table: "shots",
          tableId: h.tableId,
          key: [{ column: "id", storage: "integer", value: 2 }],
          recordRevision: rev2,
          column: "frames",
          operationId: "op-second-unbound",
          onGeneratedImage: { name: "shot2.png" },
        })
        .pipe(Effect.flip);
      expect(secondUnbound.code).toBe("conflict");

      // 3. Ambiguous parallel generation without requestId:
      // item-1 binds op-idem-1, then an unexpected unarmed item-2 starts concurrently -> fails op-idem-1
      // instead of guessing which image belongs in Base; both images stay in attachmentsDir for explicit attach.
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-ambig-1",
        attribution: "exclusive_serial",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-ambig-2",
        attribution: "exclusive_serial",
      });

      const ambigFile1 = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "ambig-1.png", "AMBIG-1"),
      );
      const ambigFile2 = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "ambig-2.png", "AMBIG-2"),
      );
      const reg1 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-ambig-1",
        sourcePath: ambigFile1,
      });
      const reg2 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-ambig-2",
        sourcePath: ambigFile2,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-ambig-1",
        threadAttachmentId: reg1.threadAttachmentId,
        savedPath: ambigFile1,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-ambig-2",
        threadAttachmentId: reg2.threadAttachmentId,
        savedPath: ambigFile2,
      });

      expect((yield* h.media.getPendingWriteback("op-idem-1"))?.state).toBe("failed");
      expect((yield* h.readShot(1)).frames).toEqual([]);
      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual([]);
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: reg1.threadAttachmentId,
        }),
      ).not.toBeNull();
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: reg2.threadAttachmentId,
        }),
      ).not.toBeNull();

      // 4. Explicit requestId permits parallel armed jobs even while an unarmed candidate is running.
      const runReq = RunId.make("run-req-parallel");
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runReq,
        sourceItemId: "cand-parallel",
      });
      // Arming WITHOUT requestId while a candidate is in-flight is rejected.
      const noReqWhileCand = yield* h.media
        .armPendingWriteback({
          projectId: h.projectId,
          threadId,
          runId: runReq,
          table: "shots",
          tableId: h.tableId,
          key: [{ column: "id", storage: "integer", value: 2 }],
          recordRevision: rev2,
          column: "frames",
          operationId: "op-no-req-cand",
          onGeneratedImage: { name: "blocked.png" },
        })
        .pipe(Effect.flip);
      expect(noReqWhileCand.code).toBe("conflict");

      // Arming WITH requestId succeeds in parallel.
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runReq,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-req-a",
        onGeneratedImage: { name: "req-a.png", requestId: "req-a" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runReq,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-req-b",
        onGeneratedImage: { name: "req-b.png", requestId: "req-b" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runReq,
        sourceItemId: "item-req-b",
        requestId: "req-b",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runReq,
        sourceItemId: "item-req-a",
        requestId: "req-a",
      });

      const fCand = yield* Effect.promise(() => writeTempPng(h.tempDir, "pcand.png", "PCAND"));
      const fA = yield* Effect.promise(() => writeTempPng(h.tempDir, "preqa.png", "PREQA"));
      const fB = yield* Effect.promise(() => writeTempPng(h.tempDir, "preqb.png", "PREQB"));
      const rCand = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "cand-parallel",
        sourcePath: fCand,
      });
      const rA = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-req-a",
        sourcePath: fA,
      });
      const rB = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-req-b",
        sourcePath: fB,
      });

      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId: runReq,
        sourceItemId: "cand-parallel",
        threadAttachmentId: rCand.threadAttachmentId,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId: runReq,
        sourceItemId: "item-req-b",
        threadAttachmentId: rB.threadAttachmentId,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId: runReq,
        sourceItemId: "item-req-a",
        threadAttachmentId: rA.threadAttachmentId,
      });

      expect((yield* h.readShot(2)).frames.map((item) => item.name)).toEqual(["req-a.png"]);
      expect((yield* h.readShot(3)).frames.map((item) => item.name)).toEqual(["req-b.png"]);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "recovers across all three crash windows without duplicate files or resurrecting removed attachments",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const threadId = ThreadId.make("thread-crash-recovery");
      const runId = RunId.make("run-crash-recovery");
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      // Window 1: crashed right after bound -> executing (project_file_id IS NULL).
      const fileW1 = yield* Effect.promise(() => writeTempPng(h.tempDir, "w1.png", "WINDOW-1"));
      const regW1 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-w1",
        sourcePath: fileW1,
      });
      const armW1 = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-crash-w1",
        onGeneratedImage: {}, // Omit display_name to verify deterministic freeze!
      });
      yield* h.sql`
      UPDATE bottega_base_pending_writebacks
      SET state = 'executing',
          source_item_id = 'item-w1',
          thread_attachment_id = ${regW1.threadAttachmentId}
      WHERE id = ${armW1.jobId}
    `;

      // Window 2: crashed AFTER copying to .bottega/files/ and persisting project_file_id, BEFORE ProjectDb commit.
      // Even if the thread copy in attachmentsDir is already gone, Window 2 recovery reuses project_file_id!
      const fileW2 = yield* Effect.promise(() => writeTempPng(h.tempDir, "w2.png", "WINDOW-2"));
      const regW2 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-w2",
        sourcePath: fileW2,
      });
      const persistedW2 = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId,
        threadAttachmentId: regW2.threadAttachmentId,
        name: "window2.png",
      });
      yield* Effect.promise(() => NodeFSP.rm(regW2.storedPath, { force: true }));
      const armW2 = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-crash-w2",
        onGeneratedImage: { name: "window2.png", requestId: "req-w2" },
      });
      yield* h.sql`
      UPDATE bottega_base_pending_writebacks
      SET state = 'executing',
          source_item_id = 'item-w2',
          thread_attachment_id = ${regW2.threadAttachmentId},
          project_file_id = ${persistedW2.id},
          project_file_type = ${persistedW2.type},
          project_file_size = ${persistedW2.size}
      WHERE id = ${armW2.jobId}
    `;

      // Window 3: crashed AFTER ProjectDb.updateAttachments committed, BEFORE host row became 'completed'.
      // Then user removed the attachment from Shot 3 before restart; recovery MUST replay without resurrecting it!
      const fileW3 = yield* Effect.promise(() => writeTempPng(h.tempDir, "w3.png", "WINDOW-3"));
      const regW3 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-w3",
        sourcePath: fileW3,
      });
      const persistedW3 = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId,
        threadAttachmentId: regW3.threadAttachmentId,
        name: "window3.png",
      });
      const armW3 = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-crash-w3",
        onGeneratedImage: { name: "window3.png", requestId: "req-w3" },
      });
      yield* h.projectDb.updateAttachments({
        projectId: h.projectId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        add: [persistedW3],
        position: "append",
        operationId: "op-crash-w3",
        source: "agent",
      });
      // User removes window3.png before host restart.
      yield* h.projectDb.updateAttachments({
        projectId: h.projectId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        remove: [persistedW3.id],
        operationId: "op-user-remove-w3",
        source: "user",
      });
      yield* h.sql`
      UPDATE bottega_base_pending_writebacks
      SET state = 'executing',
          source_item_id = 'item-w3',
          thread_attachment_id = ${regW3.threadAttachmentId},
          project_file_id = ${persistedW3.id},
          project_file_type = ${persistedW3.type},
          project_file_size = ${persistedW3.size}
      WHERE id = ${armW3.jobId}
    `;

      // Simulate server restart with a fresh ThreadGeneratedMedia instance.
      const restartedMedia = yield* h.rebuildMedia();
      yield* restartedMedia.recoverPendingBaseWritebacks();

      // Window 1 committed and froze display_name.
      const jobW1 = yield* restartedMedia.getPendingWriteback("op-crash-w1");
      expect(jobW1?.state).toBe("completed");
      expect(jobW1?.displayName).toMatch(/^generated-.*\.png$/);
      expect((yield* h.readShot(1)).frames).toHaveLength(1);

      // Window 2 committed reusing persisted project_file_id.
      const jobW2 = yield* restartedMedia.getPendingWriteback("op-crash-w2");
      expect(jobW2?.state).toBe("completed");
      expect((yield* h.readShot(2)).frames).toEqual([persistedW2]);

      // Window 3 replayed cleanly and did NOT resurrect window3.png!
      const jobW3 = yield* restartedMedia.getPendingWriteback("op-crash-w3");
      expect(jobW3?.state).toBe("completed");
      expect((yield* h.readShot(3)).frames).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "writes zero bytes to .bottega/files/ on pre-copy invalidation and keeps projectFileId on mid-copy deletion",
  () =>
    Effect.gen(function* () {
      // Part A: pre-copy deletion, PK reuse, and column retype all fail with ZERO bytes written to .bottega/files/.
      const h = yield* makeHarness();
      const threadId = ThreadId.make("thread-precheck");
      const runId = RunId.make("run-precheck");
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-del-pre",
        onGeneratedImage: { name: "del.png", requestId: "req-del" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-reuse-pre",
        onGeneratedImage: { name: "reuse.png", requestId: "req-reuse" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-retype-pre",
        onGeneratedImage: { name: "retype.png", requestId: "req-retype" },
      });

      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-del",
        requestId: "req-del",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-reuse",
        requestId: "req-reuse",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-retype",
        requestId: "req-retype",
      });

      // Mutate targets BEFORE completion: delete row 1, delete+reinsert row 2, retype frames column before row 3.
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "DELETE FROM shots WHERE id = 1",
        source: "user",
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "DELETE FROM shots WHERE id = 2",
        source: "user",
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "INSERT INTO shots (id, prompt, frames) VALUES (2, 'Replacement', '[]')",
        source: "user",
      });

      const f1 = yield* Effect.promise(() => writeTempPng(h.tempDir, "pre1.png", "PRE1"));
      const f2 = yield* Effect.promise(() => writeTempPng(h.tempDir, "pre2.png", "PRE2"));
      const f3 = yield* Effect.promise(() => writeTempPng(h.tempDir, "pre3.png", "PRE3"));
      const r1 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-del",
        sourcePath: f1,
      });
      const r2 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-reuse",
        sourcePath: f2,
      });
      const r3 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-retype",
        sourcePath: f3,
      });

      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-del",
        threadAttachmentId: r1.threadAttachmentId,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-reuse",
        threadAttachmentId: r2.threadAttachmentId,
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "UPDATE _base_fields SET kind = 'text' WHERE table_name = 'shots' AND column_name = 'frames'",
        source: "user",
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-retype",
        threadAttachmentId: r3.threadAttachmentId,
      });

      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual([]);
      expect((yield* h.media.getPendingWriteback("op-del-pre"))?.state).toBe("failed");
      expect((yield* h.media.getPendingWriteback("op-del-pre"))?.projectFileId).toBeNull();
      expect((yield* h.media.getPendingWriteback("op-reuse-pre"))?.state).toBe("failed");
      expect((yield* h.media.getPendingWriteback("op-reuse-pre"))?.projectFileId).toBeNull();
      expect((yield* h.media.getPendingWriteback("op-retype-pre"))?.state).toBe("failed");
      expect((yield* h.media.getPendingWriteback("op-retype-pre"))?.projectFileId).toBeNull();

      // Part B: mid-copy deletion (after pre-check & project file copy, before ProjectDb commit)
      // retains persisted project_file_id on job & disk without writing table or recreating row.
      let midCopyDb!: ProjectDbModule.ProjectDb["Service"];
      const hMid = yield* makeHarness({
        mediaOptions: {
          onAfterProjectFilePersisted: () =>
            midCopyDb
              .exec({
                projectId: ProjectId.make("proj-storyboard"),
                sql: "DELETE FROM shots WHERE id = 2",
                source: "user",
              })
              .pipe(Effect.asVoid, Effect.orDie),
        },
      });
      midCopyDb = hMid.projectDb;
      const revMid = (yield* hMid.readShot(2)).revision!;
      yield* hMid.media.armPendingWriteback({
        projectId: hMid.projectId,
        threadId,
        runId: RunId.make("run-midcopy"),
        table: "shots",
        tableId: hMid.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: revMid,
        column: "frames",
        operationId: "op-mid-copy-del",
        onGeneratedImage: { name: "mid.png" },
      });
      yield* hMid.media.onImageGenerationStarted({
        threadId,
        runId: RunId.make("run-midcopy"),
        sourceItemId: "item-mid",
        attribution: "exclusive_serial",
      });
      const fMid = yield* Effect.promise(() => writeTempPng(hMid.tempDir, "mid.png", "MID"));
      const rMid = yield* hMid.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-mid",
        sourcePath: fMid,
      });
      yield* hMid.media.onImageGenerationCompleted({
        threadId,
        runId: RunId.make("run-midcopy"),
        sourceItemId: "item-mid",
        threadAttachmentId: rMid.threadAttachmentId,
      });

      const jobMid = yield* hMid.media.getPendingWriteback("op-mid-copy-del");
      expect(jobMid?.state).toBe("failed");
      expect(jobMid?.projectFileId).not.toBeNull();
      expect(yield* Effect.promise(() => listProjectFiles(hMid.projectRoot))).toEqual([
        jobMid!.projectFileId!,
      ]);
      expect((yield* hMid.readShot(2)).row).toBeUndefined();
      expect(
        hMid
          .emittedItems()
          .some((item) => item.type === "system_notice" && item.level === "warning"),
      ).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "retries transient db_error up to limit, fails cleanly on exhaustion, and expires residual armed rows",
  () =>
    Effect.gen(function* () {
      let remainingTransientErrors = 2;
      const h = yield* makeHarness({
        mediaOptions: { maxRetries: 2, autoScheduleRetries: false },
        overrideProjectDb: (real) => ({
          ...real,
          updateAttachments: (input) => {
            if (remainingTransientErrors > 0) {
              remainingTransientErrors -= 1;
              return Effect.fail(
                new ProjectDbError({
                  code: "db_error",
                  message: "SQLITE_BUSY: database is locked",
                }),
              );
            }
            return real.updateAttachments(input);
          },
        }),
      });
      const threadId = ThreadId.make("thread-retry");
      const runId = RunId.make("run-retry");
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;

      const arm = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-transient-1",
        onGeneratedImage: { name: "retry.png" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-retry",
        attribution: "exclusive_serial",
      });
      const f = yield* Effect.promise(() => writeTempPng(h.tempDir, "retry.png", "RETRY"));
      const reg = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-retry",
        sourcePath: f,
      });

      // Attempt 1 -> transient error -> executing, retry_count = 1.
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-retry",
        threadAttachmentId: reg.threadAttachmentId,
      });
      let job = yield* h.media.getPendingWriteback("op-transient-1");
      expect(job?.state).toBe("executing");
      expect(job?.retryCount).toBe(1);

      // Attempt 2 -> transient error -> executing, retry_count = 2.
      yield* h.media.executePendingWriteback(arm.jobId);
      job = yield* h.media.getPendingWriteback("op-transient-1");
      expect(job?.state).toBe("executing");
      expect(job?.retryCount).toBe(2);

      // Attempt 3 -> succeeds!
      yield* h.media.executePendingWriteback(arm.jobId);
      job = yield* h.media.getPendingWriteback("op-transient-1");
      expect(job?.state).toBe("completed");
      expect((yield* h.readShot(1)).frames.map((item) => item.name)).toEqual(["retry.png"]);

      // Residual armed job expires cleanly when the run finishes with no active images.
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-residual",
        onGeneratedImage: { name: "never-generated.png" },
      });
      yield* h.media.expireResidualArmed({ threadId, runId });
      expect((yield* h.media.getPendingWriteback("op-residual"))?.state).toBe("expired");
      expect((yield* h.media.getPendingWriteback("op-transient-1"))?.state).toBe("completed");
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "imports by threadAttachmentId after temp savedPath deletion and blocks cross-thread or pending ids",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const threadA = ThreadId.make("thread-owner-a");
      const threadB = ThreadId.make("thread-other-b");
      const tempPath = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "ephemeral.png", "NEXT-TURN"),
      );
      const registered = yield* h.media.registerGeneratedImage({
        threadId: threadA,
        sourceItemId: "item-ephemeral",
        sourcePath: tempPath,
      });

      // Temp savedPath disappears before the next turn.
      yield* Effect.promise(() => NodeFSP.rm(tempPath, { force: true }));

      // Owner thread can still import by threadAttachmentId.
      const imported = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId: threadA,
        threadAttachmentId: registered.threadAttachmentId,
        name: "saved-later.png",
      });
      expect(imported.name).toBe("saved-later.png");
      expect(imported.type).toBe("image/png");
      expect(imported.size).toBe(makePngBytes("NEXT-TURN").byteLength);

      // Cross-thread access is rejected.
      const crossThread = yield* h.media
        .attachThreadAttachmentToProject({
          projectId: h.projectId,
          threadId: threadB,
          threadAttachmentId: registered.threadAttachmentId,
        })
        .pipe(Effect.flip);
      expect(crossThread.code).toBe("invalid_request");

      // Pending and path-traversal ids are rejected.
      for (const badId of [
        "pending-00000000-0000-4000-8000-000000000001",
        "../escape",
        "thread-owner-a/bad",
        "",
      ]) {
        const rejected = yield* h.media
          .attachThreadAttachmentToProject({
            projectId: h.projectId,
            threadId: threadA,
            threadAttachmentId: badId,
          })
          .pipe(Effect.flip);
        expect(rejected.code).toBe("invalid_request");
      }
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "cleans up thread generated-image copies on delete, preserves live fork references, and never touches .bottega/files/",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const parentThread = ThreadId.make("thread-gc-parent");
      const forkThread = ThreadId.make("thread-gc-fork");
      const parentRun = RunId.make("run-gc-1");

      const sourcePng = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "gc-shot.png", "GC-SHOT"),
      );
      const registered = yield* h.media.registerGeneratedImage({
        threadId: parentThread,
        sourceItemId: "item-gc-1",
        sourcePath: sourcePng,
      });
      const projectCopy = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId: parentThread,
        threadAttachmentId: registered.threadAttachmentId,
        name: "gc-shot.png",
      });

      const now = yield* DateTime.now;
      const nowIso = DateTime.formatIso(now);
      const parentPayload = JSON.stringify({
        id: parentThread,
        projectId: h.projectId,
        title: "Parent",
        deletedAt: null,
      });
      const forkPayload = JSON.stringify({
        id: forkThread,
        projectId: h.projectId,
        title: "Fork",
        deletedAt: null,
        forkedFrom: { type: "run", threadId: parentThread, runId: parentRun },
      });
      const itemPayload = JSON.stringify({
        type: "dynamic_tool",
        id: TurnItemId.make("img-gc-item"),
        threadId: parentThread,
        runId: parentRun,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 0,
        status: "completed",
        toolName: "image_gen.imagegen",
        title: "Image generated",
        input: { prompt: "GC shot" },
        output: { status: "completed", threadAttachmentId: registered.threadAttachmentId },
        startedAt: nowIso,
        completedAt: nowIso,
        updatedAt: nowIso,
      });

      yield* h.sql`
      INSERT INTO orchestration_v2_projection_threads
        (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
      VALUES
        (${parentThread}, ${h.projectId}, 'Parent', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${parentPayload}),
        (${forkThread}, ${h.projectId}, 'Fork', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${forkPayload})
    `;
      yield* h.sql`
      INSERT INTO orchestration_v2_projection_runs
        (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
      VALUES
        (${parentRun}, ${parentThread}, 0, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}')
    `;
      yield* h.sql`
      INSERT INTO orchestration_v2_projection_turn_items
        (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
      VALUES
        ('img-gc-item', ${parentThread}, ${parentRun}, NULL, 0, 'dynamic_tool', 'completed', ${nowIso}, ${itemPayload})
    `;
      yield* h.sql`
      INSERT INTO orchestration_v2_projection_context_transfers
        (context_transfer_id, source_thread_id, target_thread_id, type, status, updated_at, payload_json)
      VALUES
        ('ct-gc-fork', ${parentThread}, ${forkThread}, 'fork', 'completed', ${nowIso}, '{}')
    `;

      const serverConfig = ServerConfig.ServerConfig.of({
        stateDir: NodePath.dirname(h.attachmentsDir),
        attachmentsDir: h.attachmentsDir,
      } as never);
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const cleanup = yield* ResourceCleanupService.ResourceCleanupService.pipe(
        Effect.provide(
          ResourceCleanupService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(ServerConfig.ServerConfig, serverConfig),
                Layer.succeed(TerminalManager, TerminalManager.of({} as never)),
                Layer.succeed(PreviewManager, PreviewManager.of({} as never)),
                Layer.succeed(DeviceService, DeviceService.of({} as never)),
                Layer.succeed(ScheduledTaskService, ScheduledTaskService.of({} as never)),
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        ),
      );

      // 1. Soft-deleting parent while fork is alive MUST retain the shared generated-image attachment.
      yield* h.sql`
      UPDATE orchestration_v2_projection_threads
      SET deleted_at = ${nowIso}
      WHERE thread_id = ${parentThread}
    `;
      const deletableWhileForkAlive = yield* projections.getThreadAttachmentIds(parentThread);
      expect(deletableWhileForkAlive).not.toContain(registered.threadAttachmentId);
      yield* cleanup.cleanupAttachments(deletableWhileForkAlive);
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: registered.threadAttachmentId,
        }),
      ).not.toBeNull();

      // 2. Deleting the fork releases the attachment for GC, deleting the thread copy while keeping .bottega/files/ intact.
      const deletableOnForkDelete = yield* projections.getThreadAttachmentIds(forkThread);
      expect(deletableOnForkDelete).toContain(registered.threadAttachmentId);
      yield* cleanup.cleanupAttachments(deletableOnForkDelete);
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: registered.threadAttachmentId,
        }),
      ).toBeNull();
      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual([
        projectCopy.id,
      ]);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        ProjectionStore.layer.pipe(
          Layer.provideMerge(SqlitePersistence.layerMemory),
          Layer.provide(NodeCryptoLayer.layer),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);

it.effect(
  "closes the core cross-thread storyboard E2E loop: arm -> insert & edit -> auto-writeback + Base route -> Agent 2 rowUpdate -> candidate-only then explicit attach",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const run1 = RunId.make("run-agent-1");
      const run2 = RunId.make("run-agent-2");
      const thread1 = {
        ...liveThreadShell(ThreadId.make("thread-agent-1")),
        projectId: h.projectId,
        activeRunId: run1,
        latestRunId: run1,
      };
      const thread2 = {
        ...liveThreadShell(ThreadId.make("thread-agent-2")),
        projectId: h.projectId,
        activeRunId: run2,
        latestRunId: run2,
      };

      const mcpClient = McpSchema.McpServerClient.of({
        clientId: 1,
        protocolVersion: "2025-06-18",
        clientCapabilities: {},
        clientInfo: { name: "e2e-test", version: "1" },
        initializePayload: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "e2e-test", version: "1" },
        },
        getClient: Effect.die("No transport needed"),
      });

      const mcpLayer = toolkitRegistration(BaseToolkit, BaseHandlers.layer).pipe(
        Layer.provideMerge(layerInProcessMcpServer),
        Layer.provide(NodeCryptoLayer.layer),
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(
              ThreadManagementService,
              ThreadManagementService.of({
                getThreadShell: (id: ThreadId) =>
                  Effect.succeed([thread1, thread2].find((caller) => caller.id === id) ?? null),
              } as never),
            ),
            Layer.succeed(ProjectDbModule.ProjectDb, h.projectDb),
            Layer.succeed(ThreadGeneratedMedia, h.media),
            Layer.succeed(
              ProviderInstanceRegistry,
              ProviderInstanceRegistry.of({
                getInstance: () => Effect.succeed({ driverKind: "codex" } as never),
              } as never),
            ),
            Layer.succeed(AppRegistry, AppRegistry.of({} as never)),
          ),
        ),
      );

      const callBase = (caller: typeof thread1, toolName: string, args: Record<string, unknown>) =>
        Effect.gen(function* () {
          const server = yield* McpServer.McpServer;
          return yield* server.callTool({ name: toolName, arguments: args }).pipe(
            Effect.provideService(McpSchema.McpServerClient, mcpClient),
            Effect.provideService(McpInvocationContext, {
              environmentId: EnvironmentId.make("e2e-env"),
              requestNamespace: "e2e-env",
              thread: {
                threadId: caller.id,
                providerSessionId: "e2e-session",
                providerInstanceId: caller.providerInstanceId,
              },
              client: undefined,
              issuedAt: 0,
              capabilities: new Set<never>(),
            }),
          );
        }).pipe(Effect.provide(mcpLayer));

      // 1. Agent 1 queries Shot 2 with recordIdentity and arms async writeback.
      const query1 = yield* callBase(thread1, BOTTEGA_BASE_TOOLS.query, {
        sql: "SELECT id, prompt, frames FROM shots WHERE id = 2",
        withRecordIdentity: "shots",
      });
      expect(query1.isError).not.toBe(true);
      const identity1 = (
        query1.structuredContent as {
          recordIdentity: { tableId: string; rowRevisions: string[] };
        }
      ).recordIdentity;

      const armResult = yield* callBase(thread1, BOTTEGA_BASE_TOOLS.updateAttachments, {
        table: "shots",
        tableId: identity1.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: identity1.rowRevisions[0]!,
        column: "frames",
        operationId: "op-e2e-shot-2",
        onGeneratedImage: { name: "shot-02-hero.png" },
      });
      expect(armResult.isError).not.toBe(true);
      expect(armResult.structuredContent).toMatchObject({
        status: "armed",
        operationId: "op-e2e-shot-2",
      });

      // Armed tool item must NOT show a Base record link.
      const now = yield* DateTime.now;
      const armedTurnItem: OrchestrationV2TurnItem = {
        type: "dynamic_tool",
        id: TurnItemId.make("armed-call-1"),
        threadId: thread1.id,
        runId: run1,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 0,
        status: "completed",
        toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
        title: "Update Base",
        input: {
          table: "shots",
          tableId: identity1.tableId,
          column: "frames",
          onGeneratedImage: {},
        },
        output: armResult.structuredContent,
        startedAt: now,
        completedAt: now,
        updatedAt: now,
      };
      expect(baseRouteForTool(armedTurnItem)).toBeUndefined();

      // 2. Image starts; WHILE waiting, insert a new row BEFORE Shot 2 (id = 0) AND edit Shot 2 text!
      yield* h.media.onImageGenerationStarted({
        threadId: thread1.id,
        runId: run1,
        sourceItemId: "img-e2e-shot-2",
        attribution: "exclusive_serial",
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "INSERT INTO shots (id, prompt, frames) VALUES (0, 'Inserted prologue before Shot 2', '[]')",
        source: "user",
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "UPDATE shots SET prompt = 'Updated rainy alley' WHERE id = 2",
        source: "user",
      });

      // 3. Image completes -> registers thread copy -> auto-writes back to original Shot 2 (id = 2).
      const heroPng = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "shot2-hero.png", "E2E-HERO"),
      );
      const registeredHero = yield* h.media.registerGeneratedImage({
        threadId: thread1.id,
        sourceItemId: "img-e2e-shot-2",
        sourcePath: heroPng,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId: thread1.id,
        runId: run1,
        sourceItemId: "img-e2e-shot-2",
        threadAttachmentId: registeredHero.threadAttachmentId,
        savedPath: heroPng,
      });

      // Verify emitted committed Base writeback item routes directly to original Shot 2 and says "Saved to table".
      const committedItem = h
        .emittedItems()
        .find(
          (item) =>
            item.type === "dynamic_tool" &&
            item.id === TurnItemId.make("base-writeback:op-e2e-shot-2"),
        );
      expect(committedItem).toBeDefined();
      const committedRoute = baseRouteForTool(committedItem);
      expect(committedRoute).toBeTruthy();
      expect(baseTargetFromRoute(committedRoute!)).toEqual({
        table: "shots",
        record: '[["id","integer",2]]',
      });

      // Original Shot 2 has BOTH the edited prompt AND the newly generated image; inserted row 0 is untouched.
      const shot0 = yield* h.readShot(0);
      const shot2AfterWriteback = yield* h.readShot(2);
      expect(shot0.frames).toEqual([]);
      expect(shot2AfterWriteback.row?.prompt).toBe("Updated rainy alley");
      expect(shot2AfterWriteback.frames).toHaveLength(1);
      expect(shot2AfterWriteback.frames[0]!.name).toBe("shot-02-hero.png");
      const heroFileId = shot2AfterWriteback.frames[0]!.id;

      // 4. Switch to Agent 2 (Thread 2): edit Shot 2 text via bottega_base_exec(rowUpdate) -> existing image preserved!
      const query2 = yield* callBase(thread2, BOTTEGA_BASE_TOOLS.query, {
        sql: "SELECT id, prompt, frames FROM shots WHERE id = 2",
        withRecordIdentity: "shots",
      });
      const identity2 = (
        query2.structuredContent as {
          recordIdentity: { tableId: string; rowRevisions: string[] };
        }
      ).recordIdentity;
      const rowUpdate = yield* callBase(thread2, BOTTEGA_BASE_TOOLS.exec, {
        rowUpdate: {
          table: "shots",
          tableId: identity2.tableId,
          key: [{ column: "id", storage: "integer", value: 2 }],
          recordRevision: identity2.rowRevisions[0]!,
          columns: [
            {
              column: "prompt",
              expected: { storage: "text", value: "Updated rainy alley" },
              next: { storage: "text", value: "Final director cut" },
              kind: "non_attachment",
            },
          ],
        },
      });
      expect(rowUpdate.isError).not.toBe(true);
      expect(rowUpdate.structuredContent).toMatchObject({ status: "updated" });

      const shot2AfterAgent2 = yield* h.readShot(2);
      expect(shot2AfterAgent2.row?.prompt).toBe("Final director cut");
      expect(shot2AfterAgent2.frames).toHaveLength(1);
      expect(shot2AfterAgent2.frames[0]!.id).toBe(heroFileId);

      // 5. Candidate-only generation (not armed) makes ZERO changes to .bottega/files/ and Base table.
      const filesBeforeCand = yield* Effect.promise(() => listProjectFiles(h.projectRoot));
      const candRun = RunId.make("run-agent-1-cand");
      const thread1Cand = { ...thread1, activeRunId: candRun, latestRunId: candRun };
      yield* h.media.onImageGenerationStarted({
        threadId: thread1Cand.id,
        runId: candRun,
        sourceItemId: "img-e2e-cand",
        attribution: "exclusive_serial",
      });
      const candPng = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "candidate-alt.png", "E2E-CANDIDATE"),
      );
      const registeredCand = yield* h.media.registerGeneratedImage({
        threadId: thread1Cand.id,
        sourceItemId: "img-e2e-cand",
        sourcePath: candPng,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId: thread1Cand.id,
        runId: candRun,
        sourceItemId: "img-e2e-cand",
        threadAttachmentId: registeredCand.threadAttachmentId,
        savedPath: candPng,
      });
      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual(filesBeforeCand);
      expect((yield* h.readShot(2)).frames).toHaveLength(1);

      // 6. Temp candidate path is removed on the next turn, yet explicit attach by threadAttachmentId succeeds!
      yield* Effect.promise(() => NodeFSP.rm(candPng, { force: true }));
      const attachedCand = yield* callBase(thread1Cand, BOTTEGA_BASE_TOOLS.attachFile, {
        threadAttachmentId: registeredCand.threadAttachmentId,
        name: "shot-02-alt.png",
      });
      expect(attachedCand.isError).not.toBe(true);
      const candMeta = attachedCand.structuredContent as {
        id: string;
        name: string;
        type: string;
        size: number;
      };
      const explicitWrite = yield* callBase(thread1Cand, BOTTEGA_BASE_TOOLS.updateAttachments, {
        table: "shots",
        tableId: identity2.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: identity2.rowRevisions[0]!,
        column: "frames",
        add: [candMeta],
        position: "append",
        operationId: `op-explicit-cand-${NodeCrypto.randomUUID().slice(0, 8)}`,
      });
      expect(explicitWrite.isError).not.toBe(true);
      expect(explicitWrite.structuredContent).toMatchObject({ status: "updated" });
      const finalShot2 = yield* h.readShot(2);
      expect(finalShot2.row?.prompt).toBe("Final director cut");
      expect(finalShot2.frames.map((item) => item.name)).toEqual([
        "shot-02-hero.png",
        "shot-02-alt.png",
      ]);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "allocates strictly monotonic post-image ordinals via EventSink/TurnItemPositionStore for multi-image writebacks and failure notices",
  () =>
    Effect.gen(function* () {
      const realEventSink = yield* EventSinkV2;
      const h = yield* makeHarness({ eventSink: realEventSink });
      const positions = yield* TurnItemPositionStore.TurnItemPositionStoreV2;
      const threadId = ThreadId.make("thread-ordinal-order");
      const runId = RunId.make("run-ordinal-order");
      const nowIso = DateTime.formatIso(yield* DateTime.now);

      // Seed thread + run ordinal = 2 (range [2_000_000, 2_999_999]) with user message and two image_gen items.
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${threadId}, ${h.projectId}, 'Ordinal Thread', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: threadId, projectId: h.projectId, title: "Ordinal Thread", deletedAt: null })})
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${runId}, ${threadId}, 2, 'codex', 'running', ${nowIso}, NULL, '{}')
      `;
      const userOrdinal = yield* positions.allocate({
        threadId,
        turnItemId: TurnItemId.make("user-msg-1"),
        runId,
        placement: "run_start",
      });
      const img1Ordinal = yield* positions.allocate({
        threadId,
        turnItemId: TurnItemId.make("img-item-1"),
        runId,
      });
      const img2Ordinal = yield* positions.allocate({
        threadId,
        turnItemId: TurnItemId.make("img-item-2"),
        runId,
      });

      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      // Arm 3 images: 1 & 2 succeed, 3 fails pre-check (deleted row).
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-ord-1",
        onGeneratedImage: { name: "ord-1.png", requestId: "req-ord-1" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-ord-2",
        onGeneratedImage: { name: "ord-2.png", requestId: "req-ord-2" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-ord-3",
        onGeneratedImage: { name: "ord-3.png", requestId: "req-ord-3" },
      });

      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "img-item-1",
        requestId: "req-ord-1",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "img-item-2",
        requestId: "req-ord-2",
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "img-item-3",
        requestId: "req-ord-3",
      });
      yield* h.projectDb.exec({
        projectId: h.projectId,
        sql: "DELETE FROM shots WHERE id = 3",
        source: "user",
      });

      const f1 = yield* Effect.promise(() => writeTempPng(h.tempDir, "ord1.png", "ORD1"));
      const f2 = yield* Effect.promise(() => writeTempPng(h.tempDir, "ord2.png", "ORD2"));
      const f3 = yield* Effect.promise(() => writeTempPng(h.tempDir, "ord3.png", "ORD3"));
      const r1 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "img-item-1",
        sourcePath: f1,
      });
      const r2 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "img-item-2",
        sourcePath: f2,
      });
      const r3 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "img-item-3",
        sourcePath: f3,
      });

      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "img-item-1",
        threadAttachmentId: r1.threadAttachmentId,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "img-item-2",
        threadAttachmentId: r2.threadAttachmentId,
      });
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "img-item-3",
        threadAttachmentId: r3.threadAttachmentId,
      });

      const stored = yield* h.sql<{ turn_item_id: string; ordinal: number }>`
        SELECT turn_item_id, ordinal
        FROM orchestration_v2_projection_turn_items
        WHERE thread_id = ${threadId}
        ORDER BY ordinal ASC
      `;
      const byId = new Map(stored.map((row) => [row.turn_item_id, row.ordinal]));
      const wb1 = byId.get("base-writeback:op-ord-1");
      const wb2 = byId.get("base-writeback:op-ord-2");
      const fail3 = byId.get("base-writeback-failed:op-ord-3");
      expect(wb1).toBeDefined();
      expect(wb2).toBeDefined();
      expect(fail3).toBeDefined();
      expect(userOrdinal).toBe(2_000_000);
      expect(img1Ordinal).toBeGreaterThan(userOrdinal);
      expect(wb1!).toBeGreaterThan(img2Ordinal);
      expect(wb2!).toBeGreaterThan(wb1!);
      expect(fail3!).toBeGreaterThan(wb2!);
    }).pipe(Effect.scoped, Effect.provide(makeEventSinkTestLayer())),
);

it.effect(
  "resolves, imports, and garbage-collects both non-PNG image extensions (.webp) and .bin fallback copies",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const threadId = ThreadId.make("thread-ext-gc");
      const runId = RunId.make("run-ext-gc");
      const nowIso = DateTime.formatIso(yield* DateTime.now);

      // Minimal RIFF/WEBP header + an unrecognized binary payload that falls back to .bin.
      const webpPath = NodePath.join(h.tempDir, "frame.webp");
      const binPath = NodePath.join(h.tempDir, "raw.unknownext");
      const webpBytes = Buffer.concat([
        Buffer.from("RIFF", "ascii"),
        Buffer.from([0x14, 0x00, 0x00, 0x00]),
        Buffer.from("WEBP", "ascii"),
        Buffer.from("VP8 ", "ascii"),
        Buffer.from([0x04, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04]),
      ]);
      const binBytes = Buffer.from([0x01, 0x02, 0x03, 0x04, 0xfe, 0xed, 0xfa, 0xce]);
      yield* Effect.promise(() =>
        Promise.all([NodeFSP.writeFile(webpPath, webpBytes), NodeFSP.writeFile(binPath, binBytes)]),
      );

      const regWebp = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-webp",
        sourcePath: webpPath,
      });
      const regBin = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-bin",
        sourcePath: binPath,
      });
      expect(regWebp.storedPath.endsWith(".webp")).toBe(true);
      expect(regBin.storedPath.endsWith(".bin")).toBe(true);
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: regWebp.threadAttachmentId,
        }),
      ).toBe(regWebp.storedPath);
      expect(
        resolveAttachmentPathById({
          attachmentsDir: h.attachmentsDir,
          attachmentId: regBin.threadAttachmentId,
        }),
      ).toBe(regBin.storedPath);

      // Both are importable to project storage after temp paths disappear.
      yield* Effect.promise(() =>
        Promise.all([NodeFSP.rm(webpPath, { force: true }), NodeFSP.rm(binPath, { force: true })]),
      );
      const importedWebp = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId,
        threadAttachmentId: regWebp.threadAttachmentId,
        name: "scene.webp",
      });
      const importedBin = yield* h.media.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId,
        threadAttachmentId: regBin.threadAttachmentId,
        name: "payload.bin",
      });
      expect(importedWebp.type).toBe("image/webp");
      expect(importedBin.type).toBe("application/octet-stream");

      // Record both in projection and verify thread deletion GC removes both .webp and .bin copies from attachmentsDir.
      const threadPayload = JSON.stringify({
        id: threadId,
        projectId: h.projectId,
        title: "Ext GC",
        deletedAt: null,
      });
      const makeItemJson = (id: string, threadAttachmentId: string) =>
        JSON.stringify({
          type: "dynamic_tool",
          id: TurnItemId.make(id),
          threadId,
          runId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 0,
          status: "completed",
          toolName: "image_gen.imagegen",
          title: "Image generated",
          input: {},
          output: { status: "completed", threadAttachmentId },
          startedAt: nowIso,
          completedAt: nowIso,
          updatedAt: nowIso,
        });
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${threadId}, ${h.projectId}, 'Ext GC', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${threadPayload})
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${runId}, ${threadId}, 0, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}')
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('img-ext-webp', ${threadId}, ${runId}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${makeItemJson("img-ext-webp", regWebp.threadAttachmentId)}),
          ('img-ext-bin', ${threadId}, ${runId}, NULL, 2, 'dynamic_tool', 'completed', ${nowIso}, ${makeItemJson("img-ext-bin", regBin.threadAttachmentId)})
      `;

      const serverConfig = ServerConfig.ServerConfig.of({
        stateDir: NodePath.dirname(h.attachmentsDir),
        attachmentsDir: h.attachmentsDir,
      } as never);
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const cleanup = yield* ResourceCleanupService.ResourceCleanupService.pipe(
        Effect.provide(
          ResourceCleanupService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(ServerConfig.ServerConfig, serverConfig),
                Layer.succeed(TerminalManager, TerminalManager.of({} as never)),
                Layer.succeed(PreviewManager, PreviewManager.of({} as never)),
                Layer.succeed(DeviceService, DeviceService.of({} as never)),
                Layer.succeed(ScheduledTaskService, ScheduledTaskService.of({} as never)),
              ),
            ),
            Layer.provide(NodeServices.layer),
          ),
        ),
      );

      const deletable = yield* projections.getThreadAttachmentIds(threadId);
      expect(deletable).toContain(regWebp.threadAttachmentId);
      expect(deletable).toContain(regBin.threadAttachmentId);
      yield* cleanup.cleanupAttachments(deletable);
      expect(yield* Effect.promise(() => NodeFSP.readdir(h.attachmentsDir))).toEqual([]);
      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toEqual(
        [importedWebp.id, importedBin.id].sort(),
      );
    }).pipe(
      Effect.scoped,
      Effect.provide(
        ProjectionStore.layer.pipe(
          Layer.provideMerge(SqlitePersistence.layerMemory),
          Layer.provide(NodeCryptoLayer.layer),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);

it.effect(
  "refuses unconfirmed or mixed keyed/unkeyed attribution, retries lost completion chat events before marking completed, and returns real settled states on replay",
  () =>
    Effect.gen(function* () {
      let failNextSinkWrite = false;
      const recordedEvents: OrchestrationV2DomainEvent[] = [];
      const flakySink = EventSinkV2.of({
        write: ({ events }: { readonly events: ReadonlyArray<OrchestrationV2DomainEvent> }) => {
          if (failNextSinkWrite) {
            failNextSinkWrite = false;
            return Effect.fail(
              new ProjectDbError({
                code: "db_error",
                message: "simulated eventSink write outage",
              }),
            );
          }
          recordedEvents.push(...events);
          return Effect.succeed({ acceptedEventIds: events.map((event) => event.id) });
        },
        readThreadEvents: () => Effect.succeed([]),
        readEventsAfter: () => Effect.succeed([]),
      } as never);

      const h = yield* makeHarness({ eventSink: flakySink });
      const threadId = ThreadId.make("thread-f1-f3-f5");
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      // F1a: unkeyed start WITHOUT explicit attribution === "exclusive_serial" must NOT guess-bind.
      const runUnconfirmed = RunId.make("run-unconfirmed");
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runUnconfirmed,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-unconfirmed",
        onGeneratedImage: { name: "no-guess.png" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runUnconfirmed,
        sourceItemId: "item-unconfirmed",
      });
      expect((yield* h.media.getPendingWriteback("op-unconfirmed"))?.state).toBe("failed");

      // F1b: mixed keyed + unkeyed armed jobs in the same run must NOT bind the unkeyed job on an unkeyed start.
      const runMixed = RunId.make("run-mixed-keyed");
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runMixed,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-mixed-keyed",
        onGeneratedImage: { name: "keyed.png", requestId: "req-mixed" },
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runMixed,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-mixed-unkeyed",
        onGeneratedImage: { name: "unkeyed.png" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runMixed,
        sourceItemId: "item-mixed",
        attribution: "exclusive_serial",
      });
      expect((yield* h.media.getPendingWriteback("op-mixed-unkeyed"))?.state).toBe("failed");
      expect((yield* h.media.getPendingWriteback("op-mixed-keyed"))?.state).toBe("armed");

      // F3 + F5: EventSink failure after ProjectDb commit keeps job executing; recovery emits record link,
      // reconciles original armed tool item, transitions to completed, and replays return actual settled state.
      const runEventCrash = RunId.make("run-event-crash");
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const armRow = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runEventCrash,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-event-crash",
        onGeneratedImage: { name: "crash-safe.png" },
      });
      // Seed the original armed MCP call item in projection so settlement reconciles it (F5).
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('mcp-armed-orig', ${threadId}, ${runEventCrash}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${JSON.stringify(
            {
              type: "dynamic_tool",
              id: TurnItemId.make("mcp-armed-orig"),
              threadId,
              runId: runEventCrash,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: "completed",
              toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
              title: "Update Base",
              input: { table: "shots", operationId: "op-event-crash", onGeneratedImage: {} },
              output: { status: "armed", jobId: armRow.jobId, operationId: "op-event-crash" },
              startedAt: nowIso,
              completedAt: nowIso,
              updatedAt: nowIso,
            },
          )})
      `;

      yield* h.media.onImageGenerationStarted({
        threadId,
        runId: runEventCrash,
        sourceItemId: "item-event-crash",
        attribution: "exclusive_serial",
      });
      const fCrash = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "event-crash.png", "EVENT-CRASH"),
      );
      const rCrash = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-event-crash",
        sourcePath: fCrash,
      });

      // Fail EventSink write on first completion attempt (ProjectDb commits, chat event fails).
      failNextSinkWrite = true;
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId: runEventCrash,
        sourceItemId: "item-event-crash",
        threadAttachmentId: rCrash.threadAttachmentId,
      });
      const afterCrash = yield* h.media.getPendingWriteback("op-event-crash");
      expect(afterCrash?.state).toBe("executing");
      expect(afterCrash?.retryCount).toBe(0);
      expect(afterCrash?.committedAt).not.toBeNull();
      expect((yield* h.readShot(3)).frames).toHaveLength(1);

      // Recovery replays updateAttachments idempotently, emits deterministic chat item with record link,
      // reconciles original armed item, and marks job completed.
      yield* h.media.recoverPendingBaseWritebacks();
      expect((yield* h.media.getPendingWriteback("op-event-crash"))?.state).toBe("completed");
      const committedEvent = recordedEvents.find(
        (event) =>
          event.type === "turn-item.updated" &&
          event.payload.id === TurnItemId.make("base-writeback:op-event-crash"),
      );
      expect(committedEvent).toBeDefined();
      expect(
        baseRouteForTool(
          committedEvent?.type === "turn-item.updated" ? committedEvent.payload : undefined,
        ),
      ).toContain("table/shots/record/");
      const reconciledOriginal = recordedEvents.find(
        (event) =>
          event.type === "turn-item.updated" &&
          event.payload.id === TurnItemId.make("mcp-armed-orig"),
      );
      expect(
        reconciledOriginal?.type === "turn-item.updated" &&
          reconciledOriginal.payload.type === "dynamic_tool"
          ? reconciledOriginal.payload.output
          : undefined,
      ).toMatchObject({ status: "completed", operationId: "op-event-crash" });

      // F5: Replaying settled operations returns actual status (completed / failed / expired), never stale "armed".
      const replayCompleted = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runEventCrash,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-event-crash",
        onGeneratedImage: { name: "crash-safe.png" },
      });
      expect(replayCompleted).toMatchObject({ status: "completed", replayed: true });

      const replayFailed = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runUnconfirmed,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-unconfirmed",
        onGeneratedImage: { name: "no-guess.png" },
      });
      expect(replayFailed).toMatchObject({ status: "failed", replayed: true });
      expect(replayFailed.lastError).toBeTruthy();
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "verifies persisted generated-image ownership after restart, serves durable embeds across temp deletion and live forks, and cancels/purges jobs on thread deletion",
  () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      // Two distinct raw threadIds whose sanitized segments collide (same toSafeThreadAttachmentSegment!).
      const threadA = ThreadId.make("thread-collide:a/b");
      const threadB = ThreadId.make("thread-collide:a-b");
      expect(toSafeThreadAttachmentSegment(threadA)).toBe(toSafeThreadAttachmentSegment(threadB));
      const forkThread = ThreadId.make("thread-live-fork");
      const runA = RunId.make("run-a-1");

      const tempImg = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "candidate-durable.png", "DURABLE-EMBED"),
      );
      const reg = yield* h.media.registerGeneratedImage({
        threadId: threadA,
        sourceItemId: "item-cand-persist",
        sourcePath: tempImg,
      });

      // Also place an ordinary non-generated user attachment for threadA in attachmentsDir.
      const ordinaryId = createAttachmentId(threadA, "upload")!;
      yield* Effect.promise(() =>
        NodeFSP.writeFile(
          NodePath.join(h.attachmentsDir, `${ordinaryId}.png`),
          makePngBytes("USER-UPLOAD"),
        ),
      );

      // Persist threadA, its run, its generated-image projection item, and a live run fork of threadA.
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${threadA}, ${h.projectId}, 'Thread A', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: threadA, projectId: h.projectId, title: "Thread A", deletedAt: null })}),
          (${forkThread}, ${h.projectId}, 'Live Fork', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: forkThread, projectId: h.projectId, title: "Live Fork", deletedAt: null, forkedFrom: { type: "run", threadId: threadA, runId: runA }, lineage: { sideChat: false } })})
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${runA}, ${threadA}, 0, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}')
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('img-cand-item', ${threadA}, ${runA}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${JSON.stringify(
            {
              type: "dynamic_tool",
              id: TurnItemId.make("img-cand-item"),
              threadId: threadA,
              runId: runA,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: "completed",
              toolName: "image_gen.imagegen",
              title: "Image generated",
              input: {},
              output: {
                status: "completed",
                savedPath: tempImg,
                threadAttachmentId: reg.threadAttachmentId,
              },
              startedAt: nowIso,
              completedAt: nowIso,
              updatedAt: nowIso,
            },
          )})
      `;

      // Delete temporary provider file AND rebuild a fresh post-restart ThreadGeneratedMedia (empty in-memory maps).
      yield* Effect.promise(() => NodeFSP.rm(tempImg, { force: true }));
      const restartedMedia = yield* h.rebuildMedia();

      // F7: Exact owning thread succeeds after restart for unarmed candidate; colliding threadB & ordinary uploads are rejected.
      const okAttach = yield* restartedMedia.attachThreadAttachmentToProject({
        projectId: h.projectId,
        threadId: threadA,
        threadAttachmentId: reg.threadAttachmentId,
        name: "cand-after-restart.png",
      });
      expect(okAttach.name).toBe("cand-after-restart.png");

      const collideRejected = yield* restartedMedia
        .attachThreadAttachmentToProject({
          projectId: h.projectId,
          threadId: threadB,
          threadAttachmentId: reg.threadAttachmentId,
        })
        .pipe(Effect.flip);
      expect(collideRejected.code).toBe("invalid_request");

      const ordinaryRejected = yield* restartedMedia
        .attachThreadAttachmentToProject({
          projectId: h.projectId,
          threadId: threadA,
          threadAttachmentId: ordinaryId,
        })
        .pipe(Effect.flip);
      expect(ordinaryRejected.code).toBe("invalid_request");

      // F8: AssetAccess resolves deleted temp savedPath through stored thread attachment after restart AND from live fork.
      const stateDir = NodePath.dirname(h.attachmentsDir);
      const assetConfigLayer = Layer.succeed(
        ServerConfig.ServerConfig,
        ServerConfig.ServerConfig.of({
          stateDir,
          attachmentsDir: h.attachmentsDir,
          secretsDir: NodePath.join(stateDir, "secrets"),
          baseDir: stateDir,
          dbPath: NodePath.join(stateDir, "statev2.sqlite"),
        } as never),
      );
      const assetLayer = Layer.mergeAll(
        assetConfigLayer,
        Layer.succeed(ThreadGeneratedMedia, restartedMedia),
        Layer.succeed(OrchestratorV2, OrchestratorV2.of({} as never)),
        Layer.succeed(BuiltInDrivers.SourceControlDrivers, BuiltInDrivers.fromInstances([])),
        WorkspacePaths.layer,
        ProjectFaviconResolver.layer.pipe(
          Layer.provide(WorkspacePaths.layer),
          Layer.provide(T3ProjectFileLoader.layer),
        ),
        NativeAppIconResolver.layer.pipe(Layer.provide(assetConfigLayer)),
        AssetSigner.layer.pipe(
          Layer.provideMerge(ServerSecretStore.layer.pipe(Layer.provide(assetConfigLayer))),
        ),
        WorkspacePreviewRevisions.layer,
      ).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCryptoLayer.layer)));

      for (const viewerThreadId of [threadA, forkThread]) {
        const issued = yield* issueAssetUrl({
          resource: { _tag: "media-file", threadId: viewerThreadId, path: tempImg },
        }).pipe(Effect.provide(assetLayer));
        expect(issued.relativeUrl.startsWith(`${ASSET_ROUTE_PREFIX}/`)).toBe(true);
        const [token, assetFileName] = issued.relativeUrl
          .slice(`${ASSET_ROUTE_PREFIX}/`.length)
          .split("/");
        const resolved = yield* resolveAsset(token!, assetFileName!).pipe(
          Effect.provide(assetLayer),
        );
        expect(resolved).toMatchObject({ kind: "file", path: reg.storedPath });
      }

      // F9: Soft-deleting a thread prevents executing/recovering Base writebacks (even with project_file_id persisted),
      // cancels scheduled retries, and ProjectionMaintenance purges pending rows while keeping committed .bottega/files/.
      const delThread = ThreadId.make("thread-to-delete");
      const delRun = RunId.make("run-to-delete");
      const rev1 = (yield* h.readShot(1)).revision!;
      const delArm = yield* restartedMedia.armPendingWriteback({
        projectId: h.projectId,
        threadId: delThread,
        runId: delRun,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-del-thread-exec",
        onGeneratedImage: { name: "should-not-write.png" },
      });
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${delThread}, ${h.projectId}, 'Deleting Thread', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, ${nowIso}, ${JSON.stringify({ id: delThread, projectId: h.projectId, title: "Deleting Thread", deletedAt: nowIso })})
      `;
      yield* h.sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'executing',
            source_item_id = 'item-del-exec',
            thread_attachment_id = ${reg.threadAttachmentId},
            project_file_id = ${okAttach.id},
            project_file_type = ${okAttach.type},
            project_file_size = ${okAttach.size}
        WHERE id = ${delArm.jobId}
      `;

      // Recovery must refuse to write Base for a deleted thread and cancel the row instead.
      yield* restartedMedia.recoverPendingBaseWritebacks();
      expect((yield* restartedMedia.getPendingWriteback("op-del-thread-exec"))?.state).toBe(
        "cancelled",
      );
      expect((yield* h.readShot(1)).frames).toEqual([]);

      // ProjectionMaintenance purge removes host pending-writeback rows without touching committed .bottega/files/.
      const maintenance = yield* ProjectionMaintenance.ProjectionMaintenanceV2.pipe(
        Effect.provide(ProjectionMaintenance.layer),
      );
      yield* maintenance.purgeDeletedThread(delThread);
      expect(yield* restartedMedia.getPendingWriteback("op-del-thread-exec")).toBeUndefined();
      expect(yield* Effect.promise(() => listProjectFiles(h.projectRoot))).toContain(okAttach.id);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "preserves committed writebacks across sustained EventSink outages beyond maxRetries and recovers unreconciled settled chat items after restart",
  () =>
    Effect.gen(function* () {
      let sinkDown = true;
      let failNextReplayDb = false;
      const recordedEvents: OrchestrationV2DomainEvent[] = [];
      const outageSink = EventSinkV2.of({
        write: ({ events }: { readonly events: ReadonlyArray<OrchestrationV2DomainEvent> }) => {
          if (sinkDown) {
            return Effect.fail(
              new ProjectDbError({
                code: "db_error",
                message: "sustained EventSink outage",
              }),
            );
          }
          recordedEvents.push(...events);
          return Effect.succeed({ acceptedEventIds: events.map((event) => event.id) });
        },
        readThreadEvents: () => Effect.succeed([]),
        readEventsAfter: () => Effect.succeed([]),
      } as never);

      const h = yield* makeHarness({
        eventSink: outageSink,
        mediaOptions: { maxRetries: 2, autoScheduleRetries: false },
        overrideProjectDb: (real) => ({
          ...real,
          updateAttachments: (input) => {
            if (failNextReplayDb) {
              failNextReplayDb = false;
              return Effect.fail(
                new ProjectDbError({
                  code: "db_error",
                  message: "simulated transient DB lock on post-commit replay",
                }),
              );
            }
            return real.updateAttachments(input);
          },
        }),
      });
      const threadId = ThreadId.make("thread-f13-outage");
      const runId = RunId.make("run-f13-outage");
      const runExpired = RunId.make("run-f5-expired");
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      // F5: operationId with embedded quote verifies JSON-escaping-safe reconciliation by UUID jobId.
      const quotedOpId = 'shot"1';

      const armCommitted = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-f13-commit",
        onGeneratedImage: { name: "f13-commit.png" },
      });
      const armExpired = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId: runExpired,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: quotedOpId,
        onGeneratedImage: { name: "f5-expired.png", requestId: "req-f5-never" },
      });

      // Seed both original armed tool items AND rejected conflict retries with identical operationIds (F19).
      const makeArmedItem = (
        id: string,
        itemRunId: RunId,
        operationId: string,
        jobId: string,
        wrapped: boolean,
      ) =>
        JSON.stringify({
          type: "dynamic_tool",
          id: TurnItemId.make(id),
          threadId,
          runId: itemRunId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "completed",
          toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
          title: "Update Base",
          input: { table: "shots", operationId, onGeneratedImage: {} },
          output: wrapped
            ? {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({ status: "armed", jobId, operationId }),
                  },
                ],
              }
            : { status: "armed", jobId, operationId },
          startedAt: nowIso,
          completedAt: nowIso,
          updatedAt: nowIso,
        });
      const makeConflictRetryItem = (id: string, itemRunId: RunId, operationId: string) =>
        JSON.stringify({
          type: "dynamic_tool",
          id: TurnItemId.make(id),
          threadId,
          runId: itemRunId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 2,
          status: "completed",
          toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
          title: "Update Base",
          input: { table: "shots", operationId, onGeneratedImage: { name: "different.png" } },
          output: {
            isError: true,
            content: [{ type: "text", text: "operationId conflict" }],
          },
          startedAt: nowIso,
          completedAt: nowIso,
          updatedAt: nowIso,
        });

      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('mcp-f13-orig', ${threadId}, ${runId}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${makeArmedItem("mcp-f13-orig", runId, "op-f13-commit", armCommitted.jobId, true)}),
          ('mcp-f13-conflict', ${threadId}, ${runId}, NULL, 2, 'dynamic_tool', 'completed', ${nowIso}, ${makeConflictRetryItem("mcp-f13-conflict", runId, "op-f13-commit")}),
          ('mcp-f5-orig', ${threadId}, ${runExpired}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${makeArmedItem("mcp-f5-orig", runExpired, quotedOpId, armExpired.jobId, false)}),
          ('mcp-f5-conflict', ${threadId}, ${runExpired}, NULL, 2, 'dynamic_tool', 'completed', ${nowIso}, ${makeConflictRetryItem("mcp-f5-conflict", runExpired, quotedOpId)})
      `;

      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "item-f13",
        attribution: "exclusive_serial",
      });
      const f13 = yield* Effect.promise(() => writeTempPng(h.tempDir, "f13.png", "F13-COMMIT"));
      const r13 = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "item-f13",
        sourcePath: f13,
      });

      // Attempt 1 (commits Base attachment and persists committed_at; EventSink fails).
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "item-f13",
        threadAttachmentId: r13.threadAttachmentId,
      });
      expect((yield* h.readShot(1)).frames.map((item) => item.name)).toEqual(["f13-commit.png"]);

      // Exhaust well past maxRetries (2) while EventSink stays down: must NEVER flip to 'failed'
      // and must NOT consume persisted pre-commit retry_count!
      for (let attempt = 0; attempt < 4; attempt += 1) {
        yield* h.media.executePendingWriteback(armCommitted.jobId);
      }
      const afterOutage = yield* h.media.getPendingWriteback("op-f13-commit");
      expect(afterOutage?.state).toBe("executing");
      expect(afterOutage?.committedAt).not.toBeNull();
      expect(afterOutage?.retryCount).toBe(0);
      expect(
        recordedEvents.some(
          (event) => event.type === "turn-item.updated" && event.payload.type === "system_notice",
        ),
      ).toBe(false);

      // Also expire quoted operationId while EventSink is down: job becomes 'expired', original item waits.
      yield* h.media.expireResidualArmed({ threadId, runId: runExpired });
      expect((yield* h.media.getPendingWriteback(quotedOpId))?.state).toBe("expired");
      expect(recordedEvents).toHaveLength(0);

      // Simulate server restart where the FIRST replay attempt hits a transient DB lock error (F13):
      // because committed_at is persisted, even a replay db_error must keep state = 'executing' (never 'failed').
      sinkDown = false;
      failNextReplayDb = true;
      const restarted = yield* h.rebuildMedia({ maxRetries: 2, autoScheduleRetries: false });
      yield* restarted.recoverPendingBaseWritebacks();
      expect((yield* restarted.getPendingWriteback("op-f13-commit"))?.state).toBe("executing");

      // Next recovery completes chat event delivery, reconciles both original armed items (including shot"1),
      // and leaves both rejected conflict calls untouched (F19).
      yield* restarted.recoverPendingBaseWritebacks();

      expect((yield* restarted.getPendingWriteback("op-f13-commit"))?.state).toBe("completed");
      expect(
        recordedEvents.some(
          (event) =>
            event.type === "turn-item.updated" &&
            event.payload.id === TurnItemId.make("base-writeback:op-f13-commit"),
        ),
      ).toBe(true);
      const reconciledCommit = recordedEvents.find(
        (event) =>
          event.type === "turn-item.updated" &&
          event.payload.id === TurnItemId.make("mcp-f13-orig"),
      );
      expect(
        reconciledCommit?.type === "turn-item.updated" &&
          reconciledCommit.payload.type === "dynamic_tool"
          ? reconciledCommit.payload.output
          : undefined,
      ).toMatchObject({ status: "completed", operationId: "op-f13-commit" });

      const reconciledExpired = recordedEvents.find(
        (event) =>
          event.type === "turn-item.updated" && event.payload.id === TurnItemId.make("mcp-f5-orig"),
      );
      expect(
        reconciledExpired?.type === "turn-item.updated" &&
          reconciledExpired.payload.type === "dynamic_tool"
          ? reconciledExpired.payload.output
          : undefined,
      ).toMatchObject({ status: "expired", operationId: quotedOpId });

      // F19: Rejected conflict retry calls with the same operationId must NEVER be overwritten.
      expect(
        recordedEvents.some(
          (event) =>
            event.type === "turn-item.updated" &&
            (event.payload.id === TurnItemId.make("mcp-f13-conflict") ||
              event.payload.id === TurnItemId.make("mcp-f5-conflict")),
        ),
      ).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.effect(
  "blocks mid-flight commit during thread cancellation, recovers bound/abandoned jobs on startup, enforces fork run boundaries, and isolates subagent images",
  () =>
    Effect.gen(function* () {
      // F9: Concurrent cancelPendingForThread while executePendingWriteback is paused after Window 1 copy
      // must stop the job before ProjectDb.updateAttachments is called.
      const enteredHook = yield* Deferred.make<void>();
      const releaseHook = yield* Deferred.make<void>();
      let updateCalls = 0;
      const hCancel = yield* makeHarness({
        mediaOptions: {
          onAfterProjectFilePersisted: () =>
            Effect.gen(function* () {
              yield* Deferred.succeed(enteredHook, undefined);
              yield* Deferred.await(releaseHook);
            }),
          onAfterCancelMarked: () => Deferred.succeed(releaseHook, undefined).pipe(Effect.asVoid),
        },
        overrideProjectDb: (real) => ({
          ...real,
          updateAttachments: (input) => {
            updateCalls += 1;
            return real.updateAttachments(input);
          },
        }),
      });
      const cancelThread = ThreadId.make("thread-f9-race");
      const cancelRun = RunId.make("run-f9-race");
      const revCancel = (yield* hCancel.readShot(1)).revision!;
      yield* hCancel.media.armPendingWriteback({
        projectId: hCancel.projectId,
        threadId: cancelThread,
        runId: cancelRun,
        table: "shots",
        tableId: hCancel.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: revCancel,
        column: "frames",
        operationId: "op-f9-race",
        onGeneratedImage: { name: "raced.png" },
      });
      yield* hCancel.media.onImageGenerationStarted({
        threadId: cancelThread,
        runId: cancelRun,
        sourceItemId: "item-f9",
        attribution: "exclusive_serial",
      });
      const f9Path = yield* Effect.promise(() =>
        writeTempPng(hCancel.tempDir, "f9.png", "F9-RACE"),
      );
      const r9 = yield* hCancel.media.registerGeneratedImage({
        threadId: cancelThread,
        sourceItemId: "item-f9",
        sourcePath: f9Path,
      });

      const execFiber = yield* Effect.forkChild(
        hCancel.media.onImageGenerationCompleted({
          threadId: cancelThread,
          runId: cancelRun,
          sourceItemId: "item-f9",
          threadAttachmentId: r9.threadAttachmentId,
        }),
      );
      yield* Deferred.await(enteredHook);

      // Start thread cancellation while execution is paused inside jobLock right before Base commit.
      // onAfterCancelMarked releases the paused execution once SQL records state = 'cancelled',
      // and cancelPendingForThread waits for the in-flight execution fiber to exit jobLock.
      yield* hCancel.media.cancelPendingForThread(cancelThread);
      yield* Fiber.join(execFiber);

      expect(updateCalls).toBe(0);
      expect((yield* hCancel.media.getPendingWriteback("op-f9-race"))?.state).toBe("cancelled");
      expect((yield* hCancel.readShot(1)).frames).toEqual([]);

      // F9b: Cancellation arriving while ProjectDb.updateAttachments is ALREADY in flight must
      // serialize on commitLock — never recording 'cancelled' before an in-flight Base commit lands.
      const enteredCommit = yield* Deferred.make<void>();
      const releaseCommit = yield* Deferred.make<void>();
      const hInFlight = yield* makeHarness({
        overrideProjectDb: (real) => ({
          ...real,
          updateAttachments: (input) =>
            Effect.gen(function* () {
              yield* Deferred.succeed(enteredCommit, undefined);
              yield* Deferred.await(releaseCommit);
              return yield* real.updateAttachments(input);
            }),
        }),
      });
      const inFlightThread = ThreadId.make("thread-f9-inflight");
      const inFlightRun = RunId.make("run-f9-inflight");
      const revInFlight = (yield* hInFlight.readShot(1)).revision!;
      yield* hInFlight.media.armPendingWriteback({
        projectId: hInFlight.projectId,
        threadId: inFlightThread,
        runId: inFlightRun,
        table: "shots",
        tableId: hInFlight.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: revInFlight,
        column: "frames",
        operationId: "op-f9-inflight",
        onGeneratedImage: { name: "inflight.png" },
      });
      yield* hInFlight.media.onImageGenerationStarted({
        threadId: inFlightThread,
        runId: inFlightRun,
        sourceItemId: "item-f9-inflight",
        attribution: "exclusive_serial",
      });
      const f9InFlightPath = yield* Effect.promise(() =>
        writeTempPng(hInFlight.tempDir, "f9-in.png", "F9-INFLIGHT"),
      );
      const r9InFlight = yield* hInFlight.media.registerGeneratedImage({
        threadId: inFlightThread,
        sourceItemId: "item-f9-inflight",
        sourcePath: f9InFlightPath,
      });
      const inFlightExecFiber = yield* Effect.forkChild(
        hInFlight.media.onImageGenerationCompleted({
          threadId: inFlightThread,
          runId: inFlightRun,
          sourceItemId: "item-f9-inflight",
          threadAttachmentId: r9InFlight.threadAttachmentId,
        }),
      );
      yield* Deferred.await(enteredCommit);

      const inFlightCancelFiber = yield* Effect.forkChild(
        hInFlight.media.cancelPendingForThread(inFlightThread),
      );
      yield* Effect.yieldNow;
      // Cancellation must wait for commitLock instead of recording 'cancelled' mid-commit.
      expect((yield* hInFlight.media.getPendingWriteback("op-f9-inflight"))?.state).toBe(
        "executing",
      );
      yield* Deferred.succeed(releaseCommit, undefined);
      yield* Fiber.join(inFlightExecFiber);
      yield* Fiber.join(inFlightCancelFiber);

      const settledInFlight = yield* hInFlight.media.getPendingWriteback("op-f9-inflight");
      expect(settledInFlight?.state).toBe("completed");
      expect(settledInFlight?.committedAt).not.toBeNull();
      expect((yield* hInFlight.readShot(1)).frames.map((item) => item.name)).toEqual([
        "inflight.png",
      ]);

      // F14 + F15 + F1 subagent guard in a fresh harness.
      const h = yield* makeHarness();
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const rev1 = (yield* h.readShot(1)).revision!;
      const rev2 = (yield* h.readShot(2)).revision!;
      const rev3 = (yield* h.readShot(3)).revision!;

      // F1 subagent guard: provider-native subagent start must NOT steal a main-turn armed job.
      const subThread = ThreadId.make("thread-subagent-guard");
      const subRun = RunId.make("run-subagent-guard");
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId: subThread,
        runId: subRun,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-subagent-guard",
        onGeneratedImage: { name: "main-only.png" },
      });
      yield* onCodexImageGenerationStarted(h.media, {
        threadId: subThread,
        runId: subRun,
        sourceItemId: "item-from-subagent",
        isSubagent: true,
      });
      expect((yield* h.media.getPendingWriteback("op-subagent-guard"))?.state).toBe("failed");

      // F14a: bound job whose persisted image_gen.imagegen item already completed before crash.
      const recThread = ThreadId.make("thread-f14-recover");
      const recRun = RunId.make("run-f14-completed");
      const f14Path = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "f14-bound.png", "F14-BOUND"),
      );
      const r14 = yield* h.media.registerGeneratedImage({
        threadId: recThread,
        sourceItemId: "native-img-14",
        sourcePath: f14Path,
      });
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId: recThread,
        runId: recRun,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-f14-bound-done",
        onGeneratedImage: { name: "f14-bound.png", requestId: "req-f14-done" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId: recThread,
        runId: recRun,
        sourceItemId: "native-img-14",
        requestId: "req-f14-done",
      });
      // F14b: abandoned bound job on a completed run with no persisted completed image item.
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId: recThread,
        runId: recRun,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 2 }],
        recordRevision: rev2,
        column: "frames",
        operationId: "op-f14-bound-abandoned",
        onGeneratedImage: { name: "f14-abandoned.png", requestId: "req-f14-abandoned" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId: recThread,
        runId: recRun,
        sourceItemId: "native-img-missing",
        requestId: "req-f14-abandoned",
      });
      // F14c: residual armed job on a completed run.
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId: recThread,
        runId: recRun,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 3 }],
        recordRevision: rev3,
        column: "frames",
        operationId: "op-f14-armed-orphaned",
        onGeneratedImage: { name: "f14-orphan.png", requestId: "req-f14-orphan" },
      });

      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${recRun}, ${recThread}, 0, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}')
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('turn-item-f14', ${recThread}, ${recRun}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${JSON.stringify(
            {
              type: "dynamic_tool",
              id: TurnItemId.make("turn-item-f14"),
              threadId: recThread,
              runId: recRun,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: { driver: "codex", nativeId: "native-img-14", strength: "strong" },
              parentItemId: null,
              ordinal: 1,
              status: "completed",
              toolName: "image_gen.imagegen",
              title: "Image generated",
              input: {},
              output: {
                status: "completed",
                savedPath: f14Path,
                threadAttachmentId: r14.threadAttachmentId,
              },
              startedAt: nowIso,
              completedAt: nowIso,
              updatedAt: nowIso,
            },
          )})
      `;

      const restarted = yield* h.rebuildMedia();
      yield* restarted.recoverPendingBaseWritebacks();

      expect((yield* restarted.getPendingWriteback("op-f14-bound-done"))?.state).toBe("completed");
      expect((yield* h.readShot(1)).frames.map((item) => item.name)).toEqual(["f14-bound.png"]);
      expect((yield* restarted.getPendingWriteback("op-f14-bound-abandoned"))?.state).toBe(
        "failed",
      );
      expect((yield* restarted.getPendingWriteback("op-f14-armed-orphaned"))?.state).toBe(
        "expired",
      );

      // F15: Missing fork run boundary must block ancestor traversal, and valid forks must stop at their fork run ordinal.
      const parentThread = ThreadId.make("thread-f15-parent");
      const validFork = ThreadId.make("thread-f15-valid-fork");
      const brokenFork = ThreadId.make("thread-f15-broken-fork");
      const parentRun0 = RunId.make("run-f15-0");
      const parentRun1 = RunId.make("run-f15-1");
      const missingRun = RunId.make("run-f15-missing");

      const preForkPath = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "f15-pre.png", "F15-PRE"),
      );
      const postForkPath = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "f15-post.png", "F15-POST"),
      );
      const regPre = yield* restarted.registerGeneratedImage({
        threadId: parentThread,
        sourceItemId: "item-f15-pre",
        sourcePath: preForkPath,
      });
      const regPost = yield* restarted.registerGeneratedImage({
        threadId: parentThread,
        sourceItemId: "item-f15-post",
        sourcePath: postForkPath,
      });

      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${parentThread}, ${h.projectId}, 'Parent', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: parentThread, projectId: h.projectId, title: "Parent", deletedAt: null })}),
          (${validFork}, ${h.projectId}, 'Valid Fork', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: validFork, projectId: h.projectId, title: "Valid Fork", deletedAt: null, forkedFrom: { type: "run", threadId: parentThread, runId: parentRun0 }, lineage: { sideChat: false } })}),
          (${brokenFork}, ${h.projectId}, 'Broken Fork', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: brokenFork, projectId: h.projectId, title: "Broken Fork", deletedAt: null, forkedFrom: { type: "run", threadId: parentThread, runId: missingRun }, lineage: { sideChat: false } })})
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${parentRun0}, ${parentThread}, 0, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}'),
          (${parentRun1}, ${parentThread}, 1, 'codex', 'completed', ${nowIso}, ${nowIso}, '{}')
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('f15-item-pre', ${parentThread}, ${parentRun0}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${JSON.stringify({ type: "dynamic_tool", id: TurnItemId.make("f15-item-pre"), threadId: parentThread, runId: parentRun0, nodeId: null, providerThreadId: null, providerTurnId: null, nativeItemRef: null, parentItemId: null, ordinal: 1, status: "completed", toolName: "image_gen.imagegen", title: "Image generated", input: {}, output: { status: "completed", savedPath: preForkPath, threadAttachmentId: regPre.threadAttachmentId }, startedAt: nowIso, completedAt: nowIso, updatedAt: nowIso })}),
          ('f15-item-post', ${parentThread}, ${parentRun1}, NULL, 1, 'dynamic_tool', 'completed', ${nowIso}, ${JSON.stringify({ type: "dynamic_tool", id: TurnItemId.make("f15-item-post"), threadId: parentThread, runId: parentRun1, nodeId: null, providerThreadId: null, providerTurnId: null, nativeItemRef: null, parentItemId: null, ordinal: 1, status: "completed", toolName: "image_gen.imagegen", title: "Image generated", input: {}, output: { status: "completed", savedPath: postForkPath, threadAttachmentId: regPost.threadAttachmentId }, startedAt: nowIso, completedAt: nowIso, updatedAt: nowIso })})
      `;

      const postRestartF15 = yield* h.rebuildMedia();
      // Valid fork sees pre-fork image (run ordinal 0 <= 0), NOT post-fork image (run ordinal 1 > 0).
      expect(
        yield* postRestartF15.resolveMediaPathAttachmentId({
          threadId: validFork,
          path: preForkPath,
        }),
      ).toBe(regPre.threadAttachmentId);
      expect(
        yield* postRestartF15.resolveMediaPathAttachmentId({
          threadId: validFork,
          path: postForkPath,
        }),
      ).toBeUndefined();
      // Broken fork (missing forkedFrom.runId) must NOT traverse into parent at all.
      expect(
        yield* postRestartF15.resolveMediaPathAttachmentId({
          threadId: brokenFork,
          path: preForkPath,
        }),
      ).toBeUndefined();
      expect(
        yield* postRestartF15.resolveMediaPathAttachmentId({
          threadId: brokenFork,
          path: postForkPath,
        }),
      ).toBeUndefined();
    }).pipe(Effect.scoped, Effect.provide(baseTestLayer)),
);

it.live(
  "orders startup recovery after ServerRuntimeStartup command readiness so provider reconciliation settles crashed runs first",
  () =>
    Effect.gen(function* () {
      const realEventSink = yield* EventSinkV2;
      const h = yield* makeHarness({ eventSink: realEventSink });
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const threadId = ThreadId.make("thread-startup-order");
      const runId = RunId.make("run-startup-order");
      const rev1 = (yield* h.readShot(1)).revision!;

      // Simulate a crash mid-generation: bound writeback whose run and image item are still 'running'.
      yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-startup-order",
        onGeneratedImage: { name: "crashed.png" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "img-startup-running",
        attribution: "exclusive_serial",
      });
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${runId}, ${threadId}, 0, 'codex', 'running', ${nowIso}, NULL, '{}')
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_turn_items
          (turn_item_id, thread_id, run_id, node_id, ordinal, type, status, updated_at, payload_json)
        VALUES
          ('img-item-running', ${threadId}, ${runId}, NULL, 1, 'dynamic_tool', 'running', ${nowIso}, ${JSON.stringify(
            {
              type: "dynamic_tool",
              id: TurnItemId.make("img-item-running"),
              threadId,
              runId,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: {
                driver: "codex",
                nativeId: "img-startup-running",
                strength: "strong",
              },
              parentItemId: null,
              ordinal: 1,
              status: "running",
              toolName: "image_gen.imagegen",
              title: "Generating image",
              input: {},
              output: {},
              startedAt: nowIso,
              completedAt: null,
              updatedAt: nowIso,
            },
          )})
      `;

      const providerReconciled = yield* Deferred.make<void>();
      const recoveryCompleted = yield* Deferred.make<void>();
      let recoveredBeforeProviderReady = false;

      const freshMedia = yield* h.rebuildMedia();
      const observedMedia = ThreadGeneratedMedia.of({
        ...freshMedia,
        recoverPendingBaseWritebacks: () =>
          Effect.gen(function* () {
            if (!(yield* Deferred.isDone(providerReconciled))) {
              recoveredBeforeProviderReady = true;
            }
            yield* freshMedia.recoverPendingBaseWritebacks();
            yield* Deferred.succeed(recoveryCompleted, undefined);
          }),
      });

      const startupLayer = threadGeneratedMediaLayerStartup.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(ThreadGeneratedMedia, observedMedia),
            Layer.succeed(ProjectDbModule.ProjectDb, h.projectDb),
            Layer.succeed(EventSinkV2, realEventSink),
            Layer.succeed(
              IdAllocatorV2,
              IdAllocatorV2.of({
                allocate: {
                  event: () =>
                    Effect.sync(() => EventId.make(`evt-order-${NodeCrypto.randomUUID()}`)),
                },
              } as never),
            ),
            Layer.succeed(
              ServerRuntimeStartup,
              ServerRuntimeStartup.of({
                awaitCommandReady: Deferred.await(providerReconciled),
                markHttpListening: Effect.void,
                enqueueCommand: (effect) => effect,
              }),
            ),
          ),
        ),
      );

      yield* Layer.build(startupLayer);
      yield* Effect.yieldNow;
      expect(recoveredBeforeProviderReady).toBe(false);
      expect((yield* freshMedia.getPendingWriteback("op-startup-order"))?.state).toBe("bound");

      // Simulate providerRuntimeRecovery.recover settling the crashed run & image item before command readiness.
      yield* h.sql`
        UPDATE orchestration_v2_projection_runs
        SET status = 'interrupted', completed_at = ${nowIso}
        WHERE thread_id = ${threadId} AND run_id = ${runId}
      `;
      yield* h.sql`
        UPDATE orchestration_v2_projection_turn_items
        SET status = 'cancelled', updated_at = ${nowIso}
        WHERE turn_item_id = 'img-item-running'
      `;
      yield* Deferred.succeed(providerReconciled, undefined);
      const completedInTime = yield* Deferred.await(recoveryCompleted).pipe(
        Effect.as(true),
        Effect.timeoutOrElse({
          duration: Duration.seconds(5),
          orElse: () => Effect.succeed(false),
        }),
      );
      expect(completedInTime).toBe(true);

      expect(recoveredBeforeProviderReady).toBe(false);
      expect((yield* freshMedia.getPendingWriteback("op-startup-order"))?.state).toBe("cancelled");
    }).pipe(Effect.scoped, Effect.provide(makeEventSinkTestLayer())),
);

it.live(
  "reconciles a backlogged armed MCP tool item as soon as it is projected after writeback completion",
  () =>
    Effect.gen(function* () {
      const realEventSink = yield* EventSinkV2;
      const h = yield* makeHarness({ eventSink: realEventSink });
      const now = yield* DateTime.now;
      const nowIso = DateTime.formatIso(now);
      const threadId = ThreadId.make("thread-delayed-armed-item");
      const runId = RunId.make("run-delayed-armed-item");
      const rev1 = (yield* h.readShot(1)).revision!;

      yield* h.sql`
        INSERT INTO orchestration_v2_projection_threads
          (thread_id, project_id, title, default_provider, runtime_mode, interaction_mode, created_at, updated_at, deleted_at, payload_json)
        VALUES
          (${threadId}, ${h.projectId}, 'Delayed Projection', 'codex', 'full-access', 'default', ${nowIso}, ${nowIso}, NULL, ${JSON.stringify({ id: threadId, projectId: h.projectId, title: "Delayed Projection", deletedAt: null })})
      `;
      yield* h.sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json)
        VALUES
          (${runId}, ${threadId}, 0, 'codex', 'running', ${nowIso}, NULL, '{}')
      `;

      const arm = yield* h.media.armPendingWriteback({
        projectId: h.projectId,
        threadId,
        runId,
        table: "shots",
        tableId: h.tableId,
        key: [{ column: "id", storage: "integer", value: 1 }],
        recordRevision: rev1,
        column: "frames",
        operationId: "op-delayed-proj",
        onGeneratedImage: { name: "delayed.png" },
      });
      yield* h.media.onImageGenerationStarted({
        threadId,
        runId,
        sourceItemId: "img-delayed-proj",
        attribution: "exclusive_serial",
      });
      const pngPath = yield* Effect.promise(() =>
        writeTempPng(h.tempDir, "delayed-proj.png", "DELAYED-PROJ"),
      );
      const reg = yield* h.media.registerGeneratedImage({
        threadId,
        sourceItemId: "img-delayed-proj",
        sourcePath: pngPath,
      });

      // Writeback completes BEFORE the original armed MCP tool item reaches projection.
      yield* h.media.onImageGenerationCompleted({
        threadId,
        runId,
        sourceItemId: "img-delayed-proj",
        threadAttachmentId: reg.threadAttachmentId,
      });
      expect((yield* h.media.getPendingWriteback("op-delayed-proj"))?.state).toBe("completed");
      expect((yield* h.readShot(1)).frames.map((item) => item.name)).toEqual(["delayed.png"]);

      // Start listening for the reconciled update on the real EventSink stream, then project the
      // backlogged original MCP tool result that still carries status: "armed".
      const seqBeforeDelayed = yield* realEventSink.latestSequence({ threadId });
      const armedItemId = TurnItemId.make("mcp-delayed-orig");
      const waitReconciled = yield* Effect.forkChild(
        realEventSink
          .stream({
            threadId,
            afterSequence: seqBeforeDelayed,
            eventType: "turn-item.updated",
          })
          .pipe(
            Stream.filter(
              (stored) =>
                stored.event.type === "turn-item.updated" &&
                stored.event.payload.id === armedItemId &&
                stored.event.payload.type === "dynamic_tool" &&
                typeof stored.event.payload.output === "object" &&
                stored.event.payload.output !== null &&
                (stored.event.payload.output as { readonly status?: unknown }).status ===
                  "completed",
            ),
            Stream.runHead,
            Effect.timeoutOrElse({
              duration: Duration.seconds(2),
              orElse: () => Effect.succeedNone,
            }),
          ),
      );

      yield* realEventSink.write({
        events: [
          {
            id: EventId.make("evt-delayed-armed-item"),
            type: "turn-item.updated",
            threadId,
            runId,
            occurredAt: now,
            payload: {
              type: "dynamic_tool",
              id: armedItemId,
              threadId,
              runId,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: "completed",
              toolName: BOTTEGA_BASE_TOOLS.updateAttachments,
              title: "Update Base",
              input: { table: "shots", operationId: "op-delayed-proj", onGeneratedImage: {} },
              output: {
                status: "armed",
                jobId: arm.jobId,
                operationId: "op-delayed-proj",
              },
              startedAt: now,
              completedAt: now,
              updatedAt: now,
            },
          },
        ],
      });

      const reconciled = yield* Fiber.join(waitReconciled);
      expect(Option.isSome(reconciled)).toBe(true);

      const projectedRows = yield* h.sql<{ readonly status: string | null }>`
        SELECT json_extract(payload_json, '$.output.status') AS status
        FROM orchestration_v2_projection_turn_items
        WHERE turn_item_id = ${armedItemId}
        LIMIT 1
      `;
      expect(projectedRows[0]?.status).toBe("completed");
    }).pipe(Effect.scoped, Effect.provide(makeEventSinkTestLayer())),
);
