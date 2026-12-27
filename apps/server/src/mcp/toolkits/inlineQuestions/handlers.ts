/**
 * [INPUT]: `InlineQuestionsToolkit`, `InlineQuestionSnapshot`, `McpToolAccess`, and `McpInvocationContext`.
 * [OUTPUT]: Handler layer for `bottega_inline_question_history` enforcing inline-question credential allowlisting and delegating to `InlineQuestionSnapshot.queryFrozenHistory`.
 * [POS]: Bridges the built-in MCP server to the read-only frozen snapshot engine for inline questions.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import { InlineQuestionSnapshot } from "../../../bottega/inlineQuestions/InlineQuestionSnapshot.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { InlineQuestionsToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(InlineQuestionsToolkit, {
  [BOTTEGA_INLINE_QUESTION_TOOLS.history]: McpToolAccess.readsInlineQuestionHistory(
    BOTTEGA_INLINE_QUESTION_TOOLS.history,
    (query, inlineQuestion) =>
      Effect.gen(function* () {
        const snapshot = yield* InlineQuestionSnapshot;
        return yield* snapshot
          .queryFrozenHistory({
            mainThreadId: inlineQuestion.mainThreadId,
            entryId: inlineQuestion.entryId,
            query,
          })
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({
                  code: "orchestration_error",
                  message: error.message,
                }),
            ),
          );
      }),
  ),
});
