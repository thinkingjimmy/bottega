/**
 * [INPUT]: Mobile thread feed rows in display order.
 * [OUTPUT]: Map from anchor row id to deduplicated per-turn PR mentions.
 * [POS]: Pure Bottega helper called by createThreadFeedGrouping to consolidate inline PR cards per turn.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  collectTurnPullRequestMentions,
  type MessagePullRequestMention,
  type TurnPullRequestRowInput,
} from "@t3tools/client-runtime/bottega/message-pr-card";

import type { ThreadFeedRow } from "../../threads/pending-thread-feed";

export function collectMobileTurnPullRequestMentions(
  feed: ReadonlyArray<ThreadFeedRow>,
): ReadonlyMap<string, ReadonlyArray<MessagePullRequestMention>> {
  const inputs: TurnPullRequestRowInput[] = feed.map((entry): TurnPullRequestRowInput => {
    if (entry.type === "guest-pending" || entry.type === "pending-fold") {
      return { kind: "boundary" };
    }
    if (entry.type === "run-fold") {
      return entry.agentsOnly === true ? { kind: "other" } : { kind: "boundary" };
    }
    if (entry.type === "message") {
      if (entry.message.role === "user") return { kind: "boundary" };
      if (entry.message.role === "assistant") {
        return {
          kind: "reply",
          id: entry.id,
          text: entry.message.text,
          streaming: Boolean(entry.message.streaming),
          canAnchor:
            entry.message.text.trim().length > 0 || (entry.message.attachments?.length ?? 0) > 0,
        };
      }
      return { kind: "other" };
    }
    if (entry.type === "sent-message") {
      return {
        kind: "reply",
        id: entry.id,
        text: entry.text,
        streaming: false,
        canAnchor: entry.text.trim().length > 0,
      };
    }
    return { kind: "other" };
  });

  return collectTurnPullRequestMentions(inputs);
}
