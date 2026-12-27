/**
 * [INPUT]: `ProjectionStoreV2`, `OrchestrationEventStore`, `InlineQuestionStore`, `ContextHandoffService.readInheritedHandoffItems`, and Bottega inline question contracts.
 * [OUTPUT]: Effect service `InlineQuestionSnapshot` providing single-transaction send-time main-thread version freezing (including pruned-log base-snapshot recovery, Fork parent history inheritance, and dual-offset raw Markdown cropping) and side-effect-free frozen history queries (`search`, `turns`, `item`).
 * [POS]: Snapshot freeze and read-only history query engine backing `bottega_inline_question_history` and PR 2's `InlineQuestionBudget` / `InlineQuestionRunner`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  MessageId,
  NonNegativeInt,
  type ProviderTurnId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type {
  InlineQuestionClientSnapshot,
  InlineQuestionEntryId,
  InlineQuestionHistoryInput,
  InlineQuestionHistoryResult,
  InlineQuestionHistorySnippet,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { readInheritedHandoffItems } from "../../orchestration-v2/ContextHandoffService.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const MAX_BASE_SNAPSHOTS_PER_THREAD = 3;
const MAX_CACHED_BASE_SNAPSHOT_THREADS = 24;
const DEFAULT_SEARCH_LIMIT = 10;
const DEFAULT_TURNS_LIMIT = 10;
const DEFAULT_ITEM_MAX_CHARS = 4_000;
const SNIPPET_MAX_CHARS = 320;

export type InlineQuestionSnapshotUnrecoverableReason =
  | "cursor_invalid_or_ahead"
  | "pruned_without_base_snapshot"
  | "fork_parent_unavailable"
  | "source_message_missing"
  | "thread_not_found";

export class InlineQuestionSnapshotUnrecoverableError extends Schema.TaggedError<InlineQuestionSnapshotUnrecoverableError>()(
  "InlineQuestionSnapshotUnrecoverableError",
  {
    mainThreadId: ThreadId,
    reason: Schema.Literals([
      "cursor_invalid_or_ahead",
      "pruned_without_base_snapshot",
      "fork_parent_unavailable",
      "source_message_missing",
      "thread_not_found",
    ]),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "cursor_invalid_or_ahead":
        return "The client cursor does not match the current thread event log.";
      case "pruned_without_base_snapshot":
        return "Earlier events were pruned and no base snapshot covers the requested main-thread version.";
      case "fork_parent_unavailable":
        return "The inherited parent history of this forked thread could not be verified intact.";
      case "source_message_missing":
        return "The referenced message is no longer available in the requested main-thread version.";
      case "thread_not_found":
        return "The main thread could not be found.";
    }
  }
}

export class InlineQuestionSnapshotReadError extends Schema.TaggedError<InlineQuestionSnapshotReadError>()(
  "InlineQuestionSnapshotReadError",
  {
    mainThreadId: ThreadId,
    operation: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to read main-thread history during ${this.operation}.`;
  }
}

export interface FrozenHistoryMessage {
  readonly itemId: string;
  readonly messageId: MessageId | null;
  readonly turnOrdinal: number;
  readonly role: "user" | "assistant";
  readonly source: "inherited_parent" | "main_thread";
  readonly text: string;
}

export interface CapturedInlineQuestionSnapshot {
  readonly frozenFields: InlineQuestionStore.FrozenEntrySnapshotFields;
  readonly providerInstanceId: ProviderInstanceId;
  readonly modelSelection: ModelSelection;
  readonly frozenMessages: ReadonlyArray<FrozenHistoryMessage>;
}

interface BaseSnapshotEntry {
  readonly eventLogId: string;
  readonly snapshotSequence: number;
  readonly projection: OrchestrationV2ThreadProjection;
}

const isUserOrAssistantTurnItem = (
  item: OrchestrationV2TurnItem,
): item is Extract<
  OrchestrationV2TurnItem,
  { readonly type: "user_message" | "assistant_message" }
> => item.type === "user_message" || item.type === "assistant_message";

function collectTextById(
  projection: OrchestrationV2ThreadProjection,
): ReadonlyMap<string, { readonly text: string; readonly streaming: boolean }> {
  const map = new Map<string, { readonly text: string; readonly streaming: boolean }>();
  for (const item of projection.turnItems) {
    if (isUserOrAssistantTurnItem(item)) {
      const streaming = item.type === "assistant_message" ? item.streaming : false;
      map.set(item.id, { text: item.text, streaming });
      if (item.messageId !== null) {
        map.set(item.messageId, { text: item.text, streaming });
      }
    }
  }
  for (const msg of projection.messages) {
    if (!map.has(msg.id)) {
      map.set(msg.id, { text: msg.text, streaming: msg.streaming });
    }
  }
  return map;
}

function buildFrozenMessagesFromProjection(input: {
  readonly inherited: ReadonlyArray<{
    readonly id: string;
    readonly messageId: MessageId | null;
    readonly role: "user" | "assistant";
    readonly text: string;
  }>;
  readonly projection: OrchestrationV2ThreadProjection;
  readonly maxRunOrdinal: number;
  readonly maxItemOrdinal: number;
  readonly sourceMessageId: MessageId;
  readonly sourceTextOverride: string | null;
  readonly streamingOverrides: Readonly<
    Record<string, InlineQuestionStore.InlineQuestionStreamingItemSnapshot>
  > | null;
  /** Exact legacy fallback message IDs frozen at send time (`null` during initial freeze; enforced during reconstruction for F1). */
  readonly allowedLegacyMessageIds?: ReadonlySet<string> | null;
}): {
  readonly messages: ReadonlyArray<FrozenHistoryMessage>;
  readonly legacyMessageIds: ReadonlyArray<MessageId>;
} {
  const validRunIds = new Set<string>();
  const runOrdinalById = new Map<string, number>();
  for (const run of input.projection.runs) {
    if (run.status === "rolled_back" || run.ordinal > input.maxRunOrdinal) continue;
    validRunIds.add(run.id);
    runOrdinalById.set(run.id, run.ordinal);
  }

  const result: FrozenHistoryMessage[] = [];
  let turnCounter = 0;

  for (const item of input.inherited) {
    if (item.role === "user") turnCounter += 1;
    else if (turnCounter === 0) turnCounter = 1;
    const text =
      item.messageId === input.sourceMessageId && input.sourceTextOverride !== null
        ? input.sourceTextOverride
        : item.text;
    result.push({
      itemId: item.id,
      messageId: item.messageId,
      turnOrdinal: turnCounter,
      role: item.role,
      source: "inherited_parent",
      text,
    });
  }

  const localTurnItems = input.projection.turnItems
    .filter(
      (
        item,
      ): item is Extract<
        OrchestrationV2TurnItem,
        { readonly type: "user_message" | "assistant_message" }
      > => {
        if (!isUserOrAssistantTurnItem(item)) return false;
        if (item.ordinal > input.maxItemOrdinal) return false;
        if (item.runId !== null && !validRunIds.has(item.runId)) return false;
        return true;
      },
    )
    .toSorted((left, right) => left.ordinal - right.ordinal);

  const seenMessageIds = new Set<string>();
  for (const item of localTurnItems) {
    const role = item.type === "user_message" ? "user" : "assistant";
    if (role === "user") turnCounter += 1;
    else if (turnCounter === 0) turnCounter = 1;
    if (item.messageId !== null) seenMessageIds.add(item.messageId);

    const streamOverride =
      input.streamingOverrides?.[item.id] ??
      (item.messageId !== null ? input.streamingOverrides?.[item.messageId] : undefined);
    let text = streamOverride?.rawText ?? item.text;
    if (
      (item.messageId === input.sourceMessageId || item.id === (input.sourceMessageId as string)) &&
      input.sourceTextOverride !== null
    ) {
      text = input.sourceTextOverride;
    }

    result.push({
      itemId: item.id,
      messageId: item.messageId,
      turnOrdinal: turnCounter,
      role,
      source: "main_thread",
      text,
    });
  }

  // Fallback for legacy threads whose user/assistant messages exist in `messages` without matching
  // `turnItems`. Never resurrect messages that belong to turnItems or runs excluded by the frozen
  // run/item boundaries (F1).
  const allTurnItemMessageIds = new Set<string>();
  let hasAnyUserOrAssistantTurnItem = false;
  for (const item of input.projection.turnItems) {
    if (isUserOrAssistantTurnItem(item)) hasAnyUserOrAssistantTurnItem = true;
    if ("messageId" in item && item.messageId !== null) allTurnItemMessageIds.add(item.messageId);
  }
  const validRunUserMessageIds = new Set<string>();
  const excludedRunUserMessageIds = new Set<string>();
  for (const run of input.projection.runs) {
    if (validRunIds.has(run.id)) {
      validRunUserMessageIds.add(run.userMessageId);
    } else {
      excludedRunUserMessageIds.add(run.userMessageId);
    }
  }
  const remainingMessages = input.projection.messages.filter(
    (
      msg,
    ): msg is OrchestrationV2ThreadProjection["messages"][number] & {
      readonly role: "user" | "assistant";
    } => {
      if (msg.role !== "user" && msg.role !== "assistant") return false;
      if (seenMessageIds.has(msg.id) || allTurnItemMessageIds.has(msg.id)) return false;
      if (excludedRunUserMessageIds.has(msg.id)) return false;
      // F1: During reconstruction, enforce exact send-time legacy message membership so neither
      // same-run post-freeze legacy messages nor unattached messages can enter history.
      if (input.allowedLegacyMessageIds !== undefined && input.allowedLegacyMessageIds !== null) {
        return input.allowedLegacyMessageIds.has(msg.id);
      }
      if (msg.runId !== null) {
        if (!validRunIds.has(msg.runId)) return false;
      } else if (
        input.projection.runs.length > 0 &&
        validRunIds.size < input.projection.runs.length &&
        !validRunUserMessageIds.has(msg.id)
      ) {
        return false;
      }
      if (hasAnyUserOrAssistantTurnItem) {
        return validRunUserMessageIds.has(msg.id);
      }
      return true;
    },
  );
  const legacyMessageIds: Array<MessageId> = [];
  for (const msg of remainingMessages) {
    legacyMessageIds.push(msg.id);
    if (msg.role === "user") turnCounter += 1;
    else if (turnCounter === 0) turnCounter = 1;
    const streamOverride = input.streamingOverrides?.[msg.id];
    let text = streamOverride?.rawText ?? msg.text;
    if (msg.id === input.sourceMessageId && input.sourceTextOverride !== null) {
      text = input.sourceTextOverride;
    }
    result.push({
      itemId: msg.id,
      messageId: msg.id,
      turnOrdinal: turnCounter,
      role: msg.role,
      source: "main_thread",
      text,
    });
  }

  return { messages: result, legacyMessageIds };
}

