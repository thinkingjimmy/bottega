/**
 * [INPUT]: Derived web timeline rows in display order.
 * [OUTPUT]: Rows with deduplicated per-turn PR mentions attached to each turn's last visible settled reply row.
 * [POS]: Pure Bottega post-pass called by MessagesTimeline.logic to keep inline PR cards consolidated per turn.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  collectTurnPullRequestMentions,
  type TurnPullRequestRowInput,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

export function attachWebTurnPullRequestMentions(
  rows: MessagesTimelineRow[],
): MessagesTimelineRow[] {
  const inputs: TurnPullRequestRowInput[] = rows.map((row): TurnPullRequestRowInput => {
    if (row.kind === "turn-fold" || row.kind === "working") {
      return { kind: "boundary" };
    }
    if (row.kind === "message") {
      if (row.message.role === "user") return { kind: "boundary" };
      if (row.message.role === "assistant") {
        return {
          kind: "reply",
          id: row.id,
          text: row.message.text,
          streaming: Boolean(row.message.streaming),
          canAnchor:
            row.message.text.trim().length > 0 || (row.message.attachments?.length ?? 0) > 0,
        };
      }
      return { kind: "other" };
    }
    if (row.kind === "sent-message") {
      return {
        kind: "reply",
        id: row.id,
        text: row.text,
        streaming: false,
        canAnchor: row.text.trim().length > 0,
      };
    }
    return { kind: "other" };
  });

  const byRowId = collectTurnPullRequestMentions(inputs);
  if (byRowId.size === 0) return rows;

  return rows.map((row) => {
    if (row.kind !== "message" && row.kind !== "sent-message") return row;
    const pullRequestMentions = byRowId.get(row.id);
    return pullRequestMentions === undefined ? row : { ...row, pullRequestMentions };
  });
}
