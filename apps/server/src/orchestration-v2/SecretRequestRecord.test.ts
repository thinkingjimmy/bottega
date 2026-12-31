import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderSessionId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
// bottega: Reuse the running turn fixture to check recipients during queue transitions.
import * as EventSink from "./EventSink.ts";
import * as Quiescence from "@t3tools/shared/Quiescence";
import { aiRecipient } from "@t3tools/contracts/bottega";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderSessionManager from "./ProviderSessionManager.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";

const instanceId = ProviderInstanceId.make("codex");
const modelSelection = { instanceId, model: "gpt-5.1-codex" };
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: (input) =>
    Effect.succeed({
      instanceId,
      driver: ProviderDriverKind.make("codex"),
      providerSessionId: input.providerSessionId,
      providerSession: {
        id: input.providerSessionId,
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: instanceId,
        status: "ready",
        cwd: input.runtimePolicy.cwd,
        model: modelSelection.model,
        capabilities: CodexProviderCapabilities,
        createdAt: now,
        updatedAt: now,
        lastError: null,
      },
      events: Stream.never,
    } as unknown as ProviderAdapter.ProviderAdapterSessionRuntime),
} as ProviderAdapter.ProviderAdapter["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
// bottega: A host can replace the adapter without closing an active session.
const testLayer = (adapters: Array<typeof adapter>) =>
  Layer.mergeAll(
    layerDatabase,
    ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest), Layer.provide(layerDatabase)),
    EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
    ProviderReplayHarness.layerWithRegistry(
      { name: "secret-request-record" },
      ProviderAdapterRegistry.layerFromAdapters(adapters),
      { databaseLayer: layerDatabase, runEffectWorker: false },
    ),
  );

const layerTest = testLayer([adapter]);

const projectId = ProjectId.make("project:secret-request-record");
const threadId = ThreadId.make("thread:secret-request-record");
const providerThreadId = ProviderThreadId.make("provider-thread:secret-request-record");
const runId = RunId.make("run:secret-request-record");
const steeredAttemptId = RunAttemptId.make("attempt:secret-request-record:2");
const originalRoot = NodeId.make("node:secret-request-record:original");
const steeredRoot = NodeId.make("node:secret-request-record:steered");
const originalTurnId = ProviderTurnId.make("provider-turn:secret-request-record:original");
const messageId = MessageId.make("message:secret-request-record");
const cardId = TurnItemId.make("turn-item:secret-request:secret-request-record");
const staleCardId = TurnItemId.make("turn-item:secret-request:secret-request-record:stale");
const now = DateTime.makeUnsafe("2026-11-11T20:00:00.000Z");

