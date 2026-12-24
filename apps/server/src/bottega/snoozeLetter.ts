/**
 * [INPUT]: A thread command, the before and after states, and the current shell when needed.
 * [OUTPUT]: Pending letters and private timeline receipts for delivered letters.
 * [POS]: Keeps postcard rules out of the inherited orchestration command paths.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { deliveredSnoozeLetter, makeSnoozeLetter } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ServerCommand,
  OrchestrationV2ThreadOpens,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";

export function hasReminder(thread: OrchestrationV2AppThread) {
  return thread.snoozedUntil != null || thread.snoozeLetter != null;
}

const deliveredLetter = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
  store: ProjectionStoreV2Shape,
) {
  if (!thread.snoozeLetter || thread.snoozeLetter.wokeAt) return thread.snoozeLetter ?? null;
  const shell = yield* store.getThreadShell(thread.id);
  const delivered = deliveredSnoozeLetter(shell ?? thread, now);
  if (delivered || !thread.snoozedUntil) return delivered;

  // Clients also surface a side chat's question on its parent. Only inspect this
  // family if the parent itself would still be asleep.
  const family = yield* store.getShellSnapshot({ location: "active", familyOf: thread.id });
  for (const child of family.threads) {
    if (!child.lineage.sideChat || child.lineage.parentThreadId !== thread.id) continue;
    const request = child.pendingRuntimeRequest;
    const task = child.pendingBackgroundTasks?.find((item) => item.needsUserAction);
    const askedAt =
      request && request.kind !== "auth_refresh"
        ? request.createdAt
        : task?.needsUserActionAt
          ? DateTime.makeUnsafe(task.needsUserActionAt)
          : task && child.updatedAt;
    if (askedAt) return { ...thread.snoozeLetter, wokeAt: DateTime.formatIso(askedAt) };
  }
  return null;
});

const receipt = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
  store: ProjectionStoreV2Shape,
  beforeMessageId?: MessageId,
) {
  const letter = yield* deliveredLetter(thread, now, store);
  if (!letter?.wokeAt) return null;
  return {
    ...thread,
    snoozeLetter: null,
    snoozedUntil: null,
    snoozedAt: null,
    snoozeReceipts: [
      ...(thread.snoozeReceipts ?? []),
      {
        ...letter,
        wokeAt: letter.wokeAt,
        receivedAt: DateTime.formatIso(now),
        ...(beforeMessageId ? { beforeMessageId } : {}),
      },
    ],
  } satisfies OrchestrationV2AppThread;
});

// Visits stay small unless the owner explicitly signs a delivered letter.
export const visitEvent = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  visitedAt: DateTime.Utc | null,
  opens: OrchestrationV2ThreadOpens | null,
  sentAt: string | undefined,
  now: DateTime.Utc,
  store: ProjectionStoreV2Shape,
) {
  const signed =
    sentAt && sentAt === thread.snoozeLetter?.sentAt ? yield* receipt(thread, now, store) : null;
  if (!signed && !visitedAt && !opens) return null;
  const visit = { lastVisitedAt: visitedAt ?? thread.lastVisitedAt, ...(opens ? { opens } : {}) };
  return signed
    ? { type: "thread.visited" as const, payload: { ...signed, ...visit } }
    : { type: "thread.visit-recorded" as const, payload: visit };
});

export const resume = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
  store: ProjectionStoreV2Shape,
  beforeMessageId?: MessageId,
) {
  const received = yield* receipt(thread, now, store, beforeMessageId);
  // Sending before delivery cancels the reminder without creating a receipt.
  return {
    ...(received ?? { ...thread, snoozedUntil: null, snoozedAt: null, snoozeLetter: null }),
    updatedAt: now,
  };
});

export const applyMutation = Effect.fnUntraced(function* (
  command: OrchestrationV2ServerCommand,
  before: OrchestrationV2AppThread,
  after: OrchestrationV2AppThread,
  now: DateTime.Utc,
  store: ProjectionStoreV2Shape,
) {
  if (command.type === "thread.snooze") {
    return { ...after, snoozeLetter: makeSnoozeLetter(command, now) };
  }
  const letter = before.snoozeLetter;
  if (!letter) return after;
  if (command.type === "thread.unsnooze" && command.discardLetter) {
    return { ...after, snoozeLetter: null };
  }
  // Unrelated mutations retain the original timer. A group or recovery snooze replaces it.
  if (after.snoozedUntil != null) {
    return after.snoozedUntil === before.snoozedUntil ? after : { ...after, snoozeLetter: null };
  }
  if (before.snoozedUntil == null) return after;

  const delivered = yield* deliveredLetter(before, now, store);
  const snoozeLetter =
    delivered ??
    (command.type === "thread.unsnooze" ? { ...letter, wokeAt: DateTime.formatIso(now) } : null);
  return { ...after, snoozeLetter };
});
