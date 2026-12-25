/**
 * [INPUT]: Bottega Action Cards contracts, ActionService, McpInvocationContext, and ThreadManagementService.
 * [OUTPUT]: Deferred `ActionsToolkit` exposing `bottega_register_actions` to top-level in-thread agents only.
 * [POS]: Lets agents register verified in-place action anchors (`open_target`, `followup_prompt`, `send_to_thread`, `launch_thread`) to embed beneath reply sections without blocking the turn.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_ACTION_TOOLS,
  RegisterActionsInput,
  RegisterActionsResult,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import { ActionService } from "../../../bottega/actions/ActionService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import {
  hiddenFromOutsideClientsAndSubagents,
  McpInvocationContext,
} from "../../McpInvocationContext.ts";

export const ActionsToolkit = Toolkit.make(
  Tool.make(BOTTEGA_ACTION_TOOLS.register, {
    description:
      "Register non-blocking in-place action cards (open_target, followup_prompt, send_to_thread, launch_thread) and return verified markdown anchor links to place directly beneath each relevant section.",
    parameters: RegisterActionsInput,
    success: RegisterActionsResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, ActionService],
  })
    .annotate(Tool.Title, "Register in-place action cards")
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClientsAndSubagents),
);
