/**
 * [INPUT]: Project move contract schemas, ProjectMoveCoordinator, ThreadManagementService, and McpInvocationContext.
 * [OUTPUT]: Deferred `ProjectMoveToolkit` exposing solely `bottega_project_move_propose`.
 * [POS]: Lets an in-thread agent suggest moving the current project to another linked computer via a confirmation card; never exposes start or import operations.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_PROJECT_MOVE_TOOLS, ProjectMoveBlocker } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Schema from "effect/Schema";
import { ProjectMoveCoordinator } from "../../../bottega/projectMove/ProjectMoveCoordinator.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

const ProjectMoveProposeParameters = Schema.Struct({
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  reason: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
});

const ProjectMoveProposeResult = Schema.Struct({
  turnItemId: TurnItemId,
  projectId: ProjectId,
  projectTitle: Schema.String,
  targetEnvironmentId: Schema.optionalKey(EnvironmentId),
  targetLabel: Schema.optionalKey(Schema.String),
  canProceed: Schema.Boolean,
  blockers: Schema.Array(ProjectMoveBlocker),
});

export const ProjectMoveToolkit = Toolkit.make(
  Tool.make(BOTTEGA_PROJECT_MOVE_TOOLS.propose, {
    description:
      "Propose moving the current project to another linked computer with a user confirmation card; never starts the move itself.",
    parameters: ProjectMoveProposeParameters,
    success: ProjectMoveProposeResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, ProjectMoveCoordinator],
  })
    .annotate(Tool.Title, "Propose moving this project to another computer")
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
