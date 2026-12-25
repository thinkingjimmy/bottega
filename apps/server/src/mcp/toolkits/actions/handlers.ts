/**
 * [INPUT]: ActionsToolkit, ActionService, McpToolAccess, and McpInvocationContext.
 * [OUTPUT]: Handler layer for `bottega_register_actions` enforcing top-level in-thread callers (allowed in plan mode and scheduled runs) and delegating to `ActionService.registerActions`.
 * [POS]: Bridges the built-in MCP server to the unified Bottega Action Registry.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_ACTION_TOOLS, type BottegaActionError } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { ActionService } from "../../../bottega/actions/ActionService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ActionsToolkit } from "./tools.ts";

function mapActionError(error: BottegaActionError): OrchestratorMcpFailure {
  switch (error.code) {
    case "INVALID_REQUEST":
      return new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });
    case "FORBIDDEN":
      return new OrchestratorMcpFailure({ code: "capability_denied", message: error.message });
    case "NOT_FOUND":
      return new OrchestratorMcpFailure({ code: "thread_not_found", message: error.message });
    default:
      return new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });
  }
}

export const layer = McpToolAccess.toLayer(ActionsToolkit, {
  [BOTTEGA_ACTION_TOOLS.register]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.thread === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "thread_credential_required",
          message: "bottega_register_actions requires an agent running inside a Bottega thread.",
        });
      }
      if (scope.thread.subagent === true) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Subagents cannot register user-facing in-place action cards.",
        });
      }
      const actionService = yield* ActionService;
      return yield* actionService
        .registerActions(scope, input)
        .pipe(Effect.mapError(mapActionError));
    }),
  ),
});
