/**
 * [INPUT]: The live Claude SDK query's local context summary.
 * [OUTPUT]: Validated category counts, capacity, threshold and inventory sizes.
 * [POS]: Adapts Claude's context report for the thread details card.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { ContextBreakdown } from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const decode = Schema.decodeUnknownOption(ContextBreakdown);

export const readClaudeContextBreakdown = Effect.fn("ClaudeAdapterV2.readContextBreakdown")(
  function* (query: Pick<Query, "getContextUsage">) {
    const measuredAt = DateTime.formatIso(yield* DateTime.now);
    // Full detail makes a token-count API request per category. Summary uses local estimates.
    const report = yield* Effect.tryPromise({
      try: () => query.getContextUsage({ detail: "summary" }),
      catch: () => "ClaudeContextUnavailable" as const,
    });
    if (
      !Array.isArray(report?.categories) ||
      !report.categories.some((row) => row?.kind === "used")
    )
      return null;
    return Option.getOrNull(
      decode({
        usedTokens: report.totalTokens,
        maxTokens: report.rawMaxTokens,
        measuredAt,
        categories: report.categories.map((row) => ({
          ...(row?.id ? { id: row.id } : {}),
          label: row?.name,
          tokens: row?.tokens,
          kind: row?.kind,
        })),
        ...(report.isAutoCompactEnabled &&
          report.autoCompactThreshold && {
            autoCompactThreshold: report.autoCompactThreshold,
          }),
        ...(Array.isArray(report.mcpTools) && { mcpToolCount: report.mcpTools.length }),
        ...(Array.isArray(report.memoryFiles) && { memoryFileCount: report.memoryFiles.length }),
      }),
    );
  },
  Effect.orElseSucceed(() => null),
);
