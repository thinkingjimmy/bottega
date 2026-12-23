/**
 * [INPUT]: UI review build contracts and authenticated Bottega thread context.
 * [OUTPUT]: Deferred UiReviewToolkit exposing bottega_ui_review_build to agents.
 * [POS]: Registers Bottega's offline UI Journey layout/build/preview tool for agents.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_UI_REVIEW_TOOLS,
  UiReviewBuildInput,
  UiReviewBuildResult,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import { UiReviewService } from "../../../bottega/uiReview/UiReviewService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { ProjectService } from "../../../project/ProjectService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

export const UiReviewToolkit = Toolkit.make(
  Tool.make(BOTTEGA_UI_REVIEW_TOOLS.build, {
    description:
      "Validate, auto-layout, and build an offline UI Journey review site from a spec.json or journey.json inside this workspace, returning previewUrl for preview_open.",
    parameters: UiReviewBuildInput,
    success: UiReviewBuildResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, ProjectService, UiReviewService],
  })
    .annotate(Tool.Title, "Build UI Review")
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
