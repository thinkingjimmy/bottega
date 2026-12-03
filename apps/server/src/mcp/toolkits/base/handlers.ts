/**
 * [INPUT]: BaseToolkit, the calling thread, and ProjectDb.
 * [OUTPUT]: Authorized effects for listing, querying, writing, creating tables, and migrating.
 * [POS]: Scopes Base operations to the thread's project and attributes schema writes to its turn.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_TOOLS, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { ProjectDb } from "../../../projectDb/ProjectDb.ts";
import { AppRegistry } from "../../../apps/AppRegistry.ts";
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
  };
});

export const layer = McpToolAccess.toLayer(BaseToolkit, {
  [BOTTEGA_BASE_TOOLS.listTables]: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(false);
      const db = yield* ProjectDb;
      return { tables: yield* db.tables({ projectId }) };
    }),
  ),
  [BOTTEGA_BASE_TOOLS.query]: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(false);
      const db = yield* ProjectDb;
      return yield* db.query({ ...input, projectId, withRecord: true });
    }),
  ),
  [BOTTEGA_BASE_TOOLS.exec]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { projectId } = yield* targetProject(true);
      const db = yield* ProjectDb;
      return yield* db.exec({ ...input, projectId, source: "agent", withRecord: true });
    }),
  ),
  [BOTTEGA_BASE_TOOLS.createTable]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const target = yield* targetProject(true);
      const db = yield* ProjectDb;
      const { id } = yield* db.createTable({ ...input, ...target });
      return { migrationId: id };
    }),
  ),
  [BOTTEGA_BASE_TOOLS.migrate]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const target = yield* targetProject(true);
      const db = yield* ProjectDb;
      const { id, destructive } = yield* db.migrate({ ...input, ...target, source: "agent" });
      const apps = yield* AppRegistry;
      const warnings = yield* apps.migrationWarnings(target.projectId, destructive ?? []);
      return { migrationId: id, warnings };
    }),
  ),
});
