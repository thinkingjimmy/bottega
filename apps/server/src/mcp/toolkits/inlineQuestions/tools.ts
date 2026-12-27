/**
 * [INPUT]: Bottega inline question contracts, `InlineQuestionSnapshot`, and `McpInvocationContext`.
 * [OUTPUT]: `InlineQuestionsToolkit` declaring the read-only `bottega_inline_question_history` tool exposed exclusively to inline question sessions.
 * [POS]: Read-only MCP tool contract allowing an inline question run to search or page through its frozen main-thread history snapshot on demand.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_INLINE_QUESTION_TOOLS,
  InlineQuestionHistoryInput,
  InlineQuestionHistoryResult,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import { InlineQuestionSnapshot } from "../../../bottega/inlineQuestions/InlineQuestionSnapshot.ts";
import { McpInvocationContext, onlyForInlineQuestions } from "../../McpInvocationContext.ts";

export const InlineQuestionsToolkit = Toolkit.make(
  Tool.make(BOTTEGA_INLINE_QUESTION_TOOLS.history, {
    description:
      "Read earlier turns from the frozen main-thread snapshot captured when this inline question was sent. Use mode='search' to find relevant passages, mode='turns' to browse a turn range, or mode='item' to page through one item by itemId.",
    parameters: InlineQuestionHistoryInput,
    success: InlineQuestionHistoryResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, InlineQuestionSnapshot],
  })
    .annotate(Tool.Title, "Read frozen inline question history")
    .annotate(Tool.Readonly, true)
    .annotate(Tool.Destructive, false)
    .annotate(Tool.Idempotent, true)
    .annotate(Tool.OpenWorld, false)
    .annotate(McpSchema.EnabledWhen, onlyForInlineQuestions),
);
