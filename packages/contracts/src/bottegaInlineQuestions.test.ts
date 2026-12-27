/**
 * [INPUT]: Shared inline question Effect schemas and thread lineage helpers in `@t3tools/contracts`.
 * [OUTPUT]: Contract unit tests covering whitespace-preserving anchors, mandatory follow-up visibility boundaries, and hidden-branch listing exclusion.
 * [POS]: Contract boundary tests for Bottega Inline Questions (PR 1).
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import { MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_INLINE_QUESTION_TOOLS,
  InlineQuestionAnchorInput,
  InlineQuestionAskInput,
  InlineQuestionEntryId,
  InlineQuestionId,
} from "@t3tools/contracts/bottega";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";

const decodeAnchor = Schema.decodeUnknownSync(InlineQuestionAnchorInput);
const decodeAsk = Schema.decodeUnknownSync(InlineQuestionAskInput);

describe("bottegaInlineQuestions contracts", () => {
  it("preserves leading and trailing whitespace on anchor text while rejecting blank selections", () => {
    const parsed = decodeAnchor({
      messageId: MessageId.make("msg-1"),
      turnOrdinal: 1,
      text: " export ",
      start: 5,
      end: 13,
      prefix: "const",
      suffix: "default",
    });

    expect(parsed.text).toBe(" export ");
    expect(parsed.start).toBe(5);
    expect(parsed.end).toBe(13);

    expect(() =>
      decodeAnchor({
        messageId: MessageId.make("msg-1"),
        turnOrdinal: 1,
        text: "   \t\n ",
        start: 0,
        end: 6,
        prefix: "",
        suffix: "",
      }),
    ).toThrow();
  });

  it("requires visiblePriorEntryIds on follow_up asks and accepts both empty and populated lists", () => {
    const baseSnapshot = {
      appliedSequence: 42,
      sourceMessageId: MessageId.make("msg-1"),
      sourceRawTextEndOffset: 128,
    };

    expect(() =>
      decodeAsk({
        kind: "follow_up",
        threadId: ThreadId.make("thread-main"),
        questionId: InlineQuestionId.make("iq_1"),
        clientRequestId: "req-missing-visible",
        text: "What about retries?",
        clientSnapshot: baseSnapshot,
      }),
    ).toThrow();

    const emptyVisible = decodeAsk({
      kind: "follow_up",
      threadId: ThreadId.make("thread-main"),
      questionId: InlineQuestionId.make("iq_1"),
      clientRequestId: "req-empty-visible",
      text: "What about retries?",
      visiblePriorEntryIds: [],
      clientSnapshot: baseSnapshot,
    });
    expect(emptyVisible.kind).toBe("follow_up");
    if (emptyVisible.kind === "follow_up") {
      expect(emptyVisible.visiblePriorEntryIds).toEqual([]);
    }

    const withPrior = decodeAsk({
      kind: "follow_up",
      threadId: ThreadId.make("thread-main"),
      questionId: InlineQuestionId.make("iq_1"),
      clientRequestId: "req-with-prior",
      text: "And timeout?",
      visiblePriorEntryIds: [InlineQuestionEntryId.make("iqe_1")],
      clientSnapshot: baseSnapshot,
    });
    expect(withPrior.kind).toBe("follow_up");
    if (withPrior.kind === "follow_up") {
      expect(withPrior.visiblePriorEntryIds).toEqual(["iqe_1"]);
    }
  });

  it("excludes inlineQuestion hidden-branch threads from listed thread lineages", () => {
    const rootId = ThreadId.make("thread-main");
    expect(
      isListedThreadLineage({
        rootThreadId: rootId,
        parentThreadId: null,
        relationshipToParent: null,
      }),
    ).toBe(true);
    expect(
      isListedThreadLineage({
        rootThreadId: rootId,
        parentThreadId: rootId,
        relationshipToParent: "fork",
        inlineQuestion: true,
      }),
    ).toBe(false);
    expect(BOTTEGA_INLINE_QUESTION_TOOLS.history).toBe("bottega_inline_question_history");
  });
});
