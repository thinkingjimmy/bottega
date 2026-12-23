/**
 * [INPUT]: A thread command, the before and after states, and the current shell when needed.
 * [OUTPUT]: Thread metadata for posting, delivering, acknowledging and cancelling snooze letters.
 * [POS]: Keeps postcard rules out of the inherited orchestration command paths.
 * [PROTOCOL]: Update this header when making changes.
 */
import { deliveredSnoozeLetter, makeSnoozeLetter } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ServerCommand,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";

export function receipt(thread: OrchestrationV2AppThread, sentAt: string | undefined) {
  return sentAt !== undefined && sentAt === thread.snoozeLetter?.sentAt
    ? { letterRead: true as const }
    : null;
}

export function hasReminder(thread: OrchestrationV2AppThread) {
  return thread.snoozedUntil != null || thread.snoozeLetter != null;
}

export function resume(
  thread: OrchestrationV2AppThread,
  now: DateTime.Utc,
): OrchestrationV2AppThread {
  return { ...thread, snoozedUntil: null, snoozedAt: null, snoozeLetter: null, updatedAt: now };
}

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

  // Only a letter losing its timer needs a shell read. The thread alone lacks requests and failures.
  const shell = yield* getShell(before.id);
  const delivered = deliveredSnoozeLetter(shell ?? before, now);
  const snoozeLetter =
    delivered ??
    (command.type === "thread.unsnooze" ? { ...letter, wokeAt: DateTime.formatIso(now) } : null);
  return { ...after, snoozeLetter };
});
