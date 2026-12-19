import { describe, expect, it } from "vite-plus/test";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import type { QueuedThreadMessage } from "../../state/thread-outbox-model";
import {
  appendAcceptedThreadMessages,
  appendPendingThreadMessages,
  createThreadFeedGrouping,
  selectPendingAcknowledgedMessages,
} from "./pending-thread-feed";

const pending = (id: string): QueuedThreadMessage => ({
  environmentId: EnvironmentId.make("env"),
  threadId: ThreadId.make("thread"),
  messageId: MessageId.make(id),
  commandId: CommandId.make(id),
  text: id,
  attachments: [],
  createdAt: "2026-09-06T10:00:00.000Z",
});

describe("pending timeline messages", () => {
  it("keeps unchanged row identities while text streams and updates adjacent grouping", () => {
    const group = createThreadFeedGrouping();
    const [first, second, third] = appendPendingThreadMessages(
      [],
      [],
      [pending("first"), pending("second"), pending("third")],
    );
    if (first?.type !== "message" || second?.type !== "message" || third?.type !== "message") {
      throw new Error("Expected message rows");
    }
    const reply = {
      ...third,
      id: "reply",
      message: { ...third.message, role: "assistant" as const, text: "start" },
    };
    const initial = group([first, second, reply], {});
    const streamed = group(
      [first, second, { ...reply, message: { ...reply.message, text: "streamed" } }],
      {},
    );
    expect(streamed[0]).toBe(initial[0]);
    expect(streamed[1]).toBe(initial[1]);
    expect(streamed[2]).not.toBe(initial[2]);
    const appended = group([first, second, third, reply], {});
    expect(appended[0]).toBe(initial[0]);
    expect(appended[1]).not.toBe(initial[1]);
    expect(appended[1]?.userMessageGrouping.groupedWithNext).toBe(true);
    expect(appended[2]?.userMessageGrouping.groupedWithPrevious).toBe(true);
    const removed = group([first, second, reply], {});
    expect(removed[1]?.userMessageGrouping.groupedWithNext).toBe(false);
    const steer = {
      ...second,
      message: { ...second.message, inputIntent: "promoted_queued_to_steer" as const },
    };
    const singleSteer = group([first, steer], {});
    const steers = group(
      [{ ...first, message: { ...first.message, inputIntent: "steer" } }, steer],
      {},
    );
    expect(steers[1]?.userMessageGrouping.continuesSteer).toBe(true);
    expect(singleSteer[1]?.userMessageGrouping.continuesSteer).toBe(false);
    expect(steers[1]).not.toBe(singleSteer[1]);
  });

  it("marks the synthetic creation prompt pending without duplicating it", () => {
    const queued = {
      ...pending("creation"),
      creation: {
        projectId: ProjectId.make("project"),
        workspaceMode: "local" as const,
        branch: "main",
        worktreePath: null,
      },
    };
    const prompt = appendPendingThreadMessages([], [], [queued])[0]!;
    const synthetic = { ...prompt, pendingMessage: undefined };
    const result = appendPendingThreadMessages([synthetic], [synthetic], [queued]);
    expect(result).toHaveLength(1);
    expect(result[0]?.pendingMessage).toEqual(queued);
    expect(result[0]?.acknowledged).toBe(false);

    // An audio-only prompt has no text to anchor before the server lists its recording.
    const accepted = appendAcceptedThreadMessages([], [queued], queued);
    expect(accepted.map((entry) => entry.id)).toEqual([queued.messageId]);
    expect(accepted[0]?.pendingMessage).toBe(queued);
    expect(accepted[0]?.acknowledged).toBe(true);
  });

  it("keeps pending messages after newer agent activity in queue order", () => {
    const activity = {
      type: "thinking",
      runId: null,
      id: "thinking",
      createdAt: "2026-09-06T11:00:00.000Z",
    } as const;
    const entries = appendPendingThreadMessages(
      [activity],
      [],
      [pending("first"), pending("second")],
    );
    expect(entries.map((entry) => entry.id)).toEqual(["thinking", "first", "second"]);
    expect(entries[1]?.pendingMessage?.text).toBe("first");
  });

  it("reuses the message id and suppresses the pending copy when delivery appears", () => {
    const queued = pending("sent");
    const optimistic = appendPendingThreadMessages([], [], [queued])[0]!;
    const delivered = { ...optimistic, pendingMessage: undefined };
    expect(appendPendingThreadMessages([delivered], [delivered], [queued])).toEqual([delivered]);
    expect(appendPendingThreadMessages([], [delivered], [queued])).toEqual([]);
  });

  it("stops showing an acknowledged message once the thread catches up, even when the feed hides it", () => {
    // A rolled-back or cancelled queued run keeps its message in projection.messages
    // while its user_message item leaves the visible feed.
    const echoed = pending("rolled-back");
    // A bounded projection pages an applied message out; it must not come back as pending.
    const pagedOut = { ...pending("paged-out"), sequence: 40 };
    const waiting = { ...pending("waiting"), sequence: 50 };
    const shown = selectPendingAcknowledgedMessages([echoed, pagedOut, waiting], {
      threadKey: "env:thread",
      queuedMessages: [],
      sequence: 45,
      projectedMessages: [{ id: echoed.messageId }],
    });
    expect(shown).toEqual([waiting]);
    expect(appendPendingThreadMessages([], [], shown).map((entry) => entry.id)).toEqual([
      "waiting",
    ]);
  });

  // bottega: Verify turn-level PR consolidation invalidates cached mobile rows when ownership transfers.
  it("consolidates repeated turn PR links onto the final settled row and invalidates the prior owner row", () => {
    const group = createThreadFeedGrouping();
    const prUrl = "https://github.com/thinkingjimmy/bottega/pull/260";
    const [prompt] = appendPendingThreadMessages([], [], [pending("prompt")]);
    if (prompt?.type !== "message") throw new Error("Expected prompt row");
    const sent = {
      type: "sent-message" as const,
      id: "sent-1",
      createdAt: "2026-12-19T00:01:00.000Z",
      runId: null,
      itemId: TurnItemId.make("item-sent-1"),
      text: `PR [#260](${prUrl}) 已创建并关联，正在清理临时 worktree。`,
    };
    const finalStreaming = {
      ...prompt,
      id: "reply-final",
      message: {
        ...prompt.message,
        id: MessageId.make("reply-final"),
        role: "assistant" as const,
        text: `已完成推送：\n- PR: ${prUrl}`,
        streaming: true,
      },
    };
    const finalSettled = {
      ...finalStreaming,
      message: { ...finalStreaming.message, streaming: false },
    };

    const whileStreaming = group([prompt, sent, finalStreaming], {});
    expect(whileStreaming[1]?.pullRequestMentions?.map((mention) => mention.number)).toEqual([260]);
    expect(whileStreaming[2]?.pullRequestMentions).toBeUndefined();

    const settled = group([prompt, sent, finalSettled], {});
    expect(settled[0]).toBe(whileStreaming[0]);
    expect(settled[1]).not.toBe(whileStreaming[1]);
    expect(settled[1]?.pullRequestMentions).toBeUndefined();
    expect(settled[2]?.pullRequestMentions?.map((mention) => mention.number)).toEqual([260]);

    const stableAgain = group([prompt, sent, finalSettled], {});
    expect(stableAgain[1]).toBe(settled[1]);
    expect(stableAgain[2]).toBe(settled[2]);
  });
});
