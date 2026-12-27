/**
 * [INPUT]: `InlineQuestionBudget.ts` (`buildPortableContext`, `buildFirstTurnDirectPrompt`, `buildNativeForkPrompt`, `INLINE_QUESTION_DEFAULT_BUDGET_BYTES`).
 * [OUTPUT]: Unit tests verifying two-phase budget reservation across 10/30/40-turn long conversations, oversized anchor-centered cropping, strict prior Q&A scoping, and `bottega_inline_question_history` recall prompt injection.
 * [POS]: Budget and recall-instruction test suite for Bottega Inline Questions (PR 2).
 * [PROTOCOL]: Update this header when making changes.
 */

import { IsoDateTime, MessageId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_INLINE_QUESTION_TOOLS, InlineQuestionEntryId } from "@t3tools/contracts/bottega";
import { assert, describe, it } from "@effect/vitest";

import {
  buildFirstTurnDirectPrompt,
  buildNativeForkPrompt,
  buildPortableContext,
  type FrozenPriorQaEntry,
} from "./InlineQuestionBudget.ts";
import type { FrozenHistoryMessage } from "./InlineQuestionSnapshot.ts";

const THREAD_ID = ThreadId.make("thread:iq-budget-test");
const NOW = IsoDateTime.make("2026-12-26T22:00:00.000Z");

function makeLongConversation(turnCount: number, charsPerReply: number): FrozenHistoryMessage[] {
  const messages: FrozenHistoryMessage[] = [];
  for (let turn = 1; turn <= turnCount; turn += 1) {
    const padding = ` [turn-${turn} details: ${"x".repeat(charsPerReply)}]`;
    messages.push({
      itemId: `item:u${turn}`,
      messageId: MessageId.make(`msg:u${turn}`),
      turnOrdinal: turn,
      role: "user",
      source: "main_thread",
      text:
        turn === 1
          ? "Explain the export policy for free users."
          : turn === 4
            ? "Confirmed: free users cannot export."
            : `Follow-up turn ${turn} question.${padding.slice(0, 200)}`,
    });
    messages.push({
      itemId: `item:a${turn}`,
      messageId: MessageId.make(`msg:a${turn}`),
      turnOrdinal: turn,
      role: "assistant",
      source: "main_thread",
      text:
        turn === 1
          ? `Initial policy: Free users can export CSV files.${padding}`
          : turn === 3
            ? `Updated policy: Free users CANNOT export CSV files anymore.${padding}`
            : `Detailed response for turn ${turn}.${padding}`,
    });
  }
  return messages;
}

