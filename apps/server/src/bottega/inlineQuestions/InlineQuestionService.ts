/**
 * [INPUT]: `InlineQuestionStore`, `InlineQuestionSnapshot`, `InlineQuestionRunner`, `InlineQuestionQueue`, `driverReadiness`, `ProjectionStoreV2`, `ProviderAdapterRegistryV2`, optional `OrchestratorV2`, and optional `ThreadManagementService`.
 * [OUTPUT]: Effect service `InlineQuestionService` and `layer` implementing all 11 RPC operations, process-level `streamVersion` + per-thread ring-buffered streaming subscriptions (`resync_required`, `question.updated`, `entry.status`, `entry.delta`, `question.deleted`), startup recovery, and main-thread lifecycle reactions (delete, archive, rollback, base-snapshot warming).
 * [POS]: Top-level domain facade for Bottega Inline Questions shared by WebSocket handlers and server lifecycle hooks.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable-next-line effecttsgo/node-builtin-import -- Generates a unique process-level `streamVersion` and IDs.
import * as NodeCrypto from "node:crypto";

import {
  IsoDateTime,
  NonBlankString,
  NonNegativeInt,
  type ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorSummary,
  type InlineQuestionAskInput,
  type InlineQuestionAskResult,
  type InlineQuestionCancelInput,
  type InlineQuestionCancelResult,
  type InlineQuestionDeleteInput,
  type InlineQuestionDeleteResult,
  InlineQuestionEntryId,
  type InlineQuestionEntryView,
  type InlineQuestionGetDetailInput,
  type InlineQuestionGetDetailResult,
  type InlineQuestionGetDriverReadinessInput,
  type InlineQuestionGetDriverReadinessResult,
  InlineQuestionId,
  type InlineQuestionListSummaryInput,
  type InlineQuestionListSummaryResult,
  type InlineQuestionMarkReadInput,
  type InlineQuestionMarkReadResult,
  type InlineQuestionPromoteToSideChatInput,
  type InlineQuestionPromoteToSideChatResult,
  type InlineQuestionRetryInput,
  type InlineQuestionRetryResult,
  InlineQuestionRpcError,
  type InlineQuestionSetResolvedInput,
  type InlineQuestionSetResolvedResult,
  type InlineQuestionStreamEvent,
  type InlineQuestionSubscribeInput,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../../config.ts";
import * as Orchestrator from "../../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import {
  type InlineQuestionRuntimeEnv,
  resolveInlineQuestionDriverReadinessEffect,
} from "./driverReadiness.ts";
import { makeInlineQuestionQueue } from "./InlineQuestionQueue.ts";
import * as InlineQuestionRunner from "./InlineQuestionRunner.ts";
import * as InlineQuestionSnapshot from "./InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const RING_BUFFER_CAPACITY = 256;

type SequencedInlineQuestionStreamEvent = Exclude<
  InlineQuestionStreamEvent,
  { readonly type: "resync_required" }
>;

interface ThreadStreamChannel {
  readonly headSeq: number;
  readonly buffer: Array<SequencedInlineQuestionStreamEvent>;
  /** Full live assistant text per streaming entry, atomically aligned with `headSeq` (F5). */
  readonly liveTextByEntryId: ReadonlyMap<InlineQuestionEntryId, string>;
}

const isSnapshotUnrecoverableError = Schema.is(
  InlineQuestionSnapshot.InlineQuestionSnapshotUnrecoverableError,
);
const isQuestionNotFoundError = Schema.is(InlineQuestionStore.InlineQuestionNotFoundError);
const isEntryNotFoundError = Schema.is(InlineQuestionStore.InlineQuestionEntryNotFoundError);
const isRpcError = Schema.is(InlineQuestionRpcError);

function toEntryView(
  entry: InlineQuestionStore.InlineQuestionEntryRecord,
): InlineQuestionEntryView {
  return {
    id: entry.id,
    questionId: entry.questionId,
    queueOrder: NonNegativeInt.make(entry.queueOrder),
    userText: entry.userText,
    assistantText: entry.assistantText,
    status: entry.status,
    executionPath: entry.executionPath,
    snapshotEventSequence: NonNegativeInt.make(entry.snapshotEventSequence),
    snapshotMainRunOrdinal: NonNegativeInt.make(entry.snapshotMainRunOrdinal),
    snapshotPriorEntryIds: [...entry.snapshotPriorEntryIds],
    snapshotInvalidatedAt: entry.snapshotInvalidatedAt,
    omittedContextNotice: entry.omittedContextNotice,
    errorCode: entry.errorCode,
    errorMessage: entry.errorMessage,
    readAt: entry.readAt,
    createdAt: entry.createdAt,
    startedAt: entry.startedAt,
    completedAt: entry.completedAt,
  };
}

function buildAnchorSummary(
  question: InlineQuestionStore.InlineQuestionRecord,
  entries: ReadonlyArray<InlineQuestionStore.InlineQuestionEntryRecord>,
): InlineQuestionAnchorSummary {
  let completedCount = 0;
  let activeGeneratingCount = 0;
  for (const entry of entries) {
    if (entry.status === "completed") completedCount += 1;
    if (entry.status === "queued" || entry.status === "running" || entry.status === "streaming") {
      activeGeneratingCount += 1;
    }
  }
  return {
    id: question.id,
    messageId: question.messageId,
    turnOrdinal: NonNegativeInt.make(question.turnOrdinal),
    anchorText: NonBlankString.make(question.anchorText),
    anchorStart: NonNegativeInt.make(question.anchorStart),
    anchorEnd: NonNegativeInt.make(question.anchorEnd),
    anchorPrefix: question.anchorPrefix,
    anchorSuffix: question.anchorSuffix,
    anchorState: question.anchorState,
    totalCount: NonNegativeInt.make(entries.length),
    completedCount: NonNegativeInt.make(completedCount),
    unreadCount: NonNegativeInt.make(question.unreadCount),
    activeGeneratingCount: NonNegativeInt.make(activeGeneratingCount),
    resolvedAt: question.resolvedAt,
  };
}