function makeExcerpt(
  text: string,
  needle?: string,
): { readonly excerpt: string; readonly truncated: boolean } {
  if (text.length <= SNIPPET_MAX_CHARS) {
    return { excerpt: text, truncated: false };
  }
  if (needle !== undefined && needle.length > 0) {
    const idx = text.toLowerCase().indexOf(needle.toLowerCase());
    if (idx >= 0) {
      const half = Math.floor((SNIPPET_MAX_CHARS - needle.length) / 2);
      const start = Math.max(0, idx - half);
      const end = Math.min(text.length, start + SNIPPET_MAX_CHARS);
      const prefix = start > 0 ? "…" : "";
      const suffix = end < text.length ? "…" : "";
      return { excerpt: `${prefix}${text.slice(start, end)}${suffix}`, truncated: true };
    }
  }
  return { excerpt: `${text.slice(0, SNIPPET_MAX_CHARS)}…`, truncated: true };
}

function parseCursorOffset(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export class InlineQuestionSnapshot extends Context.Service<
  InlineQuestionSnapshot,
  {
    /** Captures a full base snapshot into the bounded LRU ring buffer for pruned-log recovery. */
    readonly recordBaseSnapshot: (
      mainThreadId: ThreadId,
      options?: { readonly onlyWhenPruned?: boolean },
    ) => Effect.Effect<void, InlineQuestionSnapshotReadError>;

    /** Evicts cached base snapshots for a deleted or archived thread. */
    readonly evictThread: (mainThreadId: ThreadId) => Effect.Effect<void>;

    /**
     * Resolves and freezes the main thread at the client's send-time cursor.
     * Fails closed with `InlineQuestionSnapshotUnrecoverableError` when history cannot be proven intact.
     */
    readonly captureFrozenSnapshot: (input: {
      readonly mainThreadId: ThreadId;
      readonly clientSnapshot: InlineQuestionClientSnapshot;
    }) => Effect.Effect<
      CapturedInlineQuestionSnapshot,
      InlineQuestionSnapshotUnrecoverableError | InlineQuestionSnapshotReadError
    >;

    /** Reconstructs the strictly bounded chronological message list for a persisted entry. */
    readonly reconstructFrozenMessages: (input: {
      readonly mainThreadId: ThreadId;
      readonly entryId: InlineQuestionEntryId;
    }) => Effect.Effect<
      | { readonly status: "ok"; readonly messages: ReadonlyArray<FrozenHistoryMessage> }
      | { readonly status: "snapshot_unavailable"; readonly missingDescription: string },
      InlineQuestionSnapshotReadError
    >;

    /** Side-effect-free frozen history lookup backing `bottega_inline_question_history`. */
    readonly queryFrozenHistory: (input: {
      readonly mainThreadId: ThreadId;
      readonly entryId: InlineQuestionEntryId;
      readonly query: InlineQuestionHistoryInput;
    }) => Effect.Effect<InlineQuestionHistoryResult, InlineQuestionSnapshotReadError>;
  }
>()("bottega/bottega/inlineQuestions/InlineQuestionSnapshot") {}

const isSnapshotUnrecoverableError = Schema.is(InlineQuestionSnapshotUnrecoverableError);

const make = Effect.gen(function* () {
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const eventStore = yield* OrchestrationEventStore.OrchestrationEventStore;
  const store = yield* InlineQuestionStore.InlineQuestionStore;
  const baseRing = yield* Ref.make<ReadonlyMap<ThreadId, ReadonlyArray<BaseSnapshotEntry>>>(
    new Map(),
  );

  const pushBaseSnapshot = (mainThreadId: ThreadId, entry: BaseSnapshotEntry) =>
    Ref.update(baseRing, (current) => {
      const existing = current.get(mainThreadId) ?? [];
      const deduped = existing.filter(
        (candidate) =>
          !(
            candidate.eventLogId === entry.eventLogId &&
            candidate.snapshotSequence === entry.snapshotSequence
          ),
      );
      const nextList = [...deduped, entry]
        .toSorted((left, right) => left.snapshotSequence - right.snapshotSequence)
        .slice(-MAX_BASE_SNAPSHOTS_PER_THREAD);
      const next = new Map(current);
      // Re-insert at tail so Map iteration order acts as an LRU queue across threads.
      next.delete(mainThreadId);
      next.set(mainThreadId, nextList);
      while (next.size > MAX_CACHED_BASE_SNAPSHOT_THREADS) {
        const oldestKey = next.keys().next().value;
        if (oldestKey === undefined) break;
        next.delete(oldestKey);
      }
      return next;
    });

  const evictThread: InlineQuestionSnapshot["Service"]["evictThread"] = (mainThreadId) =>
    Ref.update(baseRing, (current) => {
      if (!current.has(mainThreadId)) return current;
      const next = new Map(current);
      next.delete(mainThreadId);
      return next;
    });

  const recordBaseSnapshot: InlineQuestionSnapshot["Service"]["recordBaseSnapshot"] = Effect.fn(
    "InlineQuestionSnapshot.recordBaseSnapshot",
  )(function* (mainThreadId, options) {
    if (options?.onlyWhenPruned === true) {
      // Unpruned logs can always replay cleanly from `thread.created` without caching full projections.
      const prunedThrough = yield* eventStore.prunedThroughSequence.pipe(
        Effect.mapError(
          (cause) =>
            new InlineQuestionSnapshotReadError({
              mainThreadId,
              operation: "recordBaseSnapshot.prunedThrough",
              cause,
            }),
        ),
      );
      if (prunedThrough <= 0) return;
    }

    const snapshot = yield* projections.getThreadSnapshot(mainThreadId).pipe(
      Effect.mapError(
        (cause) =>
          new InlineQuestionSnapshotReadError({
            mainThreadId,
            operation: "recordBaseSnapshot",
            cause,
          }),
      ),
    );
    yield* pushBaseSnapshot(mainThreadId, {
      eventLogId: eventStore.eventLogId,
      snapshotSequence: snapshot.snapshotSequence,
      projection: snapshot.projection,
    });
  });

  const loadVerifiedInheritedItems = Effect.fn("InlineQuestionSnapshot.loadVerifiedInheritedItems")(
    function* (mainThreadId: ThreadId, thread: OrchestrationV2AppThread) {
      const forkedFrom = thread.forkedFrom;
      if (forkedFrom?.type !== "run") {
        return [] as ReadonlyArray<{
          readonly id: string;
          readonly messageId: MessageId | null;
          readonly role: "user" | "assistant";
          readonly text: string;
        }>;
      }
      // Verify the immediate fork source run exists before trusting inherited parent history.
      const parentSource = yield* projections
        .getThreadRecords(forkedFrom.threadId, ["runs"], {
          throughRunId: forkedFrom.runId,
        })
        .pipe(
          Effect.catchTags({
            ProjectionStoreThreadNotFoundError: () => Effect.succeed(null),
          }),
          Effect.mapError(
            (cause) =>
              new InlineQuestionSnapshotReadError({
                mainThreadId,
                operation: "verifyForkSource",
                cause,
              }),
          ),
        );
      const hasForkRun =
        parentSource !== null && parentSource.runs.some((run) => run.id === forkedFrom.runId);
      if (!hasForkRun) {
        return yield* new InlineQuestionSnapshotUnrecoverableError({
          mainThreadId,
          reason: "fork_parent_unavailable",
        });
      }

      const inherited = yield* readInheritedHandoffItems(projections, thread).pipe(
        Effect.mapError(
          (cause) =>
            new InlineQuestionSnapshotReadError({
              mainThreadId,
              operation: "readInheritedHandoffItems",
              cause,
            }),
        ),
      );
      return inherited.flatMap((item) => {
        if ("unread" in item || !isUserOrAssistantTurnItem(item)) return [];
        return [
          {
            id: item.id,
            messageId: item.messageId,
            role: item.type === "user_message" ? ("user" as const) : ("assistant" as const),
            text: item.text,
          },
        ];
      });
    },
  );

  const captureFrozenSnapshot: InlineQuestionSnapshot["Service"]["captureFrozenSnapshot"] =
    Effect.fn("InlineQuestionSnapshot.captureFrozenSnapshot")(function* ({
      mainThreadId,
      clientSnapshot,
    }) {
      const currentSnapshot = yield* projections.getThreadSnapshot(mainThreadId).pipe(
        Effect.catchTags({
          ProjectionStoreThreadNotFoundError: () =>
            Effect.fail(
              new InlineQuestionSnapshotUnrecoverableError({
                mainThreadId,
                reason: "thread_not_found",
              }),
            ),
        }),
        Effect.mapError((cause) =>
          isSnapshotUnrecoverableError(cause)
            ? cause
            : new InlineQuestionSnapshotReadError({
                mainThreadId,
                operation: "getThreadSnapshot",
                cause,
              }),
        ),
      );

      const { projection: currentProjection, snapshotSequence } = currentSnapshot;
      const holds = eventStore.holdsCursor({
        sequence: clientSnapshot.appliedSequence,
        eventLogId: clientSnapshot.eventLogId,
      });
      if (!holds || clientSnapshot.appliedSequence > snapshotSequence) {
        return yield* new InlineQuestionSnapshotUnrecoverableError({
          mainThreadId,
          reason: "cursor_invalid_or_ahead",
        });
      }

      const prunedThrough = yield* eventStore.prunedThroughSequence.pipe(
        Effect.mapError(
          (cause) =>
            new InlineQuestionSnapshotReadError({
              mainThreadId,
              operation: "prunedThroughSequence",
              cause,
            }),
        ),
      );

      // Case A: check whether this specific mainThreadId had any events after `appliedSequence`.
      let frozenProjection: OrchestrationV2ThreadProjection;
      let replayed = false;
      if (clientSnapshot.appliedSequence === snapshotSequence) {
        frozenProjection = currentProjection;
      } else {
        const laterEvents = yield* Stream.runCollect(
          eventStore.readAgentEvents({
            threadId: mainThreadId,
            afterSequence: clientSnapshot.appliedSequence,
            throughSequence: snapshotSequence,
            limit: 1,
          }),
        ).pipe(
          Effect.mapError(
            (cause) =>
              new InlineQuestionSnapshotReadError({
                mainThreadId,
                operation: "checkInFlightThreadEvents",
                cause,
              }),
          ),
        );

        if (laterEvents.length === 0) {
          // Only other threads advanced the global sequence; this thread is still at `appliedSequence`.
          frozenProjection = currentProjection;
        } else {
          // Case B: main thread advanced in-flight. Never replay a pruned log from emptyProjection!
          replayed = true;
          const snapshots = (yield* Ref.get(baseRing)).get(mainThreadId) ?? [];
          const matchingBase = [...snapshots]
            .toReversed()
            .find(
              (base) =>
                base.eventLogId === eventStore.eventLogId &&
                (clientSnapshot.eventLogId === undefined ||
                  base.eventLogId === clientSnapshot.eventLogId) &&
                base.snapshotSequence >= prunedThrough &&
                base.snapshotSequence <= clientSnapshot.appliedSequence,
            );

          if (matchingBase !== undefined) {
            // B-1: Replay from verified base snapshot >= prunedThroughSequence up to appliedSequence.
            const deltaEvents = yield* Stream.runCollect(
              eventStore.readAgentEvents({
                threadId: mainThreadId,
                afterSequence: matchingBase.snapshotSequence,
                throughSequence: clientSnapshot.appliedSequence,
              }),
            ).pipe(
              Effect.mapError(
                (cause) =>
                  new InlineQuestionSnapshotReadError({
                    mainThreadId,
                    operation: "replayFromBaseSnapshot",
                    cause,
                  }),
              ),
            );
            let acc = matchingBase.projection;
            for (const stored of deltaEvents) {
              acc = ProjectionStore.applyToProjection(acc, stored.event);
            }
            frozenProjection = acc;
          } else {
            // B-2: Only replay from emptyProjection when the thread's `thread.created` event is
            // strictly above `prunedThrough`, proving zero events of this thread were pruned.
            const earliest = yield* Stream.runCollect(
              eventStore.readAgentEvents({
                threadId: mainThreadId,
                limit: 1,
              }),
            ).pipe(
              Effect.mapError(
                (cause) =>
                  new InlineQuestionSnapshotReadError({
                    mainThreadId,
                    operation: "readEarliestThreadEvent",
                    cause,
                  }),
              ),
            );
            const firstStored = earliest[0];
            if (
              firstStored === undefined ||
              firstStored.event.type !== "thread.created" ||
              firstStored.sequence <= prunedThrough ||
              firstStored.sequence > clientSnapshot.appliedSequence
            ) {
              // Case C: fail closed rather than silently falling back to a newer or incomplete state.
              return yield* new InlineQuestionSnapshotUnrecoverableError({
                mainThreadId,
                reason: "pruned_without_base_snapshot",
              });
            }

            const allEvents = yield* Stream.runCollect(
              eventStore.readAgentEvents({
                threadId: mainThreadId,
                throughSequence: clientSnapshot.appliedSequence,
              }),
            ).pipe(
              Effect.mapError(
                (cause) =>
                  new InlineQuestionSnapshotReadError({
                    mainThreadId,
                    operation: "replayUnprunedThread",
                    cause,
                  }),
              ),
            );
            let acc = ProjectionStore.emptyProjection(firstStored.event);
            for (const stored of allEvents) {
              if (stored.sequence === firstStored.sequence) continue;
              acc = ProjectionStore.applyToProjection(acc, stored.event);
            }
            frozenProjection = acc;
          }
        }
      }

      // Restore inherited parent history for Fork threads (mandatory on replay and direct capture).
      // F23: Cache the current projection only AFTER replay-base selection finishes so it can
      // never evict the only usable base snapshot from the bounded 3-entry per-thread ring.
      yield* pushBaseSnapshot(mainThreadId, {
        eventLogId: eventStore.eventLogId,
        snapshotSequence,
        projection: currentProjection,
      });

      const inherited = yield* loadVerifiedInheritedItems(mainThreadId, frozenProjection.thread);
      const frozenTextById = collectTextById(frozenProjection);
      const liveTextById = collectTextById(currentProjection);

      // Locate source message in frozen local projection or inherited Fork history.
      const localSource = frozenTextById.get(clientSnapshot.sourceMessageId);
      const inheritedSource =
        localSource === undefined
          ? inherited.find(
              (item) =>
                item.messageId === clientSnapshot.sourceMessageId ||
                item.id === (clientSnapshot.sourceMessageId as string),
            )
          : undefined;
      if (localSource === undefined && inheritedSource === undefined) {
        return yield* new InlineQuestionSnapshotUnrecoverableError({
          mainThreadId,
          reason: "source_message_missing",
        });
      }

      const frozenRawText = localSource?.text ?? inheritedSource!.text;
      const sourceStreaming = localSource?.streaming ?? false;
      const liveSourceText = liveTextById.get(clientSnapshot.sourceMessageId)?.text;

      // Dual-offset isolation: slice strictly with raw Markdown `sourceRawTextEndOffset`, never rendered anchor offsets.
      const clampedRawOffset = Math.min(
        clientSnapshot.sourceRawTextEndOffset,
        frozenRawText.length,
      );
      const croppedSourceText =
        clampedRawOffset < frozenRawText.length
          ? frozenRawText.slice(0, clampedRawOffset)
          : frozenRawText;
      const snapshotSourceText =
        clampedRawOffset < frozenRawText.length ||
        sourceStreaming ||
        (liveSourceText !== undefined && liveSourceText !== croppedSourceText)
          ? croppedSourceText
          : null;

      // Capture any streaming items or items whose frozen text differs from the live projection.
      const streamingItemsRecord: Record<
        string,
        InlineQuestionStore.InlineQuestionStreamingItemSnapshot
      > = {};
      for (const item of frozenProjection.turnItems) {
        if (!isUserOrAssistantTurnItem(item)) continue;
        const liveEntry = liveTextById.get(item.id);
        let itemText = item.text;
        let itemOffset = item.text.length;
        if (
          clientSnapshot.activeStream !== undefined &&
          clientSnapshot.activeStream.itemId === item.id
        ) {
          itemOffset = Math.min(clientSnapshot.activeStream.rawTextEndOffset, item.text.length);
          itemText = item.text.slice(0, itemOffset);
        }
        const isStreaming = item.type === "assistant_message" ? item.streaming : false;
        if (
          isStreaming ||
          itemOffset < item.text.length ||
          (liveEntry !== undefined && liveEntry.text !== itemText)
        ) {
          streamingItemsRecord[item.id] = {
            rawText: itemText,
            rawTextOffset: itemOffset,
          };
        }
      }
      const snapshotStreamingItems =
        Object.keys(streamingItemsRecord).length > 0 ? streamingItemsRecord : null;

      const activeRuns = frozenProjection.runs.filter((run) => run.status !== "rolled_back");
      const latestRun = activeRuns.reduce<
        OrchestrationV2ThreadProjection["runs"][number] | undefined
      >(
        (best, candidate) =>
          best === undefined || candidate.ordinal > best.ordinal ? candidate : best,
        undefined,
      );
      const snapshotMainRunOrdinal = latestRun?.ordinal ?? 0;
      const snapshotMainRunId = latestRun?.id ?? null;
      const snapshotMainItemOrdinal = frozenProjection.turnItems.reduce(
        (max, item) => (item.ordinal > max ? item.ordinal : max),
        0,
      );

      // F2: Capture native-fork eligibility strictly from the send-time frozen projection.
      // Any unfinished run at send time forces `portable_context` even if that run finishes before dequeue.
      const hasUnfinishedFrozenRun = activeRuns.some(
        (run) => run.status === "queued" || run.status === "starting" || run.status === "running",
      );
      let snapshotNativeForkTurnId: ProviderTurnId | null = null;
      if (
        latestRun !== undefined &&
        !hasUnfinishedFrozenRun &&
        (latestRun.status === "completed" || latestRun.status === "waiting") &&
        snapshotSourceText === null &&
        snapshotStreamingItems === null
      ) {
        const providerInstanceId = frozenProjection.thread.modelSelection.instanceId;
        const matchingAttemptIds = new Set(
          frozenProjection.attempts
            .filter(
              (attempt) =>
                attempt.runId === latestRun.id && attempt.providerInstanceId === providerInstanceId,
            )
            .map((attempt) => attempt.id),
        );
        const boundaryTurn = frozenProjection.providerTurns
          .filter(
            (turn) =>
              turn.runAttemptId !== null &&
              matchingAttemptIds.has(turn.runAttemptId) &&
              turn.nativeTurnRef?.nativeId != null,
          )
          .at(-1);
        snapshotNativeForkTurnId = boundaryTurn?.id ?? null;
      }

      // Update the ring buffer with the current snapshot so subsequent in-flight asks have a fresh base.
      if (!replayed) {
        yield* pushBaseSnapshot(mainThreadId, {
          eventLogId: eventStore.eventLogId,
          snapshotSequence,
          projection: currentProjection,
        });
      }

      const { messages: frozenMessages, legacyMessageIds } = buildFrozenMessagesFromProjection({
        inherited,
        projection: frozenProjection,
        maxRunOrdinal: snapshotMainRunOrdinal,
        maxItemOrdinal: snapshotMainItemOrdinal,
        sourceMessageId: clientSnapshot.sourceMessageId,
        sourceTextOverride: snapshotSourceText,
        streamingOverrides: snapshotStreamingItems,
      });

      return {
        frozenFields: {
          snapshotEventLogId: clientSnapshot.eventLogId ?? eventStore.eventLogId,
          snapshotEventSequence: clientSnapshot.appliedSequence,
          snapshotMainRunOrdinal,
          snapshotMainRunId,
          snapshotNativeForkTurnId,
          snapshotMainItemOrdinal,
          snapshotSourceMessageId: clientSnapshot.sourceMessageId,
          snapshotSourceDeltaSeq: clientSnapshot.sourceDeltaSeq ?? null,
          snapshotSourceRawOffset: clampedRawOffset,
          snapshotSourceText,
          snapshotStreamingItems,
          snapshotLegacyMessageIds: legacyMessageIds,
        },
        providerInstanceId: frozenProjection.thread.modelSelection.instanceId,
        modelSelection: frozenProjection.thread.modelSelection,
        frozenMessages,
      };
    });

  const reconstructFrozenMessages: InlineQuestionSnapshot["Service"]["reconstructFrozenMessages"] =
    Effect.fn("InlineQuestionSnapshot.reconstructFrozenMessages")(function* ({
      mainThreadId,
      entryId,
    }) {
      const entry = yield* store.getEntry({ mainThreadId, entryId }).pipe(
        Effect.catchTags({
          InlineQuestionEntryNotFoundError: () => Effect.succeed(null),
        }),
        Effect.mapError(
          (cause) =>
            new InlineQuestionSnapshotReadError({
              mainThreadId,
              operation: "reconstructFrozenMessages.getEntry",
              cause,
            }),
        ),
      );
      if (entry === null) {
        return {
          status: "snapshot_unavailable" as const,
          missingDescription: "The inline question entry could not be found.",
        };
      }
      if (entry.snapshotInvalidatedAt !== null) {
        return {
          status: "snapshot_unavailable" as const,
          missingDescription:
            "The main thread was rolled back past the version frozen when this inline question was sent.",
        };
      }

      const currentSnapshot = yield* projections.getThreadSnapshot(mainThreadId).pipe(
        Effect.catchTags({
          ProjectionStoreThreadNotFoundError: () => Effect.succeed(null),
        }),
        Effect.mapError(
          (cause) =>
            new InlineQuestionSnapshotReadError({
              mainThreadId,
              operation: "reconstructFrozenMessages.getThreadSnapshot",
              cause,
            }),
        ),
      );
      if (currentSnapshot === null) {
        return {
          status: "snapshot_unavailable" as const,
          missingDescription: "The main thread is no longer available.",
        };
      }

      const inherited = yield* loadVerifiedInheritedItems(
        mainThreadId,
        currentSnapshot.projection.thread,
      ).pipe(
        Effect.catchTags({
          InlineQuestionSnapshotUnrecoverableError: () => Effect.succeed(null),
        }),
      );
      if (inherited === null) {
        return {
          status: "snapshot_unavailable" as const,
          missingDescription:
            "The parent history inherited by this forked thread is no longer available.",
        };
      }

      const { messages } = buildFrozenMessagesFromProjection({
        inherited,
        projection: currentSnapshot.projection,
        maxRunOrdinal: entry.snapshotMainRunOrdinal,
        maxItemOrdinal: entry.snapshotMainItemOrdinal,
        sourceMessageId: entry.snapshotSourceMessageId,
        sourceTextOverride: entry.snapshotSourceText,
        streamingOverrides: entry.snapshotStreamingItems,
        allowedLegacyMessageIds:
          entry.snapshotLegacyMessageIds === null
            ? null
            : new Set<string>(entry.snapshotLegacyMessageIds),
      });

      const hasSource = messages.some(
        (msg) =>
          msg.messageId === entry.snapshotSourceMessageId ||
          msg.itemId === (entry.snapshotSourceMessageId as string),
      );
      if (!hasSource) {
        return {
          status: "snapshot_unavailable" as const,
          missingDescription:
            "The source message referenced by this inline question is missing from the main thread.",
        };
      }

      return { status: "ok" as const, messages };
    });

  const queryFrozenHistory: InlineQuestionSnapshot["Service"]["queryFrozenHistory"] = Effect.fn(
    "InlineQuestionSnapshot.queryFrozenHistory",
  )(function* ({ mainThreadId, entryId, query }) {
    const reconstructed = yield* reconstructFrozenMessages({ mainThreadId, entryId });
    if (reconstructed.status === "snapshot_unavailable") {
      return reconstructed;
    }

    const { messages } = reconstructed;
    if (query.mode === "search") {
      const needle = query.query.trim().toLowerCase();
      const limit = query.limit ?? DEFAULT_SEARCH_LIMIT;
      const offset = parseCursorOffset(query.cursor);
      const matched = messages.filter((msg) => msg.text.toLowerCase().includes(needle));
      const slice = matched.slice(offset, offset + limit);
      const matches: InlineQuestionHistorySnippet[] = slice.map((msg) => {
        const { excerpt, truncated } = makeExcerpt(msg.text, query.query);
        return {
          itemId: msg.itemId,
          turnOrdinal: NonNegativeInt.make(msg.turnOrdinal),
          role: msg.role,
          source: msg.source,
          excerpt,
          totalChars: NonNegativeInt.make(msg.text.length),
          truncated,
        };
      });
      const nextCursor =
        offset + slice.length < matched.length ? String(offset + slice.length) : null;
      return {
        status: "ok" as const,
        mode: "search" as const,
        matches,
        nextCursor,
        totalMatches: NonNegativeInt.make(matched.length),
      };
    }

    if (query.mode === "turns") {
      const limit = query.limit ?? DEFAULT_TURNS_LIMIT;
      const offset = parseCursorOffset(query.cursor);
      const maxTurn = messages.reduce((max, msg) => Math.max(max, msg.turnOrdinal), 0);
      const filtered = messages.filter(
        (msg) =>
          msg.turnOrdinal >= query.fromTurn &&
          (query.toTurn === undefined || msg.turnOrdinal <= query.toTurn),
      );
      const slice = filtered.slice(offset, offset + limit);
      const items: InlineQuestionHistorySnippet[] = slice.map((msg) => {
        const { excerpt, truncated } = makeExcerpt(msg.text);
        return {
          itemId: msg.itemId,
          turnOrdinal: NonNegativeInt.make(msg.turnOrdinal),
          role: msg.role,
          source: msg.source,
          excerpt,
          totalChars: NonNegativeInt.make(msg.text.length),
          truncated,
        };
      });
      const nextCursor =
        offset + slice.length < filtered.length ? String(offset + slice.length) : null;
      return {
        status: "ok" as const,
        mode: "turns" as const,
        items,
        nextCursor,
        totalTurns: NonNegativeInt.make(maxTurn),
      };
    }

    // mode === "item"
    const target = messages.find(
      (msg) =>
        msg.itemId === query.itemId || (msg.messageId !== null && msg.messageId === query.itemId),
    );
    if (target === undefined) {
      return {
        status: "snapshot_unavailable" as const,
        missingDescription: `Item ${query.itemId} is outside this inline question's frozen snapshot.`,
      };
    }
    const textOffset = Math.min(query.textOffset ?? 0, target.text.length);
    const maxChars = query.maxChars ?? DEFAULT_ITEM_MAX_CHARS;
    const text = target.text.slice(textOffset, textOffset + maxChars);
    return {
      status: "ok" as const,
      mode: "item" as const,
      itemId: target.itemId,
      turnOrdinal: NonNegativeInt.make(target.turnOrdinal),
      role: target.role,
      source: target.source,
      textOffset: NonNegativeInt.make(textOffset),
      text,
      totalChars: NonNegativeInt.make(target.text.length),
      hasMore: textOffset + text.length < target.text.length,
    };
  });

  return InlineQuestionSnapshot.of({
    recordBaseSnapshot,
    evictThread,
    captureFrozenSnapshot,
    reconstructFrozenMessages,
    queryFrozenHistory,
  });
});

export const layer: Layer.Layer<
  InlineQuestionSnapshot,
  never,
  | ProjectionStore.ProjectionStoreV2
  | OrchestrationEventStore.OrchestrationEventStore
  | InlineQuestionStore.InlineQuestionStore
> = Layer.effect(InlineQuestionSnapshot, make);
