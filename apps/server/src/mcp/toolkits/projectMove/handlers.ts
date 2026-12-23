/**
 * [INPUT]: ProjectMoveToolkit, ProjectMoveCoordinator, McpToolAccess, and McpInvocationContext.
 * [OUTPUT]: Handler layer for `bottega_project_move_propose` enforcing in-thread non-plan write callers and delegating to `ProjectMoveCoordinator.propose`.
 * [POS]: Bridges the agent proposal MCP tool to the project move state machine without ever allowing agents to execute a move directly.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_PROJECT_MOVE_TOOLS, type ProjectMoveError } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { ProjectMoveCoordinator } from "../../../bottega/projectMove/ProjectMoveCoordinator.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { ProjectMoveToolkit } from "./tools.ts";

function mapMoveError(error: ProjectMoveError): OrchestratorMcpFailure {
  switch (error.code) {
    case "invalid_request":
    case "invalid_manifest":
      return new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });
    case "read_only_link":
    case "mcp_forbidden":
      return new OrchestratorMcpFailure({ code: "capability_denied", message: error.message });
    case "not_found":
    case "project_not_found":
      return new OrchestratorMcpFailure({ code: "thread_not_found", message: error.message });
    default:
      return new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });
  }
}

export const layer = McpToolAccess.toLayer(ProjectMoveToolkit, {
  [BOTTEGA_PROJECT_MOVE_TOOLS.propose]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* loadCaller();
      if (caller === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "thread_not_found",
          message: "Open a Bottega conversation to propose moving a project.",
        });
      }
      if (caller.interactionMode === "plan") {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Project move proposals are unavailable while the thread is in plan mode.",
        });
      }
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const coordinator = yield* ProjectMoveCoordinator;
      return yield* coordinator
        .propose(scope, {
          ...(input.targetEnvironmentId === undefined
            ? {}
            : { targetEnvironmentId: input.targetEnvironmentId }),
          ...(input.reason === undefined ? {} : { reason: input.reason }),
        })
        .pipe(Effect.mapError(mapMoveError));
    }),
  ),
});