const seedRunningTurn = Effect.fn("seedRunningTurn")(function* (
  scope: string,
  openSession = false,
) {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const providerSessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const seededThreadId = ThreadId.make(`thread:${scope}`);
  const seededSessionId = ProviderSessionId.make(`session:${scope}`);
  const seededProviderThreadId = ProviderThreadId.make(`provider-thread:${scope}`);
  const seededRunId = RunId.make(`run:${scope}`);
  const seededAttemptId = RunAttemptId.make(`attempt:${scope}:1`);
  const seededRoot = NodeId.make(`node:${scope}:original`);
  const seededTurnId = ProviderTurnId.make(`provider-turn:${scope}:original`);
  yield* orchestrator.dispatch({
    type: "thread.create",
    commandId: CommandId.make(`create:${scope}`),
    threadId: seededThreadId,
    projectId,
    title: scope,
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdBy: "user",
    creationSource: "web",
  });
  if (openSession) {
    yield* providerSessions.open({
      threadId: seededThreadId,
      providerSessionId: seededSessionId,
      modelSelection,
      runtimePolicy: {
        cwd: process.cwd(),
        runtimeMode: "full-access",
        interactionMode: "default",
      },
    });
  }
  yield* projections.apply({
    id: EventId.make(`${scope}:session`),
    type: "provider-session.attached",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededSessionId,
      driver: adapter.driver,
      providerInstanceId: instanceId,
      status: "ready",
      cwd: "/repo",
      model: modelSelection.model,
      capabilities: CodexProviderCapabilities,
      createdAt: now,
      updatedAt: now,
      lastError: null,
    },
  });
  yield* projections.apply({
    id: EventId.make(`${scope}:provider-thread`),
    type: "provider-thread.updated",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededProviderThreadId,
      driver: adapter.driver,
      providerInstanceId: instanceId,
      providerSessionId: seededSessionId,
      appThreadId: seededThreadId,
      ownerNodeId: null,
      nativeThreadRef: { driver: adapter.driver, nativeId: `native:${scope}`, strength: "strong" },
      nativeConversationHeadRef: null,
      status: "idle",
      firstRunOrdinal: 1,
      lastRunOrdinal: 1,
      handoffIds: [],
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
    },
  });
  yield* projections.apply({
    id: EventId.make(`${scope}:run`),
    type: "run.created",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededRunId,
      threadId: seededThreadId,
      ordinal: 1,
      providerInstanceId: instanceId,
      modelSelection,
      providerThreadId: seededProviderThreadId,
      userMessageId: MessageId.make(`message:${scope}`),
      rootNodeId: seededRoot,
      activeAttemptId: seededAttemptId,
      status: "running",
      requestedAt: now,
      startedAt: now,
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    },
  });
  yield* projections.apply({
    id: EventId.make(`${scope}:node`),
    type: "node.updated",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededRoot,
      threadId: seededThreadId,
      runId: seededRunId,
      parentNodeId: null,
      rootNodeId: seededRoot,
      kind: "root_turn",
      status: "running",
      countsForRun: true,
      providerThreadId: seededProviderThreadId,
      providerTurnId: seededTurnId,
      nativeItemRef: null,
      runtimeRequestId: null,
      checkpointScopeId: null,
      startedAt: now,
      completedAt: null,
    },
  });
  yield* projections.apply({
    id: EventId.make(`${scope}:attempt-1`),
    type: "run-attempt.created",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededAttemptId,
      runId: seededRunId,
      attemptOrdinal: 1,
      rootNodeId: seededRoot,
      providerInstanceId: instanceId,
      providerThreadId: seededProviderThreadId,
      providerTurnId: seededTurnId,
      reason: "initial",
      status: "running",
      startedAt: now,
      completedAt: null,
    },
  });
  yield* projections.apply({
    id: EventId.make(`${scope}:turn`),
    type: "provider-turn.updated",
    threadId: seededThreadId,
    occurredAt: now,
    payload: {
      id: seededTurnId,
      providerThreadId: seededProviderThreadId,
      nodeId: seededRoot,
      runAttemptId: seededAttemptId,
      nativeTurnRef: { driver: adapter.driver, nativeId: `turn:${scope}`, strength: "strong" },
      ordinal: 1,
      status: "running",
      startedAt: now,
      completedAt: null,
    },
  });

  const record = (commandId: string, nodeId: NodeId, turnItemId: TurnItemId) =>
    orchestrator.dispatch({
      type: "secret_request.record",
      commandId: CommandId.make(commandId),
      threadId: seededThreadId,
      runId: seededRunId,
      nodeId,
      turnItemId,
      label: "Booking details",
      reason: "To check the passenger in.",
      secretStatus: "pending" as const,
    });
  const readCard = (id: TurnItemId) =>
    projections
      .getThreadRecords(seededThreadId, ["turnItems"], {
        turnItemTypes: ["secret_request"],
        messageRoles: [],
      })
      .pipe(
        Effect.map((records) => {
          const item = records.turnItems.find((candidate) => candidate.id === id);
          return item?.type === "secret_request" ? item : undefined;
        }),
      );
  return {
    threadId: seededThreadId,
    runId: seededRunId,
    rootNodeId: seededRoot,
    turnId: seededTurnId,
    record,
    readCard,
  };
});

