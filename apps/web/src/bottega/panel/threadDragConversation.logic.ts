/**
 * [INPUT]: Visible turn items for the conversation under the pointer.
 * [OUTPUT]: The most recent question and reply in the timeline's preview format.
 * [POS]: Selects card content without building a second chat timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isCompactionCommandMessage,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { isAttachmentOnlyBootstrapPrompt } from "@t3tools/shared/composerContextReferences";

import { resolveTimelineMinimapPreview } from "~/components/chat/timelineMinimapItems";

export function threadDragConversation(rows: readonly OrchestrationV2ProjectedTurnItem[]) {
  let reply: Extract<OrchestrationV2TurnItem, { type: "assistant_message" }> | undefined;
  let userText: string | null = null;
  for (let index = rows.length - 1; index >= 0; index--) {
    const { item } = rows[index]!;
    if (
      item.type === "assistant_message" &&
      !reply &&
      item.phase !== "commentary" &&
      item.text.trim()
    ) {
      reply = item;
    }
    if (item.type !== "user_message") continue;
    if (item.inputIntent === "queued_turn" && item.status === "pending") continue;
    if (
      item.idleCompaction ||
      isCompactionCommandMessage({ role: "user", text: item.text, attachments: item.attachments })
    )
      continue;
    // The tail can begin mid-turn. Never pair a reply with an earlier question.
    if (item.workflowScript || (reply && reply.runId !== item.runId)) break;
    userText =
      !item.text.trim() || isAttachmentOnlyBootstrapPrompt(item.text)
        ? (item.attachments[0]?.name ?? null)
        : item.text;
    break;
  }
  return resolveTimelineMinimapPreview({ userText, assistantText: reply?.text ?? null })!;
}
