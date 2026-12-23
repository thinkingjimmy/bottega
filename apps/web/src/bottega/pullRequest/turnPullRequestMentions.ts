/**
 * [INPUT]: Derived web timeline rows, raw timeline entries, and separate subagent wake run IDs.
 * [OUTPUT]: Rows with deduplicated per-turn PR mentions attached to each turn's last visible settled reply row.
 * [POS]: Pure Bottega post-pass called by MessagesTimeline.logic to keep inline PR cards consolidated per turn.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  collectTurnPullRequestMentions,
  deriveTurnPullRequestKeys,
  type TurnPullRequestReplyInput,
  type TurnPullRequestSourceEntry,
} from "@t3tools/client-runtime/bottega/message-pr-card";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import type { TimelineEntry } from "~/session-logic";

function toSourceEntries(
  timelineEntries: ReadonlyArray<TimelineEntry>,
): ReadonlyArray<TurnPullRequestSourceEntry> {
  return timelineEntries.map((entry): TurnPullRequestSourceEntry => {
    if (entry.kind === "message") {
      if (entry.message.role === "user") {
        return {
          kind: "user",
          id: entry.id,
          runId: entry.message.runId ?? null,
          isSteer:
            entry.message.inputIntent === "steer" ||
            entry.message.inputIntent === "promoted_queued_to_steer",
        };
      }
      if (entry.message.role === "assistant") {
        return { kind: "reply", id: entry.id, runId: entry.message.runId ?? null };
      }
      return { kind: "other", runId: entry.message.runId ?? null };
    }
    if (entry.kind === "sent-message") {
      return { kind: "reply", id: entry.id, runId: entry.runId };
    }
    if (entry.kind === "work") {
      if (entry.entry.itemType === "system_notice") {
        return { kind: "other", runId: null };
      }
      if (entry.entry.itemType === "notification") {
        return {
          kind: "notification",
          id: entry.id,
          runId: entry.entry.runId ?? null,
          item: entry.entry.projectedItem?.item,
        };
      }
      return { kind: "other", runId: entry.entry.runId ?? null };
    }
    if (entry.kind === "event" && entry.projectedItem.item.type === "subagent") {
      return {
        kind: "subagent",
        runId: entry.projectedItem.item.runId,
        items: [entry.projectedItem.item],
      };
    }
    if (entry.kind === "proposed-plan") {
      return { kind: "other", runId: entry.proposedPlan.runId };
    }
    if (entry.kind === "html-render" || entry.kind === "home-widget" || entry.kind === "mcp-app") {
      return { kind: "other", runId: entry.runId };
    }
    return { kind: "other", runId: entry.projectedItem.item.runId };
  });
}

export function attachWebTurnPullRequestMentions(
  rows: MessagesTimelineRow[],
  timelineEntries: ReadonlyArray<TimelineEntry>,
  separateWakeRunIds: ReadonlySet<RunId>,
): MessagesTimelineRow[] {
  const turnKeyByReplyId = deriveTurnPullRequestKeys(
    toSourceEntries(timelineEntries),
    separateWakeRunIds,
  );
  const replies: TurnPullRequestReplyInput[] = [];
  for (const row of rows) {
    if (row.kind === "message" && row.message.role === "assistant") {
      replies.push({
        id: row.id,
        turnKey: turnKeyByReplyId.get(row.id) ?? row.message.runId ?? row.id,
        text: row.message.text,
        streaming: Boolean(row.message.streaming),
        hasAttachments: (row.message.attachments?.length ?? 0) > 0,
      });
    } else if (row.kind === "sent-message") {
      replies.push({
        id: row.id,
        turnKey: turnKeyByReplyId.get(row.id) ?? row.id,
        text: row.text,
        streaming: false,
      });
    }
  }

  const byRowId = collectTurnPullRequestMentions(replies);
  if (byRowId.size === 0) return rows;

  return rows.map((row) => {
    if (row.kind !== "message" && row.kind !== "sent-message") return row;
    const pullRequestMentions = byRowId.get(row.id);
    return pullRequestMentions === undefined ? row : { ...row, pullRequestMentions };
  });
}