// bottega: A failed steer or an interrupted continuation must leave the original message safe.
it.effect.each(["steer", "resume"] as const)("keeps unverified messages queued on %s", (action) => {
  const quiescence = Quiescence.makeController();
  const current = { instanceId, driver: adapter.driver, models: [] };
  const previous = {
    ...adapter,
    recipientSnapshot: Effect.succeed({
      ...current,
      auth: { endpoint: "https://old.example.org" },
    }),
  };
  const adapters: Array<typeof adapter> = [previous];
  return Effect.gen(function* () {
    const host = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const seeded = yield* seedRunningTurn("verify-queue", true);
    const replacement = { ...adapter, recipientSnapshot: Effect.succeed(current) };
    adapters[0] = replacement;
    const approvedAi = { service: aiRecipient([current], modelSelection)!.id, helpers: [] };
    const send = {
      type: "message.dispatch",
      threadId: seeded.threadId,
      attachments: [],
      createdBy: "user",
      creationSource: "mobile",
    } as const;
    yield* host.dispatch({
      ...send,
      ...(action === "resume" && {
        scheduledTaskId: ScheduledTaskId.make("task:paused"),
        creationSource: "server" as const,
      }),
      commandId: CommandId.make("queue:verify"),
      messageId: MessageId.make("message:verify"),
      text: "Follow up",
      dispatchMode: { type: "queue_after_active" },
    });
    const read = () => host.getThreadProjection(seeded.threadId);
    const initial = yield* read();
    const queued = initial.runs.find((r) => r.status === "queued")!;
    const message = initial.messages.find((item) => item.id === queued.userMessageId)!;
    const approvedQueue = {
      messages: [
        {
          id: message.id,
          updatedAt: DateTime.toEpochMillis(message.updatedAt),
          service: approvedAi.service,
        },
      ],
      helpers: [],
    };
    if (action === "steer") {
      const promoted = yield* host
        .dispatch({
          type: "queued-message.promote-to-steer",
          commandId: CommandId.make("promote:verify"),
          threadId: seeded.threadId,
          queuedRunId: queued.id,
          targetRunId: seeded.runId,
          approvedQueue,
        })
        .pipe(Effect.result);
      assert.equal(promoted._tag, "Failure");
      assert.equal((yield* read()).runs.find((r) => r.id === queued.id)?.status, "queued");
      return;
    }
    const source = initial.runs.find((r) => r.id === seeded.runId)!;
    for (const run of [
      { ...source, status: "interrupted" as const, completedAt: now },
      { ...queued, queueHeld: true },
    ]) {
      yield* projections.apply({
        id: EventId.make(`hold:${run.id}`),
        type: "run.updated",
        threadId: seeded.threadId,
        occurredAt: now,
        payload: run,
      });
    }
    yield* host.dispatch({
      ...send,
      commandId: CommandId.make("continue:verify"),
      messageId: MessageId.make("message:continue"),
      text: "",
      dispatchMode: { type: "start_immediately" },
      manualContinuationOfRunId: source.id,
      approvedAi,
    });
    const held = () =>
      read().pipe(Effect.map((state) => state.runs.find((r) => r.id === queued.id)?.queueHeld));
    assert.isTrue(yield* held());
    const resume = { type: "queue.resume", threadId: seeded.threadId } as const;
    const stale = yield* host
      .dispatch({
        ...resume,
        commandId: CommandId.make("stale:verify"),
        approvedQueue: { messages: [], helpers: [] },
      })
      .pipe(Effect.result);
    assert.equal(stale._tag, "Failure");
    assert.isTrue(yield* held());
    // bottega: A failed resume must not release unattended work when the continuation finishes.
    const continuation = (yield* read()).runs.find(
      (r) => r.manualContinuationOfRunId === source.id,
    )!;
    yield* (yield* EventSink.EventSinkV2).write({
      events: [
        {
          id: EventId.make("complete:verify"),
          type: "run.updated",
          threadId: seeded.threadId,
          runId: continuation.id,
          occurredAt: now,
          payload: { ...continuation, status: "completed", startedAt: now, completedAt: now },
        },
      ],
    });
    yield* quiescence.awaitIdle;
    assert.isTrue(yield* held());
    yield* host.dispatch({ ...resume, commandId: CommandId.make("resume:verify"), approvedQueue });
    assert.isNotTrue(yield* held());
    assert.deepEqual(
      (yield* read()).messages.find((item) => item.id === message.id)?.approvedAi,
      approvedAi,
    );
  }).pipe(
    Effect.provide(
      testLayer(adapters).pipe(
        Layer.provide(Layer.succeed(Quiescence.Quiescence, quiescence.tracker)),
      ),
    ),
  );
});

