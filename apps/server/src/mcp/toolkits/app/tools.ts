/**
 * [INPUT]: App authoring schemas and the authenticated thread context.
 * [OUTPUT]: AppToolkit for create, check, publish, and errors.
 * [POS]: Registers the product's App authoring operations for agents.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AppCheckResult,
  AppCheckStep,
  AppCreate,
  AppErrorsResult,
  AppId,
  AppRuntimeError,
  AppToolPublished,
  BOTTEGA_APP_TOOLS,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Schema from "effect/Schema";
import { AppCheck } from "../../../apps/check/AppCheck.ts";
import { AppRegistry } from "../../../apps/AppRegistry.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

const shared = {
  failure: Schema.Union([OrchestratorMcpFailure, AppRuntimeError]),
  failureMode: "return" as const,
  dependencies: [McpInvocationContext, ThreadManagementService, AppRegistry, AppCheck],
};

const id = Schema.Struct({ id: AppId });
const toolMeta = { "anthropic/alwaysLoad": true };

export const AppToolkit = Toolkit.make(
  Tool.make(BOTTEGA_APP_TOOLS.create, {
    ...shared,
    description: "Create an App skeleton in this project and return its working folder.",
    parameters: AppCreate,
    success: Schema.Struct({ path: Schema.String }),
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_APP_TOOLS.check, {
    ...shared,
    description:
      "Check the App with empty and populated database copies, run its main steps, and capture screenshots. Project files are synthetic and read-only in the first pass. Steps can change disposable copies in the second pass.",
    parameters: Schema.Struct({
      ...id.fields,
      steps: Schema.optionalKey(Schema.Array(AppCheckStep).check(Schema.isMaxLength(10))),
    }),
    success: AppCheckResult,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_APP_TOOLS.publish, {
    ...shared,
    description: "Publish a checked App as a new version and pin it to the sidebar.",
    parameters: id,
    success: AppToolPublished,
  })
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_APP_TOOLS.errors, {
    ...shared,
    description: "Read an App's runtime errors and recent SDK calls before repairing it.",
    parameters: id,
    success: AppErrorsResult,
  })
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Meta, toolMeta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
