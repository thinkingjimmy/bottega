/**
 * [INPUT]: Project database schemas and the authenticated MCP invocation.
 * [OUTPUT]: BaseToolkit and legacy and modern MCP adapters that send Base instructions to thread callers.
 * [POS]: The public MCP interface to a thread's project database.
 * [PROTOCOL]: Update this header when making changes.
 */

import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import {
  AppRuntimeError,
  BaseAttachmentItem,
  BasePendingWritebackResult,
  BaseUpdateAttachmentsToolOptions,
  BOTTEGA_BASE_TOOLS,
  ProjectDbError,
  ProjectDbExecInput,
  ProjectDbExecResult,
  ProjectDbMigrateOptions,
  ProjectDbQueryOptions,
  ProjectDbQueryResult,
  ProjectDbTableInfo,
  ProjectDbTablesResult,
  ProjectDbMigrateResult,
  ProjectDbUpdateAttachmentsResult,
  ProjectDbUpdateRowOptions,
  ProjectDbUpdateRowResult,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpProtocol from "effect/ai/McpProtocol";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { AppRegistry } from "../../../apps/AppRegistry.ts";
import { ThreadGeneratedMedia } from "../../../bottega/threadGeneratedMedia.ts";
import { ProjectDb } from "../../../projectDb/ProjectDb.ts";
import { ProviderInstanceRegistry } from "../../../provider/ProviderInstanceRegistry.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

export const baseInstructions =
  "For Base selections, X history, other Apps or other projects use bottega_base_request with the current taskRef. Never search the project database or system tables for them. " +
  "This project has a built-in SQLite database. When the user asks to record, track, or look up " +
  "structured data (expenses, tasks, logs, contacts), use the bottega_base_* tools. Do not write the " +
  "data to files. Call bottega_base_list_tables first and reuse a table when its description fits.";

function instructionsForRequest(): string | undefined {
  const fiber = Fiber.getCurrent();
  const scope = fiber && Context.getOrUndefined(fiber.context, McpInvocationContext);
  // bottega: Inline question sessions cannot access Base tools, so omit Base MCP instructions.
  return scope?.thread !== undefined && scope.inlineQuestion === undefined
    ? baseInstructions
    : undefined;
}

interface InitializeLifecycle {
  readonly initialize: (...args: ReadonlyArray<unknown>) => Effect.Effect<object>;
}

export const protocolWithBaseInstructions: typeof McpProtocol.v2025_06_18 = {
  ...McpProtocol.v2025_06_18,
  // Effect configures instructions globally and skips RPC middleware for initialize.
  installHandlers: (core, lifecycle: InitializeLifecycle, target) =>
    // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- The public protocol erases handler requirements.
    McpProtocol.v2025_06_18.installHandlers(
      core,
      {
        ...lifecycle,
        initialize: Effect.fn("Base.initialize")(function* (...args: ReadonlyArray<unknown>) {
          const result = yield* lifecycle.initialize(...args);
          const instructions = instructionsForRequest();
          return instructions === undefined ? result : { ...result, instructions };
        }),
      },
      target,
    ),
};

interface DiscoveryTarget {
  readonly context: { readonly serverInfo: object };
}

export const discoveryWithBaseInstructions: typeof McpProtocol.v2026_07_28 = {
  ...McpProtocol.v2026_07_28,
  installHandlers: (core, lifecycle: undefined, target: DiscoveryTarget) =>
    // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- The public protocol erases handler requirements.
    McpProtocol.v2026_07_28.installHandlers(core, lifecycle, {
      ...target,
      context: {
        ...target.context,
        serverInfo: {
          ...target.context.serverInfo,
          // Discovery reads instructions inside the authenticated request.
          get instructions() {
            return instructionsForRequest();
          },
        },
      },
    }),
};

const shared = {
  failure: Schema.Union([OrchestratorMcpFailure, ProjectDbError]),
  failureMode: "return" as const,
  dependencies: [McpInvocationContext, ThreadManagementService, ProjectDb],
};

const tableMigration = Schema.Struct({ migrationId: ProjectDbMigrateResult.fields.id });
const toolMeta = { "anthropic/alwaysLoad": true };

export const BaseToolkit = Toolkit.make(
  Tool.make(BOTTEGA_BASE_TOOLS.listTables, {
    ...shared,
    description: "List the project database tables and their purposes before creating a table.",
    success: Schema.Struct({ tables: ProjectDbTablesResult }),
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.query, {
    ...shared,
    description: "Run one read-only SQL statement on the project database.",
    parameters: Schema.Struct({
      sql: ProjectDbQueryOptions.fields.sql,
      params: ProjectDbQueryOptions.fields.params,
      limit: ProjectDbQueryOptions.fields.limit,
      withRecordIdentity: ProjectDbQueryOptions.fields.withRecordIdentity,
    }),
    success: ProjectDbQueryResult,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.exec, {
    ...shared,
    description:
      "Run one INSERT, UPDATE or DELETE, or pass rowUpdate for guarded single-row edits.",
    parameters: Schema.Struct({
      sql: Schema.optionalKey(ProjectDbExecInput.fields.sql),
      params: ProjectDbExecInput.fields.params,
      rowUpdate: Schema.optionalKey(ProjectDbUpdateRowOptions),
    }),
    success: Schema.Union([ProjectDbExecResult, ProjectDbUpdateRowResult]),
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.attachFile, {
    ...shared,
    failure: Schema.Union([OrchestratorMcpFailure, ProjectDbError, AppRuntimeError]),
    dependencies: [...shared.dependencies, AppRegistry, ThreadGeneratedMedia],
    description:
      "Store a project file or generated threadAttachmentId (up to 50 MB) as a Base attachment.",
    parameters: Schema.Struct({
      path: Schema.optionalKey(TrimmedNonEmptyString),
      threadAttachmentId: Schema.optionalKey(TrimmedNonEmptyString),
      name: Schema.optionalKey(TrimmedNonEmptyString),
    }),
    success: BaseAttachmentItem,
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.updateAttachments, {
    ...shared,
    dependencies: [...shared.dependencies, ThreadGeneratedMedia, ProviderInstanceRegistry],
    description:
      "Update a Base record's attachments immediately or arm onGeneratedImage for the next generated image.",
    parameters: BaseUpdateAttachmentsToolOptions,
    success: Schema.Union([ProjectDbUpdateAttachmentsResult, BasePendingWritebackResult]),
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.createTable, {
    ...shared,
    description:
      "Create a table with one CREATE TABLE statement, a purpose, and optional fields (display label, kind, options, hidden).",
    parameters: Schema.Struct({ ...ProjectDbTableInfo.fields, sql: Schema.String }),
    success: tableMigration,
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_BASE_TOOLS.migrate, {
    ...shared,
    dependencies: [...shared.dependencies, AppRegistry],
    description: "Change the project database schema with an automatic backup.",
    parameters: ProjectDbMigrateOptions,
    success: Schema.Struct({ ...tableMigration.fields, warnings: Schema.Array(Schema.String) }),
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
