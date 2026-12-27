/**
 * [INPUT]: AppDataToolkit, AppDataService, and the calling thread's projectId.
 * [OUTPUT]: Server-enforced read-only MCP tool handlers for listing granted Space App datasets and executing SQL restricted to active project grants.
 * [POS]: Resolves bottega_app_data_grants strictly server-side from the calling thread's projectId; never trusts caller-supplied table lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_APP_DATA_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { AppDataService } from "../../../bottega/appData/AppDataService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { AppDataToolkit } from "./tools.ts";

const requireCallerProject = Effect.fn("AppDataToolkit.requireCallerProject")(function* () {
  const { caller } = yield* loadCaller();
  if (caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "thread_not_found",
      message: "Open a Bottega thread to query granted Space App datasets.",
    });
  }
  return caller.projectId;
});

export const layer = McpToolAccess.toLayer(AppDataToolkit, {
  [BOTTEGA_APP_DATA_TOOLS.appData]: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* requireCallerProject();
      const appData = yield* AppDataService;
      if (input.action === "list") {
        const datasets = yield* appData.listGrantedForProject(projectId);
        return { datasets };
      }
      if (!input.data_id || !input.sql?.trim()) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Pass both data_id and sql when action is 'query'.",
        });
      }
      const result = yield* appData.queryForProject({
        dataId: input.data_id,
        projectId,
        sql: input.sql,
        ...(input.params === undefined ? {} : { params: input.params }),
        ...(input.limit === undefined ? {} : { limit: input.limit }),
      });
      return {
        rows: result.rows,
        hasMore: result.hasMore,
      };
    }),
  ),
});
