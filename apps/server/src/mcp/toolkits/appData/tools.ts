/**
 * [INPUT]: AppData contract schemas, AppDataService, and calling thread context.
 * [OUTPUT]: Deferred AppDataToolkit exposing the read-only bottega_app_data tool (list granted datasets or run read-only SQL over authorized tables).
 * [POS]: Enables project agents (e.g., a Second Brain project) to query Space App datasets explicitly granted to that project while blocking ungranted/hidden tables and revoked access.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AppDataId,
  AppDataSqlValue,
  BOTTEGA_APP_DATA_TOOLS,
  ProjectDbError,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Schema from "effect/Schema";
import { AppDataService } from "../../../bottega/appData/AppDataService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

export const AppDataToolkit = Toolkit.make(
  Tool.make(BOTTEGA_APP_DATA_TOOLS.appData, {
    description:
      "List Space App datasets explicitly granted to this project (action='list') or run one read-only SQL query over granted tables (action='query').",
    parameters: Schema.Struct({
      action: Schema.Literals(["list", "query"]),
      data_id: Schema.optionalKey(AppDataId),
      sql: Schema.optionalKey(Schema.String),
      params: Schema.optionalKey(Schema.Array(AppDataSqlValue)),
      limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 }))),
    }),
    success: Schema.Record(Schema.String, Schema.Unknown),
    failure: Schema.Union([OrchestratorMcpFailure, ProjectDbError]),
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, AppDataService],
  })
    .annotate(Tool.Title, "Space App Data")
    .annotate(Tool.Readonly, true)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
