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
  getShell: ProjectionStoreV2Shape["getThreadShell"],
) {
  if (!thread.snoozeLetter || thread.snoozeLetter.wokeAt) return thread.snoozeLetter ?? null;
  // Only the shell knows if a question or failed run woke the thread early.
  return deliveredSnoozeLetter((yield* getShell(thread.id)) ?? thread, now);
});

export const receipt = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  sentAt: string | undefined,
  now: DateTime.Utc,
  getShell: ProjectionStoreV2Shape["getThreadShell"],
  beforeMessageId?: MessageId,
) {
  if (!sentAt || sentAt !== thread.snoozeLetter?.sentAt) return null;
  const letter = yield* deliveredLetter(thread, now, getShell);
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

export const resume = Effect.fnUntraced(function* (
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
  getShell: ProjectionStoreV2Shape["getThreadShell"],
  beforeMessageId?: MessageId,
) {
  const received = yield* receipt(
    thread,
    thread.snoozeLetter?.sentAt,
    now,
    getShell,
    beforeMessageId,
  );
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
  getShell: ProjectionStoreV2Shape["getThreadShell"],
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

  const delivered = yield* deliveredLetter(before, now, getShell);
  const snoozeLetter =
    delivered ??
    (command.type === "thread.unsnooze" ? { ...letter, wokeAt: DateTime.formatIso(now) } : null);
  return { ...after, snoozeLetter };
});
