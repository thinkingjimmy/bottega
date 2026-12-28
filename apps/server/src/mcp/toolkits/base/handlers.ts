/**
 * [INPUT]: BaseToolkit, the calling thread, and ProjectDb.
 * [OUTPUT]: Authorized effects for listing, querying, writing, creating tables, and migrating.
 * [POS]: Scopes Base operations to the thread's project and attributes schema writes to its turn.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { ProjectDb, ProjectDbCaller } from "../../../projectDb/ProjectDb.ts";
import { AppRegistry } from "../../../apps/AppRegistry.ts";
import { ThreadGeneratedMedia } from "../../../bottega/threadGeneratedMedia.ts";
import { ProviderInstanceRegistry } from "../../../provider/ProviderInstanceRegistry.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { BaseToolkit } from "./tools.ts";

const targetProject = Effect.fn("BaseToolkit.targetProject")(function* (write: boolean) {
  const { caller } = yield* loadCaller();
  if (caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "thread_not_found",
      message: "Open a Bottega thread to use its database.",
    });
  }
  if (write && caller.interactionMode === "plan") {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "The database is read-only while the thread is in plan mode.",
    });
  }
  return {
    projectId: caller.projectId,
    threadId: caller.id,
    runId: caller.activeRunId ?? caller.latestRunId,
    providerInstanceId: caller.providerInstanceId,
    worktreePath: caller.worktreePath ?? undefined,
  };
});

// Attribute foreground and deferred operations independently of page-controlled change metadata.
const asAgent = Effect.provideService(ProjectDbCaller, "agent");
export const layer = McpToolAccess.toLayer(BaseToolkit, {
  [BOTTEGA_BASE_TOOLS.listTables]: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(false);
      const db = yield* ProjectDb;
      return { tables: yield* db.tables({ projectId }) };
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.query]: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(false);
      const db = yield* ProjectDb;
      return yield* db.query({ ...input, projectId, withRecord: true });
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.exec]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(true);
      const db = yield* ProjectDb;
      const hasSql = input.sql !== undefined;
      const hasRowUpdate = input.rowUpdate !== undefined;
      if (hasSql === hasRowUpdate) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass either sql or rowUpdate, not both.",
        });
      }
      if (hasRowUpdate) {
        if (input.params !== undefined) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Do not pass params with rowUpdate.",
          });
        }
        return yield* db.updateRow({ ...input.rowUpdate, projectId, source: "agent" });
      }
      return yield* db.exec({
        sql: input.sql!,
        ...(input.params === undefined ? {} : { params: input.params }),
        projectId,
        source: "agent",
        withRecord: true,
      });
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.attachFile]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { projectId, threadId, worktreePath } = yield* targetProject(true);
      const hasPath = input.path !== undefined;
      const hasThreadAttachmentId = input.threadAttachmentId !== undefined;
      if (hasPath === hasThreadAttachmentId) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass either path or threadAttachmentId, not both.",
        });
      }
      const generatedMedia = yield* ThreadGeneratedMedia;
      if (hasThreadAttachmentId) {
        return yield* generatedMedia.attachThreadAttachmentToProject({
          projectId,
          threadId,
          threadAttachmentId: input.threadAttachmentId!,
          ...(input.name === undefined ? {} : { name: input.name }),
        });
      }
      const registeredId = yield* generatedMedia.resolveRegisteredGeneratedImageId(
        threadId,
        input.path!,
      );
      if (registeredId !== undefined) {
        return yield* generatedMedia.attachThreadAttachmentToProject({
          projectId,
          threadId,
          threadAttachmentId: registeredId,
          ...(input.name === undefined ? {} : { name: input.name }),
        });
      }
      const apps = yield* AppRegistry;
      return yield* apps.attachProjectFile({
        projectId,
        path: input.path!,
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(worktreePath === undefined ? {} : { worktreePath }),
      });
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.updateAttachments]: McpToolAccess.actsAsCaller((input, activeRunId) =>
    Effect.gen(function* () {
      const { projectId, threadId, providerInstanceId } = yield* targetProject(true);
      const hasOnGeneratedImage = input.onGeneratedImage !== undefined;
      const hasImmediateDelta = input.add !== undefined || input.remove !== undefined;
      if (hasOnGeneratedImage && hasImmediateDelta) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass either onGeneratedImage or add/remove, not both.",
        });
      }
      if (hasOnGeneratedImage) {
        if (activeRunId === null) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "An active run is required to arm a generated-image attachment writeback.",
          });
        }
        const providers = yield* ProviderInstanceRegistry;
        const provider = yield* providers.getInstance(providerInstanceId);
        if (provider?.driverKind !== "codex") {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message:
              "Automatic generated-image writebacks are not supported for this provider. Generate the image first, then attach it explicitly with bottega_base_attach_file and bottega_base_update_attachments.",
          });
        }
        if (input.onGeneratedImage!.requestId !== undefined) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message:
              "Codex built-in image generation does not supply a requestId. Arm one generated image at a time without requestId, or attach by threadAttachmentId after generation.",
          });
        }
        const generatedMedia = yield* ThreadGeneratedMedia;
        return yield* generatedMedia.armPendingWriteback({
          projectId,
          threadId,
          runId: activeRunId,
          table: input.table,
          tableId: input.tableId,
          key: input.key,
          recordRevision: input.recordRevision,
          column: input.column,
          ...(input.position === undefined ? {} : { position: input.position }),
          operationId: input.operationId,
          onGeneratedImage: input.onGeneratedImage!,
        });
      }
      const db = yield* ProjectDb;
      return yield* db.updateAttachments({ ...input, projectId, source: "agent" });
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.createTable]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const target = yield* targetProject(true);
      const db = yield* ProjectDb;
      const { id } = yield* db.createTable({ ...input, ...target });
      return { migrationId: id };
    }).pipe(asAgent),
  ),
  [BOTTEGA_BASE_TOOLS.migrate]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const target = yield* targetProject(true);
      const db = yield* ProjectDb;
      const { id, destructive } = yield* db.migrate({ ...input, ...target, source: "agent" });
      const apps = yield* AppRegistry;
      const warnings = yield* apps.migrationWarnings(target.projectId, destructive ?? []);
      return { migrationId: id, warnings };
    }).pipe(asAgent),
  ),
});
