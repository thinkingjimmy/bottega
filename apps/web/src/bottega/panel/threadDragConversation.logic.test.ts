/**
 * [INPUT]: Visible conversation rows with messages, tool output and work in progress.
 * [OUTPUT]: Checks which parts of a conversation appear on a lifted thread.
 * [POS]: Unit coverage for the sidebar and column drag preview.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ChatAttachmentId } from "@t3tools/contracts/chatAttachment";
import { ATTACHMENT_ONLY_BOOTSTRAP_PROMPT } from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";

import { makeStreamingTimelineFixture, makeStreamingWorkTimelineFixture } from "~/test-fixtures";
import { threadDragConversation } from "./threadDragConversation.logic";

describe("thread drag conversation", () => {
  it("shows the latest exchange as rendered text and ignores queued prompts", () => {
    const { visibleTurnItems } = makeStreamingTimelineFixture(
      "Check **both** [files](src/code.ts).",
    );
    const prompt = visibleTurnItems[3]!;
    if (prompt.item.type !== "user_message") throw new Error("Expected a prompt");
    expect(
      threadDragConversation([
        ...visibleTurnItems,
        {
          ...prompt,
          item: { ...prompt.item, inputIntent: "queued_turn", status: "pending", text: "Later" },
        },
      ]),
    ).toEqual({ userText: "Continue", assistantText: "Check both files." });
  });

  it("keeps a new question separate from the previous answer, tool output and reasoning", () => {
    const { visibleTurnItems } = makeStreamingWorkTimelineFixture("reasoning");
    expect(threadDragConversation(visibleTurnItems)).toEqual({
      userText: "Continue",
      assistantText: null,
    });
  });

  it("shows the attachment name instead of the provider's synthetic instruction", () => {
    const { visibleTurnItems } = makeStreamingTimelineFixture();
    const prompt = visibleTurnItems[0]!;
    if (prompt.item.type !== "user_message") throw new Error("Expected a prompt");
    expect(
      threadDragConversation([
        {
          ...prompt,
          item: {
            ...prompt.item,
            text: ATTACHMENT_ONLY_BOOTSTRAP_PROMPT,
            attachments: [
              {
                id: ChatAttachmentId.make("image"),
                type: "image",
                name: "Design.png",
                mimeType: "image/png",
                sizeBytes: 100,
              },
            ],
          },
        },
      ]),
    ).toEqual({ userText: "Design.png", assistantText: null });
  });
});
