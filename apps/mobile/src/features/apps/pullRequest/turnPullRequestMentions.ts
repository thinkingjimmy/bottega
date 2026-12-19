/**
 * [INPUT]: Mobile thread feed rows, raw source feed entries, and latest run metadata.
 * [OUTPUT]: Map from anchor row id to deduplicated per-turn PR mentions plus row attachment helper.
 * [POS]: Pure Bottega helper called by createThreadFeedGrouping to consolidate inline PR cards per turn.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  collectTurnPullRequestMentions,
  deriveTurnPullRequestKeys,
  type MessagePullRequestMention,
  type TurnPullRequestReplyInput,
  type TurnPullRequestSourceEntry,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import type {
  ThreadFeedEntry,
  ThreadFeedLatestRun,
} from "@t3tools/client-runtime/work-log/thread-feed";

type MobileTurnFeedEntry = ThreadFeedEntry | { readonly type: "guest-pending" | "pending-fold" };

function toSourceEntries(
  feed: ReadonlyArray<MobileTurnFeedEntry>,
): ReadonlyArray<TurnPullRequestSourceEntry> {
  return feed.map((entry): TurnPullRequestSourceEntry => {
    if (entry.type === "message") {
      if (entry.message.role === "user") {
        return {
          kind: "user",
          id: entry.id,
          runId: entry.message.runId,
          isSteer:
            entry.message.inputIntent === "steer" ||
            entry.message.inputIntent === "promoted_queued_to_steer",
        };
      }
      if (entry.message.role === "assistant") {
        return { kind: "reply", id: entry.id, runId: entry.message.runId };
      }
      return { kind: "other", runId: entry.message.runId };
    }
    if (entry.type === "sent-message") {
      return { kind: "reply", id: entry.id, runId: entry.runId };
    }
    if (entry.type === "activity-group") {
      const firstItem = entry.activities[0]?.projectedItem.item;
      if (firstItem?.type === "notification") {
        return { kind: "notification", id: entry.id, runId: entry.runId, item: firstItem };
      }
      if (firstItem?.type === "subagent") {
        return {
          kind: "subagent",
          runId: entry.runId,
          items: entry.activities.map((activity) => activity.projectedItem.item),
        };
      }
      return { kind: "other", runId: entry.runId };
    }
    if (
      entry.type === "html-render" ||
      entry.type === "home-widget" ||
      entry.type === "mcp-app" ||
      entry.type === "work-toggle" ||
      entry.type === "viewed-images" ||
      entry.type === "thinking"
    ) {
      return { kind: "other", runId: entry.runId };
    }
    return { kind: "other", runId: null };
  });
}

export function collectMobileTurnPullRequestMentions(
  feed: ReadonlyArray<MobileTurnFeedEntry>,
  options?: {
    readonly sourceFeed?: ReadonlyArray<ThreadFeedEntry>;
    readonly latestRun?: ThreadFeedLatestRun | null;
  },
): ReadonlyMap<string, ReadonlyArray<MessagePullRequestMention>> {
  const separateWakeRunIds =
    options?.latestRun && options.latestRun.status !== "completed"
      ? new Set([options.latestRun.runId])
      : undefined;
  const turnKeyByReplyId = deriveTurnPullRequestKeys(
    toSourceEntries(options?.sourceFeed ?? feed),
    separateWakeRunIds,
  );

  const replies: TurnPullRequestReplyInput[] = [];
  for (const entry of feed) {
    if (entry.type === "message" && entry.message.role === "assistant") {
      replies.push({
        id: entry.id,
        turnKey: turnKeyByReplyId.get(entry.id) ?? entry.message.runId ?? entry.id,
        text: entry.message.text,
        streaming: Boolean(entry.message.streaming),
        hasAttachments: (entry.message.attachments?.length ?? 0) > 0,
      });
    } else if (entry.type === "sent-message") {
      replies.push({
        id: entry.id,
        turnKey: turnKeyByReplyId.get(entry.id) ?? entry.runId ?? entry.id,
        text: entry.text,
        streaming: false,
      });
    }
  }

  return collectTurnPullRequestMentions(replies);
}

export function withMobileTurnPullRequestMentions<Row extends object>(
  row: Row,
  pullRequestMentions: ReadonlyArray<MessagePullRequestMention> | undefined,
): Row & { readonly pullRequestMentions?: ReadonlyArray<MessagePullRequestMention> } {
  return pullRequestMentions === undefined ? row : { ...row, pullRequestMentions };
}