/**
 * A pending secret card must stay closable after a steering restart replaces the
 * run's root node: the call that opened it only ever carries the card's own node,
 * so rejecting that node wedges the card open forever.
 */
it.effect("closes a secret card recorded under an earlier root after a steering restart", () =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const { record, readCard } = yield* seedRunningTurn("secret-request-record");

    yield* record("secret-request-record:open", originalRoot, cardId);
    const opened = yield* readCard(cardId);
    assert.equal(opened?.secretStatus, "pending");
    assert.equal(opened?.providerTurnId, originalTurnId);

    // The user steers while the card waits: the run's root moves to a new attempt.
    yield* projections.apply({
      id: EventId.make("secret-request-record:run-steered"),
      type: "run.updated",
      threadId,
      occurredAt: now,
      payload: {
        id: runId,
        threadId,
        ordinal: 1,
        providerInstanceId: instanceId,
        modelSelection,
        providerThreadId,
        userMessageId: messageId,
        rootNodeId: steeredRoot,
        activeAttemptId: steeredAttemptId,
        status: "starting",
        requestedAt: now,
        startedAt: now,
        completedAt: null,
        checkpointId: null,
        contextHandoffId: null,
      },
    });
    yield* projections.apply({
      id: EventId.make("secret-request-record:attempt-2"),
      type: "run-attempt.created",
      threadId,
      occurredAt: now,
      payload: {
        id: steeredAttemptId,
        runId,
        attemptOrdinal: 2,
        rootNodeId: steeredRoot,
        providerInstanceId: instanceId,
        providerThreadId,
        providerTurnId: null,
        reason: "steering_restart",
        status: "pending",
        startedAt: null,
        completedAt: null,
      },
    });

    // The waiting call only carries the card's own node; closing must still work.
    yield* orchestrator.dispatch({
      type: "secret_request.record",
      commandId: CommandId.make("secret-request-record:close"),
      threadId,
      runId,
      nodeId: originalRoot,
      turnItemId: cardId,
      label: "Booking details",
      reason: "To check the passenger in.",
      secretStatus: "cancelled" as const,
    });
    const cancelled = yield* readCard(cardId);
    assert.equal(cancelled?.secretStatus, "cancelled");
    assert.equal(cancelled?.status, "cancelled");
    // Closing through the card's own node keeps the identity it was asked with,
    // even though the run's active attempt has no provider turn of its own.
    assert.equal(cancelled?.nodeId, originalRoot);
    assert.equal(cancelled?.providerTurnId, originalTurnId);

    // A new card may not be opened under the stale root.
    const stale = yield* Effect.flip(
      record("secret-request-record:stale-open", originalRoot, staleCardId),
    );
    assert.match(String((stale as { cause?: unknown }).cause ?? ""), /is not the root of run/);
  }).pipe(Effect.provide(layerTest)),
);