describe("InlineQuestionBudget", () => {
  it("preserves turn 1 target reply, corresponding user prompt, and strict frozen prior Q&A across 10/30/40-turn histories while injecting history recall instructions", () => {
    for (const turns of [10, 30, 40]) {
      const frozenMessages = makeLongConversation(turns, 3_000);
      const priorEntry: FrozenPriorQaEntry = {
        id: InlineQuestionEntryId.make("iqe:prior-1"),
        userText: "Does this include PDF?",
        assistantText: "Only CSV was mentioned in turn 1.",
        createdAt: NOW,
      };

      const result = buildPortableContext({
        mainThreadId: THREAD_ID,
        frozenMessages,
        sourceMessageId: MessageId.make("msg:a1"),
        anchorText: "Free users can export CSV files.",
        anchorPrefix: "Initial policy: ",
        anchorSuffix: " [turn-1",
        frozenPriorEntries: [priorEntry],
        userText: "Can free users still export?",
      });

      const includedIds = new Set(result.historicalMessages.map((msg) => msg.itemId));
      // Phase 1 mandatory reservation: turn 1 user prompt and turn 1 target assistant reply MUST survive.
      assert.isTrue(
        includedIds.has(TurnItemId.make("item:u1")),
        `turn 1 user prompt preserved for ${turns} turns`,
      );
      assert.isTrue(
        includedIds.has(TurnItemId.make("item:a1")),
        `turn 1 anchored reply preserved for ${turns} turns`,
      );
      // Chronological ordering preserved.
      assert.equal(result.historicalMessages[0]?.itemId, "item:u1");
      assert.equal(result.historicalMessages[1]?.itemId, "item:a1");

      // Strict frozen prior Q&A is present in user prompt.
      assert.include(result.userPrompt, "Does this include PDF?");
      assert.include(result.userPrompt, "Can free users still export?");

      // Long 30/40-turn histories omit older turns and inject explicit MCP recall guidance.
      if (turns >= 30) {
        assert.isAbove(result.omittedItems, 0);
        assert.include(result.context, BOTTEGA_INLINE_QUESTION_TOOLS.history);
        assert.include(result.context, 'mode="search"');
        assert.include(result.context, 'mode="turns"');
        assert.include(result.context, 'mode="item"');
      }
      assert.isNull(result.omittedContextNotice);
    }
  });

  it("windows an oversized anchored reply around the selection and emits omittedContextNotice when Phase 1 exceeds budget", () => {
    const hugeBefore = "A".repeat(12_000);
    const anchor = "CRITICAL_ANCHOR_PHRASE_42";
    const hugeAfter = "B".repeat(12_000);
    const frozenMessages: FrozenHistoryMessage[] = [
      {
        itemId: "item:u1",
        messageId: MessageId.make("msg:u1"),
        turnOrdinal: 1,
        role: "user",
        source: "main_thread",
        text: "Give me the full spec.",
      },
      {
        itemId: "item:a1",
        messageId: MessageId.make("msg:a1"),
        turnOrdinal: 1,
        role: "assistant",
        source: "main_thread",
        text: `${hugeBefore}${anchor}${hugeAfter}`,
      },
    ];

    const result = buildPortableContext({
      mainThreadId: THREAD_ID,
      frozenMessages,
      sourceMessageId: MessageId.make("msg:a1"),
      anchorText: anchor,
      anchorPrefix: "AAAA",
      anchorSuffix: "BBBB",
      frozenPriorEntries: [],
      userText: "Explain this anchor.",
      budgetBytes: 8_000,
    });

    const target = result.historicalMessages.find((msg) => msg.itemId === "item:a1");
    assert.isDefined(target);
    assert.include(target.text, anchor);
    assert.isBelow(target.text.length, hugeBefore.length + hugeAfter.length);
    assert.isNotNull(result.omittedContextNotice);
    assert.include(result.omittedContextNotice ?? "", BOTTEGA_INLINE_QUESTION_TOOLS.history);
  });

  it("builds concise prompts for first_turn_direct and locked native_fork runs", () => {
    const direct = buildFirstTurnDirectPrompt({
      frozenMessages: [
        {
          itemId: "item:u1",
          messageId: MessageId.make("msg:u1"),
          turnOrdinal: 1,
          role: "user",
          source: "main_thread",
          text: "Draft an architecture summary.",
        },
        {
          itemId: "item:a1",
          messageId: MessageId.make("msg:a1"),
          turnOrdinal: 1,
          role: "assistant",
          source: "main_thread",
          text: "Part 1: Use SQLite WAL mode.",
        },
      ],
      sourceMessageId: MessageId.make("msg:a1"),
      anchorText: "SQLite WAL mode",
      frozenPriorEntries: [],
      userText: "Why WAL instead of rollback journal?",
    });
    assert.include(direct.context, "Draft an architecture summary.");
    assert.include(direct.context, "Part 1: Use SQLite WAL mode.");
    assert.include(direct.userPrompt, "Why WAL instead of rollback journal?");

    const forked = buildNativeForkPrompt({
      anchorText: "8 MiB chunk",
      frozenPriorEntries: [
        {
          id: InlineQuestionEntryId.make("iqe:1"),
          userText: "Why 8 MiB?",
          assistantText: "Balances throughput and retries.",
          createdAt: NOW,
        },
      ],
      userText: "Does it retry on disconnect?",
    });
    assert.include(forked, "8 MiB chunk");
    assert.include(forked, "Why 8 MiB?");
    assert.include(forked, "Balances throughput and retries.");
    assert.include(forked, "Does it retry on disconnect?");
  });

  it("enforces the 64,000-byte hard cap on 150,000-byte ASCII + Chinese prompts including notices (F12)", () => {
    const encoder = new TextEncoder();
    const hugeMixedPrompt = `${"A".repeat(45_000)}${"中文上下文内容测试".repeat(4_000)}`;
    assert.isAbove(encoder.encode(hugeMixedPrompt).byteLength, 150_000);

    const result = buildPortableContext({
      mainThreadId: THREAD_ID,
      frozenMessages: [
        {
          itemId: "item:u-huge",
          messageId: MessageId.make("msg:u-huge"),
          turnOrdinal: 1,
          role: "user",
          source: "main_thread",
          text: hugeMixedPrompt,
        },
        {
          itemId: "item:a-target",
          messageId: MessageId.make("msg:a-target"),
          turnOrdinal: 1,
          role: "assistant",
          source: "main_thread",
          text: "Chunked uploads use 8 MiB slices with SHA-256 verification.",
        },
      ],
      sourceMessageId: MessageId.make("msg:a-target"),
      anchorText: "8 MiB slices",
      anchorPrefix: "Chunked uploads use ",
      anchorSuffix: " with SHA-256 verification.",
      frozenPriorEntries: [],
      userText: "Why 8 MiB?",
      budgetBytes: 64_000,
    });

    assert.isAtMost(result.totalBytes, 64_000);
    assert.include(result.historicalMessages.map((m) => m.text).join("\n"), "8 MiB slices");

    // F12 & F25: Contract-valid 16,000-char Chinese question + 6,000-char Chinese excerpt must stay
    // strictly within 64,000 serialized UTF-8 bytes AND reserve the user question first (trimming the excerpt
    // rather than cutting the end of the user's question).
    const cjkOversized = buildPortableContext({
      mainThreadId: THREAD_ID,
      frozenMessages: [
        {
          itemId: "u1",
          messageId: MessageId.make("msg:u1"),
          turnOrdinal: 1,
          role: "user",
          source: "main_thread",
          text: "原始需求说明",
        },
        {
          itemId: "a1",
          messageId: MessageId.make("msg:a1"),
          turnOrdinal: 1,
          role: "assistant",
          source: "main_thread",
          text: "目标回复内容",
        },
      ],
      sourceMessageId: MessageId.make("msg:a1"),
      anchorText: "中".repeat(6_000),
      anchorPrefix: "",
      anchorSuffix: "",
      userText: `${"问".repeat(15_990)}UNIQUE_QUESTION_END`,
      frozenPriorEntries: [],
      budgetBytes: 64_000,
    });
    assert.isAtMost(cjkOversized.totalBytes, 64_000);
    assert.include(cjkOversized.userPrompt, "UNIQUE_QUESTION_END");

    // When `userText` alone exceeds the entire budget, disclose question truncation explicitly.
    const unavoidableQuestionTrim = buildPortableContext({
      mainThreadId: THREAD_ID,
      frozenMessages: [
        {
          itemId: "u1",
          messageId: MessageId.make("msg:u1"),
          turnOrdinal: 1,
          role: "user",
          source: "main_thread",
          text: "原始需求说明",
        },
        {
          itemId: "a1",
          messageId: MessageId.make("msg:a1"),
          turnOrdinal: 1,
          role: "assistant",
          source: "main_thread",
          text: "目标回复内容",
        },
      ],
      sourceMessageId: MessageId.make("msg:a1"),
      anchorText: "目标回复内容",
      anchorPrefix: "",
      anchorSuffix: "",
      userText: "问".repeat(25_000),
      frozenPriorEntries: [],
      budgetBytes: 64_000,
    });
    assert.isAtMost(unavoidableQuestionTrim.totalBytes, 64_000);
    assert.include(
      unavoidableQuestionTrim.omittedContextNotice ?? "",
      "question exceeded the context budget",
    );
  });
});