function formatPromoteSideChatSeedDraft(
  question: InlineQuestionStore.InlineQuestionRecord,
  entries: ReadonlyArray<InlineQuestionStore.InlineQuestionEntryRecord>,
): string {
  const lines: string[] = [];
  lines.push(`> ${question.anchorText.replaceAll("\n", "\n> ")}`);
  const relevant = entries.filter(
    (entry) => entry.status === "completed" || entry.assistantText.trim().length > 0,
  );
  if (relevant.length > 0) {
    lines.push("");
    for (const entry of relevant) {
      lines.push(`**Q:** ${entry.userText}`);
      if (entry.assistantText.trim().length > 0) {
        lines.push(`**A:** ${entry.assistantText.trim()}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trim();
}

function mapToRpcError(fallbackMessage: string) {
  return (error: unknown): InlineQuestionRpcError => {
    if (isRpcError(error)) return error;
    if (isSnapshotUnrecoverableError(error)) {
      return new InlineQuestionRpcError({
        code: "snapshot_unrecoverable",
        message: error.message,
        missingDescription: error.message,
      });
    }
    if (isQuestionNotFoundError(error)) {
      return new InlineQuestionRpcError({
        code: "question_not_found",
        message: error.message,
      });
    }
    if (isEntryNotFoundError(error)) {
      return new InlineQuestionRpcError({
        code: "entry_not_found",
        message: error.message,
      });
    }
    const message =
      error !== null &&
      typeof error === "object" &&
      "message" in error &&
      typeof (error as { readonly message: unknown }).message === "string"
        ? (error as { readonly message: string }).message
        : fallbackMessage;
    return new InlineQuestionRpcError({
      code: "internal_error",
      message,
    });
  };
}

export class InlineQuestionService extends Context.Service<
  InlineQuestionService,
  {
    readonly streamVersion: typeof TrimmedNonEmptyString.Type;
    readonly getDriverReadiness: (
      input: InlineQuestionGetDriverReadinessInput,
    ) => Effect.Effect<InlineQuestionGetDriverReadinessResult, InlineQuestionRpcError>;
    readonly listSummary: (
      input: InlineQuestionListSummaryInput,
    ) => Effect.Effect<InlineQuestionListSummaryResult, InlineQuestionRpcError>;
    readonly getDetail: (
      input: InlineQuestionGetDetailInput,
    ) => Effect.Effect<InlineQuestionGetDetailResult, InlineQuestionRpcError>;
    readonly ask: (
      input: InlineQuestionAskInput,
    ) => Effect.Effect<InlineQuestionAskResult, InlineQuestionRpcError>;
    readonly cancel: (
      input: InlineQuestionCancelInput,
    ) => Effect.Effect<InlineQuestionCancelResult, InlineQuestionRpcError>;
    readonly retry: (
      input: InlineQuestionRetryInput,
    ) => Effect.Effect<InlineQuestionRetryResult, InlineQuestionRpcError>;
    readonly markRead: (
      input: InlineQuestionMarkReadInput,
    ) => Effect.Effect<InlineQuestionMarkReadResult, InlineQuestionRpcError>;
    readonly setResolved: (
      input: InlineQuestionSetResolvedInput,
    ) => Effect.Effect<InlineQuestionSetResolvedResult, InlineQuestionRpcError>;
    readonly delete: (
      input: InlineQuestionDeleteInput,
    ) => Effect.Effect<InlineQuestionDeleteResult, InlineQuestionRpcError>;
    readonly promoteToSideChat: (
      input: InlineQuestionPromoteToSideChatInput,
    ) => Effect.Effect<InlineQuestionPromoteToSideChatResult, InlineQuestionRpcError>;
    readonly subscribe: (
      input: InlineQuestionSubscribeInput,
    ) => Stream.Stream<InlineQuestionStreamEvent, InlineQuestionRpcError>;
  }
>()("bottega/bottega/inlineQuestions/InlineQuestionService") {}

const make = Effect.gen(function* () {
  const store = yield* InlineQuestionStore.InlineQuestionStore;
  const snapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;
  const runner = yield* InlineQuestionRunner.InlineQuestionRunner;
  const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
  const adapterRegistry = yield* ProviderAdapterRegistry.ProviderAdapterRegistryV2;
  const orchestratorOpt = yield* Effect.serviceOption(Orchestrator.OrchestratorV2);
  const threadsOpt = yield* Effect.serviceOption(ThreadManagementService.ThreadManagementService);
  const runtimeEnv: InlineQuestionRuntimeEnv = {
    serverConfig: yield* Effect.serviceOption(ServerConfig.ServerConfig),
    fileSystem: yield* Effect.serviceOption(FileSystem.FileSystem),
    path: yield* Effect.serviceOption(Path.Path),
    digest: yield* Effect.serviceOption(Digest.Digest),
  };

  const streamVersion = TrimmedNonEmptyString.make(NodeCrypto.randomUUID());
  const channelsRef = yield* Ref.make(new Map<ThreadId, ThreadStreamChannel>());
  // F22: Track invalidation sequences for deleted threads in memory without recreating DB cursor rows.
  const MAX_DELETED_THREAD_TOMBSTONES = 256;
  const deletedThreadSeqsRef = yield* Ref.make(new Map<ThreadId, number>());
  const eventPubSub = yield* PubSub.unbounded<InlineQuestionStreamEvent>();

  const nowIso = (): Effect.Effect<IsoDateTime> =>
    DateTime.now.pipe(Effect.map((now) => IsoDateTime.make(DateTime.formatIso(now))));

  const ensureThreadChannel = Effect.fn("InlineQuestionService.ensureThreadChannel")(function* (
    mainThreadId: ThreadId,
  ): Effect.fn.Return<ThreadStreamChannel> {
    const existing = (yield* Ref.get(channelsRef)).get(mainThreadId);
    if (existing !== undefined) return existing;
    const summary = yield* store
      .listSummaryForThread({ mainThreadId, streamVersion })
      .pipe(Effect.orElseSucceed(() => undefined));
    const seededHead = summary?.summarySeq ?? 0;
    return yield* Ref.modify(channelsRef, (channels) => {
      const current = channels.get(mainThreadId);
      if (current !== undefined) return [current, channels] as const;
      const created: ThreadStreamChannel = {
        headSeq: seededHead,
        buffer: [],
        liveTextByEntryId: new Map(),
      };
      channels.set(mainThreadId, created);
      return [created, channels] as const;
    });
  });

  const allocateSeq = Effect.fn("InlineQuestionService.allocateSeq")(function* (
    mainThreadId: ThreadId,
    durable: boolean,
  ): Effect.fn.Return<typeof NonNegativeInt.Type> {
    yield* ensureThreadChannel(mainThreadId);
    let persistedSeq = 0;
    if (durable) {
      const ts = yield* nowIso();
      persistedSeq = yield* store
        .advanceThreadEventSeq({ mainThreadId, now: ts })
        .pipe(Effect.orElseSucceed(() => 0));
    }
    const next = yield* Ref.modify(channelsRef, (channels) => {
      const current = channels.get(mainThreadId) ?? {
        headSeq: 0,
        buffer: [],
        liveTextByEntryId: new Map(),
      };
      const seq = Math.max(current.headSeq + 1, persistedSeq);
      const updated: ThreadStreamChannel = { ...current, headSeq: seq };
      channels.set(mainThreadId, updated);
      return [seq, channels] as const;
    });
    return NonNegativeInt.make(next);
  });

  const publishSequencedEvent = Effect.fn("InlineQuestionService.publishSequencedEvent")(function* (
    mainThreadId: ThreadId,
    durable: boolean,
    buildEvent: (seq: typeof NonNegativeInt.Type) => SequencedInlineQuestionStreamEvent,
    liveTextUpdate?: { readonly entryId: InlineQuestionEntryId; readonly text: string | null },
  ): Effect.fn.Return<typeof NonNegativeInt.Type> {
    const seq = yield* allocateSeq(mainThreadId, durable);
    const event = buildEvent(seq);
    yield* Ref.update(channelsRef, (channels) => {
      const current = channels.get(mainThreadId) ?? {
        headSeq: seq,
        buffer: [],
        liveTextByEntryId: new Map(),
      };
      const nextBuffer = [...current.buffer, event];
      if (nextBuffer.length > RING_BUFFER_CAPACITY) {
        nextBuffer.splice(0, nextBuffer.length - RING_BUFFER_CAPACITY);
      }
      let nextLiveText = current.liveTextByEntryId;
      if (liveTextUpdate !== undefined) {
        const mutable = new Map(current.liveTextByEntryId);
        if (liveTextUpdate.text === null) {
          mutable.delete(liveTextUpdate.entryId);
        } else {
          mutable.set(liveTextUpdate.entryId, liveTextUpdate.text);
        }
        nextLiveText = mutable;
      }
      channels.set(mainThreadId, {
        headSeq: Math.max(current.headSeq, seq),
        buffer: nextBuffer,
        liveTextByEntryId: nextLiveText,
      });
      return channels;
    });
    yield* PubSub.publish(eventPubSub, event);
    return seq;
  });

  const publishResyncRequired = Effect.fn("InlineQuestionService.publishResyncRequired")(function* (
    mainThreadId: ThreadId,
  ): Effect.fn.Return<void> {
    // F7: Advance the durable cursor when invalidating/dropping replay history so disconnected
    // clients reconnecting at the old `headSeq` always observe a gap and receive `resync_required`.
    const headSeq = yield* allocateSeq(mainThreadId, true);
    yield* Ref.update(channelsRef, (channels) => {
      const current = channels.get(mainThreadId);
      channels.set(mainThreadId, {
        headSeq: Math.max(current?.headSeq ?? 0, headSeq),
        buffer: [],
        liveTextByEntryId: current?.liveTextByEntryId ?? new Map(),
      });
      return channels;
    });
    yield* PubSub.publish(eventPubSub, {
      type: "resync_required",
      threadId: mainThreadId,
      streamVersion,
      headSeq,
    });
  });

  const loadTurnAndQuestionSummary = Effect.fn("InlineQuestionService.loadTurnAndQuestionSummary")(
    function* (mainThreadId: ThreadId, questionId: InlineQuestionId) {
      const summary = yield* store
        .listSummaryForThread({ mainThreadId, streamVersion })
        .pipe(Effect.orElseSucceed(() => null));
      if (summary === null) return null;
      const question = summary.questions.find((q) => q.id === questionId);
      if (question === undefined) return null;
      // F13: Match composite `(turnOrdinal, messageId)` identity matching InlineQuestionStore grouping.
      const turn = summary.turns.find(
        (t) => t.turnOrdinal === question.turnOrdinal && t.messageId === question.messageId,
      );
      if (turn === undefined) return null;
      return { question, turn };
    },
  );

  const publishQuestionUpdated = Effect.fn("InlineQuestionService.publishQuestionUpdated")(
    function* (
      mainThreadId: ThreadId,
      questionId: InlineQuestionId,
      durable: boolean,
    ): Effect.fn.Return<typeof NonNegativeInt.Type> {
      const pair = yield* loadTurnAndQuestionSummary(mainThreadId, questionId);
      if (pair === null) {
        return yield* allocateSeq(mainThreadId, durable);
      }
      return yield* publishSequencedEvent(mainThreadId, durable, (seq) => ({
        type: "question.updated",
        threadId: mainThreadId,
        streamVersion,
        seq,
        question: pair.question,
        turn: pair.turn,
      }));
    },
  );

  const onRunnerStatus = Effect.fn("InlineQuestionService.onRunnerStatus")(function* (
    event: Parameters<InlineQuestionRunner.InlineQuestionRunnerCallbacks["onStatus"]>[0],
  ) {
    const durable =
      event.status === "completed" || event.status === "failed" || event.status === "cancelled";
    yield* publishSequencedEvent(
      event.mainThreadId,
      durable,
      (seq) => ({
        type: "entry.status",
        threadId: event.mainThreadId,
        questionId: event.questionId,
        entryId: event.entryId,
        streamVersion,
        seq,
        status: event.status,
        ...(event.errorCode === undefined ? {} : { errorCode: event.errorCode }),
        ...(event.errorMessage === undefined ? {} : { errorMessage: event.errorMessage }),
        ...(event.omittedContextNotice === undefined
          ? {}
          : { omittedContextNotice: event.omittedContextNotice }),
      }),
      durable ? { entryId: event.entryId, text: null } : undefined,
    );
    yield* publishQuestionUpdated(event.mainThreadId, event.questionId, false);
  });

  const runnerCallbacks: InlineQuestionRunner.InlineQuestionRunnerCallbacks = {
    onStatus: onRunnerStatus,
    onDelta: (event) =>
      publishSequencedEvent(
        event.mainThreadId,
        false,
        (seq) => ({
          type: "entry.delta",
          threadId: event.mainThreadId,
          questionId: event.questionId,
          entryId: event.entryId,
          streamVersion,
          seq,
          textOffset: NonNegativeInt.make(event.textOffset),
          delta: event.delta,
        }),
        { entryId: event.entryId, text: event.fullText },
      ).pipe(Effect.asVoid),
  };

  const queue = yield* makeInlineQuestionQueue({
    runEntry: ({ mainThreadId, entryId }) =>
      runner.runEntry({ mainThreadId, entryId, callbacks: runnerCallbacks }),
  });

  // Startup recovery: mark interrupted running/streaming entries as `failed(server_restarted)`
  // and re-enqueue all persisted `queued` entries in queue order.
  const startupNow = yield* nowIso();
  const recovered = yield* store.recoverInFlightOnStartup(startupNow).pipe(
    Effect.orElseSucceed(() => ({
      failedEntryIds: [],
      requeuedEntryIds: [],
      requeuedEntries: [],
    })),
  );
  for (const item of recovered.requeuedEntries) {
    yield* queue.enqueue(item);
  }

  // Subscribe to orchestration domain events for thread delete, archive, rollback, and base-snapshot capture.
  const handleDomainEvent = Effect.fn("InlineQuestionService.handleDomainEvent")(function* (
    event: OrchestrationV2DomainEvent,
  ) {
    switch (event.type) {
      case "thread.deleted": {
        yield* queue.cancelAllForThread(event.threadId);
        yield* snapshot.evictThread(event.threadId);
        // F22: Capture prior sequence before deleting DB rows, then record an in-memory tombstone
        // without recreating a reset DB cursor row so reconnecting clients still get `resync_required`.
        const prevChannel = (yield* Ref.get(channelsRef)).get(event.threadId);
        const prevSummary =
          prevChannel === undefined
            ? yield* store
                .listSummaryForThread({ mainThreadId: event.threadId, streamVersion })
                .pipe(Effect.orElseSucceed(() => undefined))
            : undefined;
        const prevHead = prevChannel?.headSeq ?? prevSummary?.summarySeq ?? 0;
        const invalidationSeq = NonNegativeInt.make(prevHead + 1);
        yield* store.deleteAllForMainThread(event.threadId).pipe(Effect.ignore);
        yield* Ref.update(channelsRef, (channels) => {
          channels.delete(event.threadId);
          return channels;
        });
        yield* Ref.update(deletedThreadSeqsRef, (tombstones) => {
          const next = new Map(tombstones);
          next.delete(event.threadId);
          next.set(event.threadId, invalidationSeq);
          while (next.size > MAX_DELETED_THREAD_TOMBSTONES) {
            const oldestKey = next.keys().next().value;
            if (oldestKey === undefined) break;
            next.delete(oldestKey);
          }
          return next;
        });
        yield* PubSub.publish(eventPubSub, {
          type: "resync_required",
          threadId: event.threadId,
          streamVersion,
          headSeq: invalidationSeq,
        });
        return;
      }
      case "thread.archived": {
        const ts = yield* nowIso();
        // F8: Persist terminal cancelled state for active/queued entries so restarts do not re-run them.
        const cancelled = yield* store
          .cancelActiveEntriesForThread({ mainThreadId: event.threadId, now: ts })
          .pipe(Effect.orElseSucceed(() => ({ cancelledEntries: [] })));
        yield* queue.cancelAllForThread(event.threadId);
        yield* snapshot.evictThread(event.threadId);
        const affectedQuestions = new Set<InlineQuestionId>();
        for (const entry of cancelled.cancelledEntries) {
          affectedQuestions.add(entry.questionId);
          yield* publishSequencedEvent(
            event.threadId,
            true,
            (seq) => ({
              type: "entry.status",
              threadId: event.threadId,
              questionId: entry.questionId,
              entryId: entry.entryId,
              streamVersion,
              seq,
              status: "cancelled",
            }),
            { entryId: entry.entryId, text: null },
          );
        }
        for (const questionId of affectedQuestions) {
          yield* publishQuestionUpdated(event.threadId, questionId, false);
        }
        return;
      }
      case "run.updated": {
        if (event.payload.status === "rolled_back") {
          const ts = yield* nowIso();
          const rolledBackTo = Math.max(0, event.payload.ordinal - 1);
          const invalidated = yield* store
            .markRollbackInvalidated({
              mainThreadId: event.payload.threadId,
              rolledBackToRunOrdinal: rolledBackTo,
              now: ts,
            })
            .pipe(
              Effect.orElseSucceed(() => ({
                invalidatedQuestionIds: [],
                invalidatedEntryIds: [],
              })),
            );
          for (const entryId of invalidated.invalidatedEntryIds) {
            yield* queue.cancelEntry({ mainThreadId: event.payload.threadId, entryId });
          }
          if (
            invalidated.invalidatedQuestionIds.length > 0 ||
            invalidated.invalidatedEntryIds.length > 0
          ) {
            yield* publishResyncRequired(event.payload.threadId);
          }
          return;
        }
        // F17: Only capture background base snapshots on completed runs when event log pruning is active.
        if (event.payload.status === "completed") {
          yield* snapshot
            .recordBaseSnapshot(event.payload.threadId, { onlyWhenPruned: true })
            .pipe(Effect.ignore);
        }
        return;
      }
      default:
        return;
    }
  });

  if (Option.isSome(threadsOpt)) {
    yield* threadsOpt.value.streamDomainEvents.pipe(
      Stream.runForEach((event) => handleDomainEvent(event).pipe(Effect.ignore)),
      Effect.ignore,
      Effect.forkScoped,
    );
  }

  const getDriverReadiness: InlineQuestionService["Service"]["getDriverReadiness"] = Effect.fn(
    "InlineQuestionService.getDriverReadiness",
  )(function* ({ threadId }) {
    const threadOpt = yield* projectionStore.getThread(threadId).pipe(Effect.option);
    if (Option.isNone(threadOpt) || threadOpt.value.deletedAt !== null) {
      return yield* new InlineQuestionRpcError({
        code: "thread_not_found",
        message: `Thread ${threadId} was not found.`,
      });
    }
    const adapterOpt = yield* adapterRegistry
      .get(threadOpt.value.providerInstanceId)
      .pipe(Effect.option);
    const driver = Option.isSome(adapterOpt) ? adapterOpt.value.driver : null;
    const readiness = yield* resolveInlineQuestionDriverReadinessEffect({
      driver,
      providerInstanceId: threadOpt.value.providerInstanceId,
      env: runtimeEnv,
    });
    return {
      driver,
      readiness,
    };
  });

  const listSummary: InlineQuestionService["Service"]["listSummary"] = Effect.fn(
    "InlineQuestionService.listSummary",
  )(function* ({ threadId }) {
    const dbSummary = yield* store
      .listSummaryForThread({ mainThreadId: threadId, streamVersion })
      .pipe(Effect.mapError(mapToRpcError("Failed to list inline questions.")));
    const channel = yield* ensureThreadChannel(threadId);
    const deletedSeq = (yield* Ref.get(deletedThreadSeqsRef)).get(threadId) ?? 0;
    const summarySeq = NonNegativeInt.make(
      Math.max(dbSummary.summarySeq, channel.headSeq, deletedSeq),
    );
    return {
      ...dbSummary,
      streamVersion,
      summarySeq,
    };
  });

  const getDetail: InlineQuestionService["Service"]["getDetail"] = Effect.fn(
    "InlineQuestionService.getDetail",
  )(function* ({ threadId, questionId }) {
    // F5: Capture channel `(headSeq, liveTextByEntryId)` BEFORE reading SQLite so `summarySeq` is
    // never ahead of the returned text; any delta emitted after `channel.headSeq` replays cleanly.
    const channel = yield* ensureThreadChannel(threadId);
    const question = yield* store
      .getQuestion({ mainThreadId: threadId, questionId })
      .pipe(Effect.mapError(mapToRpcError("Failed to load inline question.")));
    if (question.deletedAt !== null || question.invalidatedByRollbackAt !== null) {
      return yield* new InlineQuestionRpcError({
        code: "question_not_found",
        message: `Inline question ${questionId} is no longer available.`,
      });
    }
    const rawEntries = yield* store
      .listEntriesForQuestion({ mainThreadId: threadId, questionId })
      .pipe(Effect.mapError(mapToRpcError("Failed to load inline question entries.")));
    const entries = rawEntries.map((entry) => {
      if (entry.status !== "running" && entry.status !== "streaming") {
        return entry;
      }
      // F5: Always prefer authoritative in-memory liveText when present, even if a provider
      // correction delta shortened or replaced the initially persisted prefix.
      const liveText = channel.liveTextByEntryId.get(entry.id);
      if (liveText === undefined) {
        return entry;
      }
      return {
        ...entry,
        status: "streaming" as const,
        assistantText: liveText,
      };
    });
    const summarySeq = NonNegativeInt.make(channel.headSeq);
    return {
      streamVersion,
      summarySeq,
      question: buildAnchorSummary(question, entries),
      entries: entries.map(toEntryView),
    };
  });

  const ask: InlineQuestionService["Service"]["ask"] = Effect.fn("InlineQuestionService.ask")(
    function* (input) {
      yield* Ref.update(deletedThreadSeqsRef, (tombstones) => {
        if (!tombstones.has(input.threadId)) return tombstones;
        const next = new Map(tombstones);
        next.delete(input.threadId);
        return next;
      });
      const readinessResult = yield* getDriverReadiness({ threadId: input.threadId });
      if (!readinessResult.readiness.supported) {
        return yield* new InlineQuestionRpcError({
          code: "driver_unsupported",
          message:
            readinessResult.readiness.reason ??
            "This provider does not support read-only inline questions yet.",
        });
      }

      const captured = yield* snapshot
        .captureFrozenSnapshot({
          mainThreadId: input.threadId,
          clientSnapshot: input.clientSnapshot,
        })
        .pipe(Effect.mapError(mapToRpcError("Failed to capture send-time snapshot.")));

      const ts = yield* nowIso();
      const entryId = InlineQuestionEntryId.make(`iqe_${NodeCrypto.randomUUID()}`);

      const created =
        input.kind === "first"
          ? yield* store
              .createFirstQuestionAndEntry({
                questionId: InlineQuestionId.make(`iq_${NodeCrypto.randomUUID()}`),
                entryId,
                mainThreadId: input.threadId,
                clientRequestId: input.clientRequestId,
                anchor: input.anchor,
                userText: input.text,
                providerInstanceId: captured.providerInstanceId,
                modelSelection: captured.modelSelection,
                snapshot: captured.frozenFields,
                now: ts,
              })
              .pipe(Effect.mapError(mapToRpcError("Failed to create inline question.")))
          : yield* store
              .createFollowUpEntry({
                entryId,
                mainThreadId: input.threadId,
                questionId: input.questionId,
                clientRequestId: input.clientRequestId,
                userText: input.text,
                visiblePriorEntryIds: input.visiblePriorEntryIds,
                snapshot: captured.frozenFields,
                now: ts,
              })
              .pipe(Effect.mapError(mapToRpcError("Failed to create follow-up inline question.")));

      const entries = yield* store
        .listEntriesForQuestion({
          mainThreadId: input.threadId,
          questionId: created.question.id,
        })
        .pipe(Effect.mapError(mapToRpcError("Failed to load inline question entries.")));
      const anchorSummary = buildAnchorSummary(created.question, entries);

      let seq: typeof NonNegativeInt.Type;
      if (!created.deduplicated) {
        seq = yield* publishQuestionUpdated(input.threadId, created.question.id, true);
        yield* queue.enqueue({ mainThreadId: input.threadId, entryId: created.entry.id });
      } else {
        const channel = yield* ensureThreadChannel(input.threadId);
        seq = NonNegativeInt.make(channel.headSeq);
      }

      return {
        streamVersion,
        seq,
        question: anchorSummary,
        entry: toEntryView(created.entry),
      };
    },
  );

  const cancel: InlineQuestionService["Service"]["cancel"] = Effect.fn(
    "InlineQuestionService.cancel",
  )(function* ({ threadId, entryId }) {
    const existing = yield* store
      .getEntry({ mainThreadId: threadId, entryId })
      .pipe(Effect.mapError(mapToRpcError("Failed to load inline question entry.")));

    if (
      existing.status === "completed" ||
      existing.status === "failed" ||
      existing.status === "cancelled"
    ) {
      const channel = yield* ensureThreadChannel(threadId);
      return {
        streamVersion,
        seq: NonNegativeInt.make(channel.headSeq),
        entry: toEntryView(existing),
      };
    }

    yield* queue.cancelEntry({ mainThreadId: threadId, entryId });

    const afterCancel = yield* store
      .getEntry({ mainThreadId: threadId, entryId })
      .pipe(Effect.mapError(mapToRpcError("Failed to reload inline question entry.")));

    let finalEntry = afterCancel;
    let seq: typeof NonNegativeInt.Type;
    if (
      afterCancel.status !== "cancelled" &&
      afterCancel.status !== "completed" &&
      afterCancel.status !== "failed"
    ) {
      const ts = yield* nowIso();
      finalEntry = yield* store
        .updateEntryState({
          mainThreadId: threadId,
          entryId,
          status: "cancelled",
          now: ts,
        })
        .pipe(Effect.mapError(mapToRpcError("Failed to cancel inline question entry.")));
      seq = yield* publishSequencedEvent(threadId, true, (nextSeq) => ({
        type: "entry.status",
        threadId,
        questionId: finalEntry.questionId,
        entryId: finalEntry.id,
        streamVersion,
        seq: nextSeq,
        status: "cancelled",
      }));
      yield* publishQuestionUpdated(threadId, finalEntry.questionId, false);
    } else {
      const channel = yield* ensureThreadChannel(threadId);
      seq = NonNegativeInt.make(channel.headSeq);
    }

    return {
      streamVersion,
      seq,
      entry: toEntryView(finalEntry),
    };
  });

  const retry: InlineQuestionService["Service"]["retry"] = Effect.fn("InlineQuestionService.retry")(
    function* ({ threadId, entryId }) {
      const existing = yield* store
        .getEntry({ mainThreadId: threadId, entryId })
        .pipe(Effect.mapError(mapToRpcError("Failed to load inline question entry.")));
      const question = yield* store
        .getQuestion({ mainThreadId: threadId, questionId: existing.questionId })
        .pipe(Effect.mapError(mapToRpcError("Failed to load inline question.")));

      if (
        question.deletedAt !== null ||
        question.invalidatedByRollbackAt !== null ||
        existing.snapshotInvalidatedAt !== null
      ) {
        return yield* new InlineQuestionRpcError({
          code: "snapshot_unavailable",
          message:
            "The original main-thread version is no longer available after rollback or deletion.",
          missingDescription:
            "The original main-thread version is no longer available after rollback or deletion.",
        });
      }

      if (
        existing.status === "queued" ||
        existing.status === "running" ||
        existing.status === "streaming" ||
        existing.status === "completed"
      ) {
        const channel = yield* ensureThreadChannel(threadId);
        return {
          streamVersion,
          seq: NonNegativeInt.make(channel.headSeq),
          entry: toEntryView(existing),
        };
      }

      // Verify frozen snapshot can still be reconstructed before re-enqueuing.
      const reconstructed = yield* snapshot
        .reconstructFrozenMessages({ mainThreadId: threadId, entryId })
        .pipe(Effect.mapError(mapToRpcError("Failed to validate frozen snapshot.")));
      if (reconstructed.status === "snapshot_unavailable") {
        return yield* new InlineQuestionRpcError({
          code: "snapshot_unavailable",
          message: reconstructed.missingDescription,
          missingDescription: reconstructed.missingDescription,
        });
      }

      const ts = yield* nowIso();
      const resetEntry = yield* store
        .updateEntryState({
          mainThreadId: threadId,
          entryId,
          status: "queued",
          assistantText: "",
          errorCode: null,
          errorMessage: null,
          now: ts,
        })
        .pipe(Effect.mapError(mapToRpcError("Failed to reset inline question entry for retry.")));

      const seq = yield* publishSequencedEvent(threadId, true, (nextSeq) => ({
        type: "entry.status",
        threadId,
        questionId: resetEntry.questionId,
        entryId: resetEntry.id,
        streamVersion,
        seq: nextSeq,
        status: "queued",
      }));
      yield* publishQuestionUpdated(threadId, resetEntry.questionId, false);
      yield* queue.enqueue({ mainThreadId: threadId, entryId: resetEntry.id });

      return {
        streamVersion,
        seq,
        entry: toEntryView(resetEntry),
      };
    },
  );

  const markRead: InlineQuestionService["Service"]["markRead"] = Effect.fn(
    "InlineQuestionService.markRead",
  )(function* ({ threadId, questionId, upToEntryId }) {
    const ts = yield* nowIso();
    const updated = yield* store
      .markRead({ mainThreadId: threadId, questionId, upToEntryId, now: ts })
      .pipe(Effect.mapError(mapToRpcError("Failed to mark inline question read.")));
    const seq = yield* publishQuestionUpdated(threadId, questionId, true);
    return {
      questionId: updated.id,
      unreadCount: NonNegativeInt.make(updated.unreadCount),
      streamVersion,
      seq,
    };
  });

  const setResolved: InlineQuestionService["Service"]["setResolved"] = Effect.fn(
    "InlineQuestionService.setResolved",
  )(function* ({ threadId, questionId, resolved }) {
    const ts = yield* nowIso();
    const updated = yield* store
      .setResolved({ mainThreadId: threadId, questionId, resolved, now: ts })
      .pipe(Effect.mapError(mapToRpcError("Failed to update inline question resolution state.")));
    const seq = yield* publishQuestionUpdated(threadId, questionId, true);
    return {
      questionId: updated.id,
      resolvedAt: updated.resolvedAt,
      streamVersion,
      seq,
    };
  });

  const deleteQuestion: InlineQuestionService["Service"]["delete"] = Effect.fn(
    "InlineQuestionService.delete",
  )(function* ({ threadId, questionId }) {
    const ts = yield* nowIso();
    const { question, cancelledEntryIds } = yield* store
      .softDeleteQuestion({ mainThreadId: threadId, questionId, now: ts })
      .pipe(Effect.mapError(mapToRpcError("Failed to delete inline question.")));

    for (const entryId of cancelledEntryIds) {
      yield* queue.cancelEntry({ mainThreadId: threadId, entryId });
    }

    const summary = yield* store
      .listSummaryForThread({ mainThreadId: threadId, streamVersion })
      .pipe(Effect.orElseSucceed(() => null));
    // F13: Match composite `(turnOrdinal, messageId)` identity matching InlineQuestionStore grouping.
    const remainingTurn =
      summary?.turns.find(
        (t) => t.turnOrdinal === question.turnOrdinal && t.messageId === question.messageId,
      ) ?? null;

    const seq = yield* publishSequencedEvent(threadId, true, (nextSeq) => ({
      type: "question.deleted",
      threadId,
      questionId,
      streamVersion,
      seq: nextSeq,
      turn: remainingTurn,
    }));

    return {
      questionId,
      deletedAt: question.deletedAt ?? ts,
      streamVersion,
      seq,
    };
  });

  const promoteToSideChat: InlineQuestionService["Service"]["promoteToSideChat"] = Effect.fn(
    "InlineQuestionService.promoteToSideChat",
  )(function* ({ threadId, questionId, targetThreadId, commandId }) {
    if (Option.isNone(orchestratorOpt)) {
      return yield* new InlineQuestionRpcError({
        code: "side_chat_failed",
        message: "Orchestrator is unavailable for promoting inline question to side chat.",
      });
    }
    const question = yield* store
      .getQuestion({ mainThreadId: threadId, questionId })
      .pipe(Effect.mapError(mapToRpcError("Failed to load inline question.")));
    if (question.deletedAt !== null || question.invalidatedByRollbackAt !== null) {
      return yield* new InlineQuestionRpcError({
        code: "question_not_found",
        message: `Inline question ${questionId} is no longer available.`,
      });
    }
    const entries = yield* store
      .listEntriesForQuestion({ mainThreadId: threadId, questionId })
      .pipe(Effect.mapError(mapToRpcError("Failed to load inline question entries.")));

    const compactAnchor = question.anchorText.replace(/\s+/g, " ").trim();
    const rawTitle = compactAnchor.slice(0, 60);
    const title = rawTitle.length > 0 ? TrimmedNonEmptyString.make(rawTitle) : undefined;

    // Fork strictly from the main thread's latest stable node as a standard visible side chat
    // (`sideChat: true`, NEVER from an ephemeral inlineQuestion hidden branch).
    yield* orchestratorOpt.value
      .dispatch({
        type: "thread.fork",
        commandId,
        sourceThreadId: threadId,
        targetThreadId,
        sourcePoint: { type: "latest_stable" },
        sideChat: true,
        ...(title === undefined ? {} : { title }),
        createdBy: "user",
        creationSource: "web",
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new InlineQuestionRpcError({
              code: "side_chat_failed",
              message:
                typeof cause.message === "string" && cause.message.length > 0
                  ? cause.message
                  : "Failed to create side chat from main thread.",
            }),
        ),
      );

    return {
      sideChatThreadId: targetThreadId,
      seedDraft: formatPromoteSideChatSeedDraft(question, entries),
    };
  });

  const subscribe: InlineQuestionService["Service"]["subscribe"] = ({
    threadId,
    streamVersion: clientStreamVersion,
    afterSeq,
  }) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const outQueue = yield* Queue.unbounded<InlineQuestionStreamEvent>();
        // Subscribe BEFORE inspecting the ring buffer so no live event is missed between replay and tail.
        const subscription = yield* PubSub.subscribe(eventPubSub);
        const deletedInvalidationSeq = (yield* Ref.get(deletedThreadSeqsRef)).get(threadId);
        const channel = yield* ensureThreadChannel(threadId);
        // F22: Use the tombstone-aware effective head across all cursor checks so reconnecting
        // with the refreshed tombstone `summarySeq` converges without a second `resync_required`.
        const effectiveHeadSeq = Math.max(channel.headSeq, deletedInvalidationSeq ?? 0);

        let lastDeliveredSeq = 0;
        const versionMismatch =
          clientStreamVersion !== undefined && clientStreamVersion !== streamVersion;

        if (
          deletedInvalidationSeq !== undefined &&
          (afterSeq === undefined || afterSeq < deletedInvalidationSeq)
        ) {
          yield* Queue.offer(outQueue, {
            type: "resync_required",
            threadId,
            streamVersion,
            headSeq: NonNegativeInt.make(effectiveHeadSeq),
          });
          lastDeliveredSeq = effectiveHeadSeq;
        } else if (versionMismatch) {
          yield* Queue.offer(outQueue, {
            type: "resync_required",
            threadId,
            streamVersion,
            headSeq: NonNegativeInt.make(effectiveHeadSeq),
          });
          lastDeliveredSeq = effectiveHeadSeq;
        } else if (afterSeq !== undefined) {
          if (afterSeq > effectiveHeadSeq) {
            yield* Queue.offer(outQueue, {
              type: "resync_required",
              threadId,
              streamVersion,
              headSeq: NonNegativeInt.make(effectiveHeadSeq),
            });
            lastDeliveredSeq = effectiveHeadSeq;
          } else if (afterSeq < effectiveHeadSeq) {
            const oldestBuffered = channel.buffer[0];
            if (oldestBuffered !== undefined && oldestBuffered.seq <= afterSeq + 1) {
              for (const bufferedEvent of channel.buffer) {
                if (bufferedEvent.seq > afterSeq) {
                  yield* Queue.offer(outQueue, bufferedEvent);
                  lastDeliveredSeq = Math.max(lastDeliveredSeq, bufferedEvent.seq);
                }
              }
            } else {
              yield* Queue.offer(outQueue, {
                type: "resync_required",
                threadId,
                streamVersion,
                headSeq: NonNegativeInt.make(effectiveHeadSeq),
              });
              lastDeliveredSeq = effectiveHeadSeq;
            }
          } else {
            lastDeliveredSeq = afterSeq;
          }
        } else {
          lastDeliveredSeq = effectiveHeadSeq;
        }

        let deliveredCursor = lastDeliveredSeq;
        yield* Stream.fromSubscription(subscription).pipe(
          Stream.filter((event) => event.threadId === threadId),
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              if (event.type === "resync_required") {
                deliveredCursor = Math.max(deliveredCursor, event.headSeq);
                yield* Queue.offer(outQueue, event);
                return;
              }
              if (event.seq <= deliveredCursor) return;
              deliveredCursor = event.seq;
              yield* Queue.offer(outQueue, event);
            }),
          ),
          Effect.ignore,
          Effect.forkScoped,
        );

        return Stream.fromQueue(outQueue);
      }),
    );

  return InlineQuestionService.of({
    streamVersion,
    getDriverReadiness,
    listSummary,
    getDetail,
    ask,
    cancel,
    retry,
    markRead,
    setResolved,
    delete: deleteQuestion,
    promoteToSideChat,
    subscribe,
  });
});

export const layer: Layer.Layer<
  InlineQuestionService,
  never,
  | InlineQuestionStore.InlineQuestionStore
  | InlineQuestionSnapshot.InlineQuestionSnapshot
  | InlineQuestionRunner.InlineQuestionRunner
  | ProjectionStore.ProjectionStoreV2
  | ProviderAdapterRegistry.ProviderAdapterRegistryV2
> = Layer.effect(InlineQuestionService, make);