it.effect(
  "dismisses pending secret cards on user steers, restarts, and interrupts, keeps them on queued or automatic steers, and awaits steer settlement",
  () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const outbox = yield* EffectOutbox.EffectOutboxV2;
      const seeded = yield* seedRunningTurn("secret-steer-dismiss", true);

      // Queued messages, agent steers, and scheduled steers leave the pending card open;
      // promoting the queued message to a user steer dismisses it immediately.
      const promotedCard = TurnItemId.make("turn-item:secret:promoted");
      yield* seeded.record("open:promoted", seeded.rootNodeId, promotedCard);
      assert.isNotNull(
        (yield* orchestrator.getThreadShell(seeded.threadId))?.pendingRuntimeRequest,
      );

      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("queue-while-secret"),
        threadId: seeded.threadId,
        messageId: MessageId.make("message:queued"),
        text: "after this, check the lights",
        attachments: [],
        dispatchMode: { type: "queue_after_active" },
        createdBy: "user",
        creationSource: "web",
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("agent-steer-while-secret"),
        threadId: seeded.threadId,
        messageId: MessageId.make("message:agent-steer"),
        text: "background agent update",
        attachments: [],
        dispatchMode: { type: "steer_active", targetRunId: seeded.runId },
        createdBy: "agent",
        creationSource: "mcp",
      });
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("scheduled-steer-while-secret"),
        threadId: seeded.threadId,
        messageId: MessageId.make("message:scheduled-steer"),
        text: "scheduled reminder",
        attachments: [],
        dispatchMode: { type: "steer_active", targetRunId: seeded.runId },
        createdBy: "user",
        creationSource: "server",
        scheduledTaskId: ScheduledTaskId.make("task:scheduled-secret"),
      });
      assert.equal((yield* seeded.readCard(promotedCard))?.secretStatus, "pending");

      const queuedRun = (yield* orchestrator.getThreadProjection(seeded.threadId)).runs.find(
        (run) => run.status === "queued",
      )!;
      yield* orchestrator.dispatch({
        type: "queued-message.promote-to-steer",
        commandId: CommandId.make("promote-steer"),
        threadId: seeded.threadId,
        queuedRunId: queuedRun.id,
        targetRunId: seeded.runId,
      });
      assert.equal((yield* seeded.readCard(promotedCard))?.secretStatus, "cancelled");
      assert.isNull((yield* orchestrator.getThreadShell(seeded.threadId))?.pendingRuntimeRequest);

      // Direct active user steer dismisses the card and `awaitActiveSteerDelivery` waits until settled.
      const directCard = TurnItemId.make("turn-item:secret:direct");
      yield* seeded.record("open:direct", seeded.rootNodeId, directCard);
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("direct-steer"),
        threadId: seeded.threadId,
        messageId: MessageId.make("message:direct-steer"),
        text: "im signed into it with google",
        attachments: [],
        dispatchMode: { type: "steer_active", targetRunId: seeded.runId },
        createdBy: "user",
        creationSource: "web",
      });
      assert.equal((yield* seeded.readCard(directCard))?.secretStatus, "cancelled");
      assert.isNull((yield* orchestrator.getThreadShell(seeded.threadId))?.pendingRuntimeRequest);

      const waiter = yield* orchestrator
        .awaitActiveSteerDelivery(seeded.threadId)
        .pipe(Effect.forkChild({ startImmediately: true }));
      yield* Effect.yieldNow;
      assert.isUndefined(waiter.pollUnsafe());
      const cancelledIds = yield* outbox.cancelUnsettled({
        threadId: seeded.threadId,
        effectTypes: ["provider-turn.steer"],
        reason: "settled in test",
      });
      assert.isAbove(cancelledIds.length, 0);
      yield* outbox.signalCancellations(cancelledIds);
      yield* Fiber.join(waiter);

      // Interrupt-restart steer dismisses pending cards before the worker runs.
      const restartCard = TurnItemId.make("turn-item:secret:restart");
      yield* seeded.record("open:restart", seeded.rootNodeId, restartCard);
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make("restart-steer"),
        threadId: seeded.threadId,
        messageId: MessageId.make("message:restart-steer"),
        text: "start over with google",
        attachments: [],
        dispatchMode: { type: "restart_active", targetRunId: seeded.runId },
        createdBy: "user",
        creationSource: "web",
      });
      assert.equal((yield* seeded.readCard(restartCard))?.secretStatus, "cancelled");

      // `run.interrupt` (Stop or interrupt-then-queue restart) also dismisses pending cards.
      const interrupted = yield* seedRunningTurn("secret-interrupt-dismiss");
      const interruptCard = TurnItemId.make("turn-item:secret:interrupt");
      yield* interrupted.record("open:interrupt", interrupted.rootNodeId, interruptCard);
      yield* orchestrator.dispatch({
        type: "run.interrupt",
        commandId: CommandId.make("interrupt-while-secret"),
        threadId: interrupted.threadId,
        runId: interrupted.runId,
        reason: "user_stop",
      });
      assert.equal((yield* interrupted.readCard(interruptCard))?.secretStatus, "cancelled");
      assert.isNull(
        (yield* orchestrator.getThreadShell(interrupted.threadId))?.pendingRuntimeRequest,
      );
      yield* orchestrator.awaitActiveSteerDelivery(interrupted.threadId);
    }).pipe(Effect.provide(layerTest)),
);
