/**
 * [INPUT]: UiReviewToolkit, UiReviewService, ProjectService, and the calling thread context.
 * [OUTPUT]: Authorized bottega_ui_review_build handler scoped to the caller's workspace.
 * [POS]: Connects agent UI review builds to Bottega's local workspace containment and signed preview route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_UI_REVIEW_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { UiReviewService } from "../../../bottega/uiReview/UiReviewService.ts";
import { ProjectService } from "../../../project/ProjectService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller, unavailable } from "../../threadAccess.ts";
import { UiReviewToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(UiReviewToolkit, {
  [BOTTEGA_UI_REVIEW_TOOLS.build]: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, scope } = yield* loadCaller();
      if (caller === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "thread_not_found",
          message: "Open a Bottega conversation to build a UI review.",
        });
      }
      if (caller.interactionMode === "plan") {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Switch to an editing mode before building a UI review.",
        });
      }
      const projects = yield* ProjectService;
      const project = yield* projects.getById(caller.projectId).pipe(Effect.mapError(unavailable));
      if (Option.isNone(project)) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "The calling thread's project was not found.",
        });
      }
      const workspaceRoot = caller.worktreePath ?? project.value.workspaceRoot;
      const service = yield* UiReviewService;
      return yield* service
        .buildForWorkspace({
          ...input,
          workspaceRoot,
          origin: scope.origin,
        })
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({
                code: error.code === "invalid_request" ? "invalid_request" : "orchestration_error",
                message: error.message,
              }),
          ),
        );
    }),
  ),
});
