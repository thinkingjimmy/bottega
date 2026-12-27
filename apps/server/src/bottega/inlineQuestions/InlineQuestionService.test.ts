/**
 * [INPUT]: `InlineQuestionService.layer`, `InlineQuestionStore`, `InlineQuestionSnapshot`, `ProjectionStore`, `EventSink`, controllable `InlineQuestionRunner`, `ProviderAdapterRegistryV2`, and `OrchestratorV2`.
 * [OUTPUT]: End-to-end service tests covering driver readiness, idempotent ask & strict follow-up boundaries, cancel/retry, read/resolved decoupling, `promoteToSideChat` main-thread forking, `streamVersion`/`afterSeq`/`resync_required` subscriptions, startup recovery, and delete/rollback domain event reactions.
 * [POS]: Domain facade verification for Bottega Inline Questions (PR 2).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import {
  CommandId,
  IsoDateTime,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionStreamEvent,
  type InlineQuestionEntryId,
  InlineQuestionRpcError,
} from "@t3tools/contracts/bottega";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import {
  makePersistenceLayers,
  makeRun,
  makeThread,
  makeTurnItem,
  runEvent,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../../testkit/PersistenceFixtures.ts";
import { CodexProviderCapabilities } from "../../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import * as OrchestrationEventStore from "../../persistence/OrchestrationEventStore.ts";
import * as InlineQuestionRunner from "./InlineQuestionRunner.ts";
import * as InlineQuestionService from "./InlineQuestionService.ts";
import * as InlineQuestionSnapshot from "./InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

const NOW = DateTime.makeUnsafe("2026-12-26T22:15:00.000Z");
const NOW_ISO = IsoDateTime.make("2026-12-26T22:15:00.000Z");
const PROJECT_ID = ProjectId.make("project:iq-service");
const CODEX_INSTANCE = ProviderInstanceId.make("codex");
const CLAUDE_INSTANCE = ProviderInstanceId.make("claude");
const CODEX_SELECTION: ModelSelection = { instanceId: CODEX_INSTANCE, model: "gpt-5.4" };
const CLAUDE_SELECTION: ModelSelection = {
  instanceId: CLAUDE_INSTANCE,
  model: "claude-sonnet-4-6",
};

const isRpcError = Schema.is(InlineQuestionRpcError);

function makePersistence() {
  const base = makePersistenceLayers();
  const layerRawEventStore = OrchestrationEventStore.layer.pipe(Layer.provide(base.layerDatabase));
  const iqStoreLayer = InlineQuestionStore.layer.pipe(Layer.provide(base.layerDatabase));
  const iqSnapshotLayer = InlineQuestionSnapshot.layer.pipe(
    Layer.provide(Layer.mergeAll(base.layerStores, layerRawEventStore, iqStoreLayer)),
  );
  return Layer.mergeAll(base.layerAll, layerRawEventStore, iqStoreLayer, iqSnapshotLayer).pipe(
    Layer.provide(NodeCrypto.layer),
  );
}

describe("InlineQuestionService", () => {
  it.effect(
    "handles driver readiness, ask/follow-up, streaming resync, markRead/setResolved decoupling, promoteToSideChat from main thread, and rollback invalidation",
    () =>
      Effect.gen(function* () {
        const persistence = makePersistence();
        const domainEventsPubSub = yield* PubSub.unbounded<OrchestrationV2DomainEvent>();
        const dispatchedCommands: Array<OrchestrationV2Command> = [];
        const runnerStarted = yield* Deferred.make<InlineQuestionEntryId>();
        const runnerGate = yield* Deferred.make<void>();

        const layerAdapters = Layer.succeed(ProviderAdapterRegistry.ProviderAdapterRegistryV2, {
          get: (instanceId: ProviderInstanceId) =>
            Effect.succeed({
              driver:
                instanceId === CODEX_INSTANCE
                  ? ProviderDriverKind.make("codex")
                  : ProviderDriverKind.make("claudeAgent"),
              instanceId,
              getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
            }),
          list: Effect.succeed([]),
        } as unknown as ProviderAdapterRegistry.ProviderAdapterRegistryV2["Service"]);

        const layerOrchestrator = Layer.succeed(Orchestrator.OrchestratorV2, {
          dispatch: (command: OrchestrationV2Command) =>
            Effect.sync(() => {
              dispatchedCommands.push(command);
              return { sequence: 1 };
            }),
        } as unknown as Orchestrator.OrchestratorV2["Service"]);

        const layerThreads = Layer.succeed(ThreadManagementService.ThreadManagementService, {
          streamDomainEvents: Stream.fromPubSub(domainEventsPubSub),
        } as unknown as ThreadManagementService.ThreadManagementService["Service"]);

        const layerRunner = Layer.effect(
          InlineQuestionRunner.InlineQuestionRunner,
          Effect.gen(function* () {
            const store = yield* InlineQuestionStore.InlineQuestionStore;
            return InlineQuestionRunner.InlineQuestionRunner.of({
              runEntry: ({ mainThreadId, entryId, callbacks }) =>
                Effect.gen(function* () {
                  const entry = yield* store.getEntry({ mainThreadId, entryId });
                  yield* store.updateEntryState({
                    mainThreadId,
                    entryId,
                    status: "running",
                    now: NOW_ISO,
                  });
                  yield* callbacks.onStatus({
                    mainThreadId,
                    questionId: entry.questionId,
                    entryId,
                    status: "running",
                  });
                  yield* Deferred.succeed(runnerStarted, entryId).pipe(Effect.ignore);
                  yield* Deferred.await(runnerGate);

                  yield* callbacks.onDelta({
                    mainThreadId,
                    questionId: entry.questionId,
                    entryId,
                    textOffset: 0,
                    delta: "Answer: WAL allows concurrent reads.",
                    fullText: "Answer: WAL allows concurrent reads.",
                  });
                  yield* store.updateEntryState({
                    mainThreadId,
                    entryId,
                    status: "completed",
                    assistantText: "Answer: WAL allows concurrent reads.",
                    markUnreadOnComplete: true,
                    now: NOW_ISO,
                  });
                  yield* callbacks.onStatus({
                    mainThreadId,
                    questionId: entry.questionId,
                    entryId,
                    status: "completed",
                  });
                }).pipe(Effect.ignore),
            });
          }),
        ).pipe(Layer.provide(persistence));

        const serviceLayer = InlineQuestionService.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              persistence,
              layerAdapters,
              layerOrchestrator,
              layerThreads,
              layerRunner,
            ),
          ),
        );
        const testLayer = Layer.mergeAll(
          persistence,
          layerAdapters,
          layerOrchestrator,
          layerThreads,
          layerRunner,
          serviceLayer,
        );

        yield* Effect.gen(function* () {
          const eventSink = yield* EventSink.EventSinkV2;
          const service = yield* InlineQuestionService.InlineQuestionService;

          const codexThreadId = ThreadId.make("thread:svc-codex");
          const claudeThreadId = ThreadId.make("thread:svc-claude");
          const msgA1 = MessageId.make("msg:svc-a1");
          const run1 = RunId.make("run:svc-1");

          yield* eventSink.write({
            events: [
              threadCreatedEvent(
                "ev:svc-t1",
                makeThread(codexThreadId, NOW, {
                  projectId: PROJECT_ID,
                  title: "Codex main",
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  runtimeMode: "full-access",
                }),
              ),
              threadCreatedEvent(
                "ev:svc-t2",
                makeThread(claudeThreadId, NOW, {
                  projectId: PROJECT_ID,
                  title: "Claude main",
                  providerInstanceId: CLAUDE_INSTANCE,
                  modelSelection: CLAUDE_SELECTION,
                  runtimeMode: "full-access",
                }),
              ),
              runEvent(
                "ev:svc-r1",
                "run.created",
                makeRun(codexThreadId, run1, NOW, {
                  ordinal: 1,
                  status: "completed",
                  userMessageId: MessageId.make("msg:svc-u1"),
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  completedAt: NOW,
                }),
              ),
              turnItemUpdatedEvent(
                "ev:svc-a1",
                makeTurnItem(codexThreadId, TurnItemId.make("item:svc-a1"), NOW, {
                  type: "assistant_message",
                  runId: run1,
                  ordinal: 2,
                  status: "completed",
                  messageId: msgA1,
                  text: "WAL mode supports readers alongside a writer.",
                  streaming: false,
                }),
              ),
            ],
          });

          // 1. Driver readiness gate: Codex and Claude both supported in PR 3.
          const codexReadiness = yield* service.getDriverReadiness({ threadId: codexThreadId });
          assert.isTrue(codexReadiness.readiness.supported);
          assert.equal(codexReadiness.readiness.tier, "read_only_tools");

          const claudeReadiness = yield* service.getDriverReadiness({ threadId: claudeThreadId });
          assert.isTrue(claudeReadiness.readiness.supported);
          assert.equal(claudeReadiness.readiness.tier, "read_only_tools");

          // 2. Ask on Codex + idempotent duplicate request.
          const first = yield* service.ask({
            kind: "first",
            threadId: codexThreadId,
            clientRequestId: TrimmedNonEmptyString.make("req-svc-1"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "WAL mode" as never,
              start: 0 as never,
              end: 8 as never,
              prefix: "",
              suffix: " supports",
            },
            text: TrimmedNonEmptyString.make("How does WAL mode work?"),
            clientSnapshot: {
              appliedSequence: 4 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 45 as never,
            },
          });
          const dup = yield* service.ask({
            kind: "first",
            threadId: codexThreadId,
            clientRequestId: TrimmedNonEmptyString.make("req-svc-1"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "WAL mode" as never,
              start: 0 as never,
              end: 8 as never,
              prefix: "",
              suffix: " supports",
            },
            text: TrimmedNonEmptyString.make("How does WAL mode work?"),
            clientSnapshot: {
              appliedSequence: 4 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 45 as never,
            },
          });
          assert.equal(dup.question.id, first.question.id);
          assert.equal(dup.entry.id, first.entry.id);

          // Wait for runner to start, subscribe from afterSeq, then release completion.
          yield* Deferred.await(runnerStarted);

          // Stale streamVersion immediately emits resync_required!
          const staleEvents = yield* service
            .subscribe({
              threadId: codexThreadId,
              streamVersion: TrimmedNonEmptyString.make("old-server-process-version"),
              afterSeq: 0 as never,
            })
            .pipe(Stream.take(1), Stream.runCollect);
          assert.equal(staleEvents[0]?.type, "resync_required");
          assert.equal(staleEvents[0]?.streamVersion, service.streamVersion);

          // Subscribe with current streamVersion and wait for completion events.
          const liveEventsFiber = yield* service
            .subscribe({
              threadId: codexThreadId,
              streamVersion: service.streamVersion,
              afterSeq: first.seq,
            })
            .pipe(
              Stream.takeUntil(
                (ev: InlineQuestionStreamEvent) =>
                  ev.type === "entry.status" && ev.status === "completed",
              ),
              Stream.runCollect,
              Effect.forkChild,
            );
          yield* Deferred.succeed(runnerGate, undefined);
          const liveEvents = yield* Fiber.join(liveEventsFiber);
          assert.isTrue(liveEvents.some((ev) => ev.type === "entry.delta"));
          assert.isTrue(
            liveEvents.some((ev) => ev.type === "entry.status" && ev.status === "completed"),
          );

          // 3. setResolved and markRead are decoupled.
          const resolved = yield* service.setResolved({
            threadId: codexThreadId,
            questionId: first.question.id,
            resolved: true,
          });
          assert.isNotNull(resolved.resolvedAt);
          const detailAfterResolve = yield* service.getDetail({
            threadId: codexThreadId,
            questionId: first.question.id,
          });
          assert.equal(detailAfterResolve.question.unreadCount, 1);

          const markedRead = yield* service.markRead({
            threadId: codexThreadId,
            questionId: first.question.id,
            upToEntryId: first.entry.id,
          });
          assert.equal(markedRead.unreadCount, 0);

          // 4. promoteToSideChat forks directly from mainThreadId with sideChat: true.
          const sideChatId = ThreadId.make("thread:promoted-side-chat");
          const promoted = yield* service.promoteToSideChat({
            threadId: codexThreadId,
            questionId: first.question.id,
            targetThreadId: sideChatId,
            commandId: CommandId.make("cmd:promote-1"),
          });
          assert.equal(promoted.sideChatThreadId, sideChatId);
          assert.include(promoted.seedDraft ?? "", "WAL mode");
          assert.include(promoted.seedDraft ?? "", "Answer: WAL allows concurrent reads.");
          const forkCmd = dispatchedCommands.find((cmd) => cmd.type === "thread.fork");
          assert.isDefined(forkCmd);
          if (forkCmd?.type === "thread.fork") {
            assert.equal(forkCmd.sourceThreadId, codexThreadId);
            assert.equal(forkCmd.targetThreadId, sideChatId);
            assert.isTrue(forkCmd.sideChat);
            assert.deepEqual(forkCmd.sourcePoint, { type: "latest_stable" });
          }

          // 5. Rollback domain event invalidates turn >= 1 anchors, advances headSeq, emits resync_required, and rejects retry with snapshot_unavailable.
          const preRollbackSeq = markedRead.seq;
          const resyncFiber = yield* service
            .subscribe({
              threadId: codexThreadId,
              streamVersion: service.streamVersion,
              afterSeq: preRollbackSeq,
            })
            .pipe(
              Stream.filter((ev) => ev.type === "resync_required"),
              Stream.take(1),
              Stream.runCollect,
              Effect.forkChild,
            );
          yield* Effect.yieldNow;

          yield* PubSub.publish(
            domainEventsPubSub,
            runEvent(
              "ev:rollback-1",
              "run.updated",
              makeRun(codexThreadId, run1, NOW, {
                ordinal: 1,
                status: "rolled_back",
                userMessageId: MessageId.make("msg:svc-u1"),
                providerInstanceId: CODEX_INSTANCE,
                modelSelection: CODEX_SELECTION,
                completedAt: NOW,
              }),
            ),
          );

          const resyncEvents = yield* Fiber.join(resyncFiber);
          assert.equal(resyncEvents.length, 1);
          const rollbackResync = resyncEvents[0]!;
          assert.equal(rollbackResync.type, "resync_required");
          if (rollbackResync.type === "resync_required") {
            assert.isAbove(rollbackResync.headSeq, preRollbackSeq);
          }

          // F7: A disconnected client reconnecting with the pre-rollback seq must also receive resync_required.
          const reconnectEvents = yield* service
            .subscribe({
              threadId: codexThreadId,
              streamVersion: service.streamVersion,
              afterSeq: preRollbackSeq,
            })
            .pipe(Stream.take(1), Stream.runCollect);
          assert.equal(reconnectEvents[0]?.type, "resync_required");

          const retryResult = yield* Effect.result(
            service.retry({
              threadId: codexThreadId,
              entryId: first.entry.id,
              clientRequestId: TrimmedNonEmptyString.make("retry-after-rollback"),
            }),
          );
          assert.equal(retryResult._tag, "Failure");
          assert.isTrue(retryResult._tag === "Failure" && isRpcError(retryResult.failure));
          if (retryResult._tag === "Failure" && isRpcError(retryResult.failure)) {
            assert.equal(retryResult.failure.code, "snapshot_unavailable");
          }
        }).pipe(Effect.provide(testLayer));
      }),
  );

  it.effect(
    "synchronizes two concurrent clients on same-turn questions (question.updated + ring-buffer replay) and recovers cleanly via resync_required on mid-stream server restart (T-7)",
    () =>
      Effect.gen(function* () {
        const makeServiceRuntime = (
          runnerImpl: (
            store: InlineQuestionStore.InlineQuestionStore["Service"],
          ) => InlineQuestionRunner.InlineQuestionRunner["Service"],
        ) => {
          const layerAdapters = Layer.succeed(ProviderAdapterRegistry.ProviderAdapterRegistryV2, {
            get: () =>
              Effect.succeed({
                driver: ProviderDriverKind.make("codex"),
                instanceId: CODEX_INSTANCE,
                supportsMultipleProviderThreads: true,
                getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
                planSelectionTransition: () => Effect.die("unused"),
                openSession: () => Effect.die("unused"),
              }),
            list: () => Effect.succeed([]),
          });
          const layerOrchestrator = Layer.succeed(Orchestrator.OrchestratorV2, {
            dispatch: () => Effect.void,
          } as never);
          const layerThreads = Layer.succeed(ThreadManagementService.ThreadManagementService, {
            streamDomainEvents: Stream.empty,
          } as never);
          const layerRunner = Layer.effect(
            InlineQuestionRunner.InlineQuestionRunner,
            Effect.gen(function* () {
              const store = yield* InlineQuestionStore.InlineQuestionStore;
              return runnerImpl(store);
            }),
          );

          return InlineQuestionService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(layerAdapters, layerOrchestrator, layerThreads, layerRunner),
            ),
          );
        };

        const mainThreadId = ThreadId.make("thread:t7-sync-restart");
        const msgA1 = MessageId.make("msg:t7-a1");
        const run1 = RunId.make("run:t7-1");

        // Build Server 1 on the shared DB.
        const server1HoldDeferred = yield* Deferred.make<void>();
        const server1DeltasSent = yield* Deferred.make<void>();
        const server1Layer = makeServiceRuntime((store) => ({
          runEntry: ({ mainThreadId: tId, entryId, callbacks }) =>
            Effect.gen(function* () {
              const entry = yield* store.getEntry({ mainThreadId: tId, entryId });
              if (entry.userText === "Stream and crash mid-turn") {
                yield* store.updateEntryState({
                  mainThreadId: tId,
                  entryId,
                  status: "streaming",
                  assistantText: "Persisted prefix",
                  now: NOW_ISO,
                });
                yield* callbacks.onStatus({
                  mainThreadId: tId,
                  questionId: entry.questionId,
                  entryId,
                  status: "streaming",
                });
                // Emit 5 in-memory non-durable deltas (simulating seq 41..45 before crash).
                const chunks = [" chunk1", " chunk2", " chunk3", " chunk4", " chunk5"];
                let accumulated = "Persisted prefix";
                for (const chunk of chunks) {
                  const textOffset = accumulated.length;
                  accumulated += chunk;
                  yield* callbacks.onDelta({
                    mainThreadId: tId,
                    questionId: entry.questionId,
                    entryId,
                    textOffset,
                    delta: chunk,
                    fullText: accumulated,
                  });
                }
                yield* Deferred.succeed(server1DeltasSent, undefined);
                // Stay in streaming state until server1 shuts down (simulating crash before terminal write).
                yield* Deferred.await(server1HoldDeferred);
                return;
              }
              yield* store.updateEntryState({
                mainThreadId: tId,
                entryId,
                status: "completed",
                assistantText: `Answer for: ${entry.userText}`,
                markUnreadOnComplete: true,
                now: NOW_ISO,
              });
              yield* callbacks.onStatus({
                mainThreadId: tId,
                questionId: entry.questionId,
                entryId,
                status: "completed",
              });
            }).pipe(Effect.ignore),
        }));

        // Phase 1 (Server 1): seed main thread, test dual-client sync (Client A -> Client B),
        // test same-streamVersion ring-buffer replay, then leave Q3 mid-stream and "restart".
        const phase1 = yield* Effect.gen(function* () {
          const eventSink = yield* EventSink.EventSinkV2;
          const service1 = yield* InlineQuestionService.InlineQuestionService;

          yield* eventSink.write({
            events: [
              threadCreatedEvent(
                "ev:t7-t1",
                makeThread(mainThreadId, NOW, {
                  projectId: PROJECT_ID,
                  title: "T-7 Sync Thread",
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  runtimeMode: "full-access",
                }),
              ),
              runEvent(
                "ev:t7-r1",
                "run.created",
                makeRun(mainThreadId, run1, NOW, {
                  ordinal: 1,
                  status: "completed",
                  userMessageId: MessageId.make("msg:t7-u1"),
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  completedAt: NOW,
                }),
              ),
              turnItemUpdatedEvent(
                "ev:t7-a1",
                makeTurnItem(mainThreadId, TurnItemId.make("item:t7-a1"), NOW, {
                  type: "assistant_message",
                  runId: run1,
                  ordinal: 2,
                  status: "completed",
                  messageId: msgA1,
                  text: "Alpha section explains caching. Beta section explains locks.",
                  streaming: false,
                }),
              ),
            ],
          });

          const initialSummary = yield* service1.listSummary({ threadId: mainThreadId });
          // Client B subscribes before Client A acts.
          const clientBEvents = yield* Ref.make<Array<InlineQuestionStreamEvent>>([]);
          const q1ResolvedReceived = yield* Deferred.make<void>();
          const clientBFiber = yield* service1
            .subscribe({
              threadId: mainThreadId,
              streamVersion: initialSummary.streamVersion,
              afterSeq: initialSummary.summarySeq,
            })
            .pipe(
              Stream.runForEach((event) =>
                Effect.gen(function* () {
                  yield* Ref.update(clientBEvents, (prev) => [...prev, event]);
                  if (event.type === "question.updated" && event.question.resolvedAt !== null) {
                    yield* Deferred.succeed(q1ResolvedReceived, undefined);
                  }
                }),
              ),
              Effect.forkChild,
            );
          yield* Effect.yieldNow;

          // Client A asks Q1 and Q2 on the same turn.
          const q1Res = yield* service1.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("t7-q1"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "Alpha section" as never,
              start: 0 as never,
              end: 13 as never,
              prefix: "",
              suffix: " explains caching.",
            },
            text: TrimmedNonEmptyString.make("Explain Alpha?"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 62 as never,
            },
          });
          const q2Res = yield* service1.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("t7-q2"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "Beta section" as never,
              start: 32 as never,
              end: 44 as never,
              prefix: "caching. ",
              suffix: " explains locks.",
            },
            text: TrimmedNonEmptyString.make("Explain Beta?"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 62 as never,
            },
          });

          // Wait deterministically until both Q1 and Q2 complete via stream.
          const bothDone = yield* service1
            .subscribe({
              threadId: mainThreadId,
              streamVersion: service1.streamVersion,
              afterSeq: initialSummary.summarySeq,
            })
            .pipe(
              Stream.filter((ev) => ev.type === "entry.status" && ev.status === "completed"),
              Stream.take(2),
              Stream.runCollect,
            );
          assert.equal(bothDone.length, 2);

          // Client A marks Q1 read AND resolves Q1, leaving Q2 unread & unresolved.
          yield* service1.markRead({
            threadId: mainThreadId,
            questionId: q1Res.question.id,
            upToEntryId: q1Res.entry.id,
          });
          yield* service1.setResolved({
            threadId: mainThreadId,
            questionId: q1Res.question.id,
            resolved: true,
          });
          yield* Deferred.await(q1ResolvedReceived);

          const receivedByB = yield* Ref.get(clientBEvents);
          const q1Updates = receivedByB.filter(
            (ev): ev is Extract<InlineQuestionStreamEvent, { readonly type: "question.updated" }> =>
              ev.type === "question.updated" && ev.question.id === q1Res.question.id,
          );
          const q2Updates = receivedByB.filter(
            (ev): ev is Extract<InlineQuestionStreamEvent, { readonly type: "question.updated" }> =>
              ev.type === "question.updated" && ev.question.id === q2Res.question.id,
          );
          const latestQ1OnB = q1Updates.at(-1);
          const latestQ2OnB = q2Updates.at(-1);
          assert.isDefined(latestQ1OnB);
          assert.isDefined(latestQ2OnB);
          assert.isNotNull(latestQ1OnB!.question.resolvedAt);
          assert.equal(latestQ1OnB!.question.unreadCount, 0);
          assert.isNull(latestQ2OnB!.question.resolvedAt);
          assert.equal(latestQ2OnB!.question.unreadCount, 1);
          assert.equal(latestQ1OnB!.turn.unreadCount, 1);
          assert.equal(latestQ1OnB!.turn.completedCount, 2);

          // Verify same-streamVersion ring-buffer replay delivers events after `q1Res.seq` without resync_required.
          const replayed = yield* service1
            .subscribe({
              threadId: mainThreadId,
              streamVersion: service1.streamVersion,
              afterSeq: q1Res.seq,
            })
            .pipe(Stream.take(2), Stream.runCollect);
          assert.isTrue(replayed.every((ev) => ev.type !== "resync_required"));
          assert.isTrue(
            replayed.every((ev) => ev.type !== "resync_required" && ev.seq > q1Res.seq),
          );

          // Now start Q3 which streams 5 in-memory deltas and stays running across server restart.
          const q3Res = yield* service1.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("t7-q3-crash"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "explains locks" as never,
              start: 45 as never,
              end: 59 as never,
              prefix: "Beta section ",
              suffix: ".",
            },
            text: TrimmedNonEmptyString.make("Stream and crash mid-turn"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 62 as never,
            },
          });

          yield* Deferred.await(server1DeltasSent);
          const summaryBeforeCrash = yield* service1.listSummary({ threadId: mainThreadId });
          yield* Fiber.interrupt(clientBFiber);
          // Release blocked runner fiber before Server 1 scope closes cleanly.
          yield* Deferred.succeed(server1HoldDeferred, undefined);

          return {
            oldStreamVersion: service1.streamVersion,
            lastSeqSeenBeforeCrash: summaryBeforeCrash.summarySeq,
            q3Id: q3Res.question.id,
            q3EntryId: q3Res.entry.id,
          };
        }).pipe(Effect.provide(server1Layer));

        // Boot Server 2 on the EXACT SAME SQLite database.
        const server2Layer = makeServiceRuntime(() => ({
          runEntry: () => Effect.void,
        }));

        yield* Effect.gen(function* () {
          const service2 = yield* InlineQuestionService.InlineQuestionService;
          assert.notEqual(service2.streamVersion, phase1.oldStreamVersion);

          // Client reconnects with Server 1's streamVersion & higher in-memory delta seq:
          // Server 2 MUST immediately emit `resync_required` with new streamVersion + persisted headSeq.
          const firstEvent = yield* service2
            .subscribe({
              threadId: mainThreadId,
              streamVersion: phase1.oldStreamVersion,
              afterSeq: phase1.lastSeqSeenBeforeCrash,
            })
            .pipe(Stream.take(1), Stream.runCollect);
          assert.equal(firstEvent.length, 1);
          const resyncEv = firstEvent[0]!;
          assert.equal(resyncEv.type, "resync_required");
          if (resyncEv.type === "resync_required") {
            assert.equal(resyncEv.streamVersion, service2.streamVersion);
          }

          // After resync, detail reflects `server_restarted` terminal status and exact persisted prefix (no stale/duplicated deltas).
          const recoveredDetail = yield* service2.getDetail({
            threadId: mainThreadId,
            questionId: phase1.q3Id,
          });
          assert.equal(recoveredDetail.streamVersion, service2.streamVersion);
          const recoveredEntry = recoveredDetail.entries.find((e) => e.id === phase1.q3EntryId);
          assert.isDefined(recoveredEntry);
          assert.equal(recoveredEntry!.status, "failed");
          assert.equal(recoveredEntry!.errorCode, "server_restarted");
          assert.equal(recoveredEntry!.assistantText, "Persisted prefix");
        }).pipe(Effect.provide(server2Layer));
      }).pipe(Effect.provide(makePersistence())),
  );

  it.effect(
    "returns complete live text with a consistent cursor when a second client opens mid-stream (F5) and persists cancelled status on thread archive (F8)",
    () =>
      Effect.gen(function* () {
        const domainEventsPubSub = yield* PubSub.unbounded<OrchestrationV2DomainEvent>();
        const midStreamReady = yield* Deferred.make<void>();
        const allowStreamFinish = yield* Deferred.make<void>();
        const blockRunnerGate = yield* Deferred.make<void>();

        const makeRuntimeLayer = (
          runEntry: InlineQuestionRunner.InlineQuestionRunner["Service"]["runEntry"],
        ) => {
          const layerAdapters = Layer.succeed(ProviderAdapterRegistry.ProviderAdapterRegistryV2, {
            get: () =>
              Effect.succeed({
                driver: ProviderDriverKind.make("codex"),
                instanceId: CODEX_INSTANCE,
                supportsMultipleProviderThreads: true,
                getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
                planSelectionTransition: () => Effect.die("unused"),
                openSession: () => Effect.die("unused"),
              }),
            list: () => Effect.succeed([]),
          });
          const layerOrchestrator = Layer.succeed(Orchestrator.OrchestratorV2, {
            dispatch: () => Effect.void,
          } as never);
          const layerThreads = Layer.succeed(ThreadManagementService.ThreadManagementService, {
            streamDomainEvents: Stream.fromPubSub(domainEventsPubSub),
          } as never);
          const layerRunner = Layer.succeed(InlineQuestionRunner.InlineQuestionRunner, {
            runEntry,
          });
          return InlineQuestionService.layer.pipe(
            Layer.provide(
              Layer.mergeAll(layerAdapters, layerOrchestrator, layerThreads, layerRunner),
            ),
          );
        };

        const mainThreadId = ThreadId.make("thread:f5-f8");
        const msgA1 = MessageId.make("msg:f5-a1");
        const run1 = RunId.make("run:f5-1");

        const phase1 = yield* Effect.gen(function* () {
          const eventSink = yield* EventSink.EventSinkV2;
          const store = yield* InlineQuestionStore.InlineQuestionStore;
          const service = yield* InlineQuestionService.InlineQuestionService;

          yield* eventSink.write({
            events: [
              threadCreatedEvent(
                "ev:f5-t1",
                makeThread(mainThreadId, NOW, {
                  projectId: PROJECT_ID,
                  title: "F5 F8 Thread",
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  runtimeMode: "full-access",
                }),
              ),
              runEvent(
                "ev:f5-r1",
                "run.created",
                makeRun(mainThreadId, run1, NOW, {
                  ordinal: 1,
                  status: "completed",
                  userMessageId: MessageId.make("msg:f5-u1"),
                  providerInstanceId: CODEX_INSTANCE,
                  modelSelection: CODEX_SELECTION,
                  completedAt: NOW,
                }),
              ),
              turnItemUpdatedEvent(
                "ev:f5-a1",
                makeTurnItem(mainThreadId, TurnItemId.make("item:f5-a1"), NOW, {
                  type: "assistant_message",
                  runId: run1,
                  ordinal: 2,
                  status: "completed",
                  messageId: msgA1,
                  text: "Mid-stream detail consistency test.",
                  streaming: false,
                }),
              ),
            ],
          });

          // Ask Q1; runner writes only chunk 1 to SQLite, streams chunks 1..3 in memory, then pauses.
          const q1 = yield* service.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("f5-q1"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "Mid-stream" as never,
              start: 0 as never,
              end: 10 as never,
              prefix: "",
              suffix: " detail",
            },
            text: TrimmedNonEmptyString.make("Stream in chunks"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 35 as never,
            },
          });

          yield* Deferred.await(midStreamReady);

          // Client 2 opens the question midway through streaming — even after a provider correction
          // delta shortened the initially persisted prefix (F5).
          const midDetail = yield* service.getDetail({
            threadId: mainThreadId,
            questionId: q1.question.id,
          });
          assert.equal(midDetail.entries[0]?.assistantText, "Short2");

          // Client 2 subscribes from midDetail.summarySeq and receives the remaining chunk + completion.
          const tailFiber = yield* service
            .subscribe({
              threadId: mainThreadId,
              streamVersion: midDetail.streamVersion,
              afterSeq: midDetail.summarySeq,
            })
            .pipe(
              Stream.takeUntil((ev) => ev.type === "entry.status" && ev.status === "completed"),
              Stream.runCollect,
              Effect.forkChild,
            );
          yield* Effect.yieldNow;
          yield* Deferred.succeed(allowStreamFinish, undefined);
          const tailEvents = yield* Fiber.join(tailFiber);
          let assembled = midDetail.entries[0]!.assistantText;
          for (const ev of tailEvents) {
            if (ev.type === "entry.delta") {
              assembled = assembled.slice(0, ev.textOffset) + ev.delta;
            }
          }
          assert.equal(assembled, "Short2-Final");

          // F8: Ask Q2 (blocks in runner) and Q3 (stays queued behind Q2), then archive the thread.
          const q2 = yield* service.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("f8-q2"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "detail" as never,
              start: 11 as never,
              end: 17 as never,
              prefix: "Mid-stream ",
              suffix: " consistency",
            },
            text: TrimmedNonEmptyString.make("Hold queue"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 35 as never,
            },
          });
          const q3 = yield* service.ask({
            kind: "first",
            threadId: mainThreadId,
            clientRequestId: TrimmedNonEmptyString.make("f8-q3"),
            anchor: {
              messageId: msgA1,
              turnOrdinal: 1 as never,
              text: "consistency" as never,
              start: 18 as never,
              end: 29 as never,
              prefix: "detail ",
              suffix: " test.",
            },
            text: TrimmedNonEmptyString.make("Queued behind Q2"),
            clientSnapshot: {
              appliedSequence: 3 as never,
              sourceMessageId: msgA1,
              sourceRawTextEndOffset: 35 as never,
            },
          });

          const cancelEventsFiber = yield* service
            .subscribe({
              threadId: mainThreadId,
              streamVersion: service.streamVersion,
              afterSeq: q3.seq,
            })
            .pipe(
              Stream.filter((ev) => ev.type === "entry.status" && ev.status === "cancelled"),
              Stream.take(2),
              Stream.runCollect,
              Effect.forkChild,
            );
          yield* Effect.yieldNow;

          yield* PubSub.publish(domainEventsPubSub, {
            id: "ev:f8-archive" as never,
            type: "thread.archived",
            threadId: mainThreadId,
            occurredAt: NOW,
            payload: makeThread(mainThreadId, NOW, {
              projectId: PROJECT_ID,
              title: "F5 F8 Thread",
              providerInstanceId: CODEX_INSTANCE,
              modelSelection: CODEX_SELECTION,
              runtimeMode: "full-access",
              archivedAt: NOW,
            }),
          });

          const cancelEvents = yield* Fiber.join(cancelEventsFiber);
          assert.equal(cancelEvents.length, 2);

          const persistedQ3 = yield* store.getEntry({
            mainThreadId,
            entryId: q3.entry.id,
          });
          assert.equal(persistedQ3.status, "cancelled");
          yield* Deferred.succeed(blockRunnerGate, undefined);
          return { q2EntryId: q2.entry.id, q3EntryId: q3.entry.id };
        }).pipe(
          Effect.provide(
            Layer.unwrap(
              Effect.gen(function* () {
                const store = yield* InlineQuestionStore.InlineQuestionStore;
                return makeRuntimeLayer(({ mainThreadId: tId, entryId, callbacks }) =>
                  Effect.gen(function* () {
                    const entry = yield* store.getEntry({ mainThreadId: tId, entryId });
                    if (entry.userText === "Hold queue") {
                      yield* store.updateEntryState({
                        mainThreadId: tId,
                        entryId,
                        status: "running",
                        now: NOW_ISO,
                      });
                      yield* Deferred.await(blockRunnerGate);
                      return;
                    }
                    // Simulate real runner: write a longer initial chunk to SQLite, then emit a
                    // shorter replacement correction delta in memory (F5).
                    yield* store.updateEntryState({
                      mainThreadId: tId,
                      entryId,
                      status: "streaming",
                      assistantText: "LongerInitialPersistedChunk",
                      now: NOW_ISO,
                    });
                    yield* callbacks.onDelta({
                      mainThreadId: tId,
                      questionId: entry.questionId,
                      entryId,
                      textOffset: 0,
                      delta: "LongerInitialPersistedChunk",
                      fullText: "LongerInitialPersistedChunk",
                    });
                    yield* callbacks.onDelta({
                      mainThreadId: tId,
                      questionId: entry.questionId,
                      entryId,
                      textOffset: 0,
                      delta: "Short1",
                      fullText: "Short1",
                    });
                    yield* callbacks.onDelta({
                      mainThreadId: tId,
                      questionId: entry.questionId,
                      entryId,
                      textOffset: 5,
                      delta: "2",
                      fullText: "Short2",
                    });
                    yield* Deferred.succeed(midStreamReady, undefined);
                    yield* Deferred.await(allowStreamFinish);
                    yield* callbacks.onDelta({
                      mainThreadId: tId,
                      questionId: entry.questionId,
                      entryId,
                      textOffset: 6,
                      delta: "-Final",
                      fullText: "Short2-Final",
                    });
                    yield* store.updateEntryState({
                      mainThreadId: tId,
                      entryId,
                      status: "completed",
                      assistantText: "Short2-Final",
                      markUnreadOnComplete: true,
                      now: NOW_ISO,
                    });
                    yield* callbacks.onStatus({
                      mainThreadId: tId,
                      questionId: entry.questionId,
                      entryId,
                      status: "completed",
                    });
                  }).pipe(Effect.ignore),
                );
              }),
            ),
          ),
        );

        // Restart service on the same SQLite DB: archived cancelled entries must NOT re-execute!
        const reExecuted: Array<InlineQuestionEntryId> = [];
        yield* Effect.gen(function* () {
          const store = yield* InlineQuestionStore.InlineQuestionStore;
          const service = yield* InlineQuestionService.InlineQuestionService;
          yield* Effect.yieldNow;
          assert.deepEqual(reExecuted, []);
          const persisted = yield* store.getEntry({
            mainThreadId,
            entryId: phase1.q3EntryId,
          });
          assert.equal(persisted.status, "cancelled");

          // F22: Deleting a thread whose cursor was at seq=1 must not recreate a reset seq=1 DB
          // cursor, and a disconnected client reconnecting at afterSeq=1 must still get resync_required.
          const delThreadId = ThreadId.make("thread:f22-delete-seq1");
          yield* store.advanceThreadEventSeq({ mainThreadId: delThreadId, now: NOW_ISO });
          const deleteResyncFiber = yield* service
            .subscribe({
              threadId: delThreadId,
              streamVersion: service.streamVersion,
              afterSeq: 1 as never,
            })
            .pipe(
              Stream.filter((ev) => ev.type === "resync_required"),
              Stream.take(1),
              Stream.runCollect,
              Effect.forkChild,
            );
          yield* Effect.yieldNow;

          yield* PubSub.publish(domainEventsPubSub, {
            id: "ev:f22-delete" as never,
            type: "thread.deleted",
            threadId: delThreadId,
            occurredAt: NOW,
            payload: makeThread(delThreadId, NOW, {
              projectId: PROJECT_ID,
              title: "Deleted Thread",
              providerInstanceId: CODEX_INSTANCE,
              modelSelection: CODEX_SELECTION,
              runtimeMode: "full-access",
              deletedAt: NOW,
            }),
          });
          const liveDeleteResync = yield* Fiber.join(deleteResyncFiber);
          assert.equal(liveDeleteResync[0]?.type, "resync_required");

          // DB cursor was deleted and NOT recreated!
          const rawDbSummary = yield* store.listSummaryForThread({
            mainThreadId: delThreadId,
            streamVersion: service.streamVersion,
          });
          assert.equal(rawDbSummary.summarySeq, 0);

          // Disconnected client reconnecting with old cursor `afterSeq: 1` MUST get `resync_required`.
          const reconnectAfterDelete = yield* service
            .subscribe({
              threadId: delThreadId,
              streamVersion: service.streamVersion,
              afterSeq: 1 as never,
            })
            .pipe(Stream.take(1), Stream.runCollect);
          assert.equal(reconnectAfterDelete[0]?.type, "resync_required");

          // After resync, `listSummary` reports the tombstone seq so re-subscribing at `summarySeq`
          // converges cleanly WITHOUT emitting a second `resync_required(0)` loop!
          const resyncedSummary = yield* service.listSummary({ threadId: delThreadId });
          assert.isAbove(resyncedSummary.summarySeq, 1);
          assert.equal(resyncedSummary.questions.length, 0);

          const postResyncEvents = yield* Ref.make<Array<InlineQuestionStreamEvent>>([]);
          const convergedFiber = yield* service
            .subscribe({
              threadId: delThreadId,
              streamVersion: resyncedSummary.streamVersion,
              afterSeq: resyncedSummary.summarySeq,
            })
            .pipe(
              Stream.runForEach((ev) => Ref.update(postResyncEvents, (prev) => [...prev, ev])),
              Effect.forkChild,
            );
          yield* Effect.yieldNow;
          yield* Effect.yieldNow;
          yield* Fiber.interrupt(convergedFiber);
          assert.deepEqual(yield* Ref.get(postResyncEvents), []);
        }).pipe(
          Effect.provide(
            makeRuntimeLayer(({ entryId }) =>
              Effect.sync(() => {
                reExecuted.push(entryId);
              }),
            ),
          ),
        );
      }).pipe(Effect.provide(makePersistence())),
  );
});
