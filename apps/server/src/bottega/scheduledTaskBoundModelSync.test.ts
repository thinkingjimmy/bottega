/**
 * [INPUT]: ScheduledTaskHarness, ScheduledTaskService, ThreadManagementService, and bound-thread upsert inputs.
 * [OUTPUT]: Server integration tests covering explicit bound-thread model sync, untouched preservation, preflight and adapter-transition refusals, rollback safety, and runtime bound-thread safety.
 * [POS]: Server verification suite for scheduled-task bound-thread bidirectional model synchronization.
 * [PROTOCOL]: Update this header when making changes.
 */

import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  EventId,
  ProjectId,
  ProviderSessionId,
  RunId,
  ScheduledTaskId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import {
  type CapturedTurn,
  makeCapturingCodexAdapter,
} from "../../testkit/CapturingCodexAdapter.ts";
import { makeProviderSession, makeRun, makeThread } from "../../testkit/PersistenceFixtures.ts";
import { makeScheduledTaskServiceLayer } from "../../testkit/ScheduledTaskHarness.ts";
import { ClaudeProviderCapabilities } from "../orchestration-v2/Adapters/ClaudeAdapterSupport.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EffectWorker from "../orchestration-v2/EffectWorker.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import { runUpsertWithBoundModelSync } from "./scheduledTaskBoundModelSync.ts";

const projectId = ProjectId.make("project:bound-sync");
const codexInstanceId = ProviderInstanceId.make("codex");
const codexAltInstanceId = ProviderInstanceId.make("codex-alt");
const claudeInstanceId = ProviderInstanceId.make("claudeAgent");
const acpLockedInstanceId = ProviderInstanceId.make("acp-locked");

const claudeAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId: claudeInstanceId,
  driver: ProviderDriverKind.make("claudeAgent"),
  getCapabilities: () => Effect.succeed(ClaudeProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("unused"),
};

const seedThread = (threadId: ThreadId, overrides: Parameters<typeof makeThread>[2] = {}) =>
  Effect.gen(function* () {
    const eventSink = yield* EventSink.EventSinkV2;
    const now = yield* DateTime.now;
    yield* eventSink.write({
      events: [
        {
          id: EventId.make(`seed:thread:${threadId}:${DateTime.toEpochMillis(now)}`),
          type: "thread.created",
          threadId,
          occurredAt: now,
          payload: makeThread(threadId, now, { projectId, ...overrides }),
        },
      ],
    });
  });

function baseUpsert(overrides: Partial<ScheduledTaskUpsertInput> = {}): ScheduledTaskUpsertInput {
  return {
    id: ScheduledTaskId.make("task:bound-sync"),
    title: "Daily summary",
    prompt: "Summarize open pull requests",
    enabled: true,
    schedule: { type: "interval", everyMs: 60_000 },
    projectId,
    threadId: null,
    workspaceStrategy: { type: "root" },
    modelSelection: { instanceId: codexInstanceId, model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    ...overrides,
  };
}

it.effect(
  "syncs an explicit bound-thread model edit (including options and cross-provider) without overwriting untouched threads",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const threadId = ThreadId.make("thread:sync-happy");
      const codexAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId: codexInstanceId,
        driver: ProviderDriverKind.make("codex"),
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: () => Effect.die("unused"),
      };
      const layer = makeScheduledTaskServiceLayer({
        sql,
        adapters: [codexAdapter, claudeAdapter],
      });

      yield* Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const initialSelection: ModelSelection = {
          instanceId: codexInstanceId,
          model: "gpt-5.4",
          options: [{ id: "reasoningEffort", value: "low" }],
        };
        yield* seedThread(threadId, {
          providerInstanceId: codexInstanceId,
          modelSelection: initialSelection,
        });

        // Create two tasks bound to the same thread without touching its model.
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:a"),
            threadId,
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.2" },
          }),
        );
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:b"),
            threadId,
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.2" },
          }),
        );
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadId))?.modelSelection,
          initialSelection,
        );

        // Explicitly changing model + effort on Task A updates the shared bound thread.
        const updatedSameProvider: ModelSelection = {
          instanceId: codexInstanceId,
          model: "gpt-5.5",
          options: [{ id: "reasoningEffort", value: "high" }],
        };
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:a"),
            requireExisting: true,
            threadId,
            modelSelection: updatedSameProvider,
            syncBoundThreadModel: true,
          }),
        );
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadId))?.modelSelection,
          updatedSameProvider,
        );

        // Editing Task B's prompt without syncBoundThreadModel keeps the thread's latest model intact.
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:b"),
            requireExisting: true,
            prompt: "Updated prompt only",
            threadId,
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.1-stale" },
          }),
        );
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadId))?.modelSelection,
          updatedSameProvider,
        );

        // Explicitly switching provider on an idle bound thread updates the thread to Claude.
        const switchedToClaude: ModelSelection = {
          instanceId: claudeInstanceId,
          model: "claude-sonnet-4-6",
          options: [{ id: "effort", value: "high" }],
        };
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:a"),
            requireExisting: true,
            threadId,
            modelSelection: switchedToClaude,
            syncBoundThreadModel: true,
          }),
        );
        const afterSwitch = yield* threadManagement.getThreadShell(threadId);
        assert.equal(afterSwitch?.providerInstanceId, claudeInstanceId);
        assert.deepEqual(afterSwitch?.modelSelection, switchedToClaude);

        // Unbinding with syncBoundThreadModel: true must not overwrite the previously bound thread.
        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:a"),
            requireExisting: true,
            threadId: null,
            unbindThread: true,
            threadMode: "new_thread",
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.4" },
            syncBoundThreadModel: true,
          }),
        );
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadId))?.modelSelection,
          switchedToClaude,
        );
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "preserves the bound-thread runtime invariant: bound runs still follow the thread's current model instead of the task's stored snapshot",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const threadId = ThreadId.make("thread:runtime-invariant");
      const capturedTurns = yield* Ref.make<ReadonlyArray<CapturedTurn>>([]);
      const threadCurrentModel: ModelSelection = {
        instanceId: codexInstanceId,
        model: "gpt-5.5",
        options: [{ id: "reasoningEffort", value: "high" }],
      };
      const layer = makeScheduledTaskServiceLayer({
        sql,
        adapters: [
          makeCapturingCodexAdapter(capturedTurns, {
            response: "done",
            modelSelection: threadCurrentModel,
          }),
        ],
      });

      yield* Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const effectWorker = yield* EffectWorker.OrchestrationEffectWorkerV2;
        yield* seedThread(threadId, {
          providerInstanceId: codexInstanceId,
          modelSelection: { instanceId: codexInstanceId, model: "gpt-5.4" },
        });
        const { task } = yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:runtime-invariant"),
            threadId,
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.2-old" },
          }),
        );

        // User switches the thread's model directly in chat before the task fires.
        yield* threadManagement.dispatch({
          type: "thread.model-selection.set",
          commandId: CommandId.make("cmd:chat-model-change"),
          threadId,
          modelSelection: threadCurrentModel,
        });

        yield* service.runNow({ id: task.id });
        yield* effectWorker.drain();

        const turns = yield* Ref.get(capturedTurns);
        assert.equal(turns.length, 1);
        const { runs } = yield* threadManagement.getThreadRecords(threadId, ["runs"]);
        assert.equal(runs.length, 1);
        assert.deepEqual(runs[0]?.modelSelection, threadCurrentModel);
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadId))?.modelSelection,
          threadCurrentModel,
        );
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "refuses invalid preflights, adapter transition rejections, and invalid task saves without partial commits or notifications",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const archivedThreadId = ThreadId.make("thread:archived");
      const departedThreadId = ThreadId.make("thread:departed");
      const busyThreadId = ThreadId.make("thread:busy");
      const lockedHandoffThreadId = ThreadId.make("thread:no-handoff");
      const acpRejectThreadId = ThreadId.make("thread:acp-reject");
      let disabledInstance: ProviderInstanceId | null = null;
      const codexAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId: codexInstanceId,
        driver: ProviderDriverKind.make("codex"),
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: () => Effect.die("unused"),
      };
      const codexAltAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId: codexAltInstanceId,
        driver: ProviderDriverKind.make("codex"),
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: () => Effect.die("unused"),
      };
      const acpRejectAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId: acpLockedInstanceId,
        driver: ProviderDriverKind.make("acp"),
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () =>
          Effect.succeed({
            type: "reject",
            reason: "This session does not support switching models.",
          }),
        openSession: () => Effect.die("unused"),
      };
      const layer = makeScheduledTaskServiceLayer({
        sql,
        adapters: [codexAdapter, codexAltAdapter, claudeAdapter, acpRejectAdapter],
        decorateThreadManagement: (real) => ({
          ...real,
          isProviderInstanceEnabledForProject: (input) =>
            disabledInstance === input.instanceId
              ? Effect.succeed(false)
              : input.instanceId === codexAltInstanceId || input.instanceId === acpLockedInstanceId
                ? Effect.succeed(true)
                : real.isProviderInstanceEnabledForProject(input),
        }),
      });

      yield* Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const now = yield* DateTime.now;

        yield* seedThread(archivedThreadId, { archivedAt: now });
        yield* seedThread(departedThreadId, {
          handoff: {
            handoffId: "handoff-1",
            environmentId: EnvironmentId.make("remote-mac"),
            label: "Remote Mac",
            threadId: ThreadId.make("remote-thread"),
            state: "departed",
          },
        });
        yield* seedThread(busyThreadId);
        yield* seedThread(lockedHandoffThreadId);
        yield* seedThread(acpRejectThreadId, {
          providerInstanceId: acpLockedInstanceId,
          modelSelection: { instanceId: acpLockedInstanceId, model: "acp-v1" },
        });

        yield* eventSink.write({
          events: [
            {
              id: EventId.make("seed:busy:run"),
              type: "run.created",
              threadId: busyThreadId,
              occurredAt: now,
              payload: makeRun(busyThreadId, RunId.make("run:active"), now, { status: "running" }),
            },
            {
              id: EventId.make("seed:no-handoff:session"),
              type: "provider-session.attached",
              threadId: lockedHandoffThreadId,
              occurredAt: now,
              payload: makeProviderSession(ProviderSessionId.make("session:locked"), now, {
                status: "ready",
                capabilities: {
                  ...CodexProviderCapabilities,
                  sessions: {
                    ...CodexProviderCapabilities.sessions,
                    supportsProviderSwitchingViaHandoff: false,
                  },
                },
              }),
            },
            {
              id: EventId.make("seed:acp-reject:session"),
              type: "provider-session.attached",
              threadId: acpRejectThreadId,
              occurredAt: now,
              payload: makeProviderSession(ProviderSessionId.make("session:acp-locked"), now, {
                providerInstanceId: acpLockedInstanceId,
                status: "ready",
                capabilities: CodexProviderCapabilities,
              }),
            },
          ],
        });

        // 1. Archived thread: editing without syncBoundThreadModel succeeds, but syncing model fails.
        const archivedTask = yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:archived"),
            threadId: null,
          }),
        );
        yield* sql`UPDATE scheduled_tasks SET thread_id = ${archivedThreadId}, thread_mode = 'continue' WHERE task_id = ${archivedTask.task.id}`;
        yield* service.upsert(
          baseUpsert({
            id: archivedTask.task.id,
            requireExisting: true,
            title: "Still editable without model sync",
            threadId: archivedThreadId,
          }),
        );
        const archivedErr = yield* service
          .upsert(
            baseUpsert({
              id: archivedTask.task.id,
              requireExisting: true,
              title: "Must not commit on archived sync failure",
              threadId: archivedThreadId,
              modelSelection: { instanceId: codexInstanceId, model: "gpt-5.5" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(archivedErr.message, "archived");
        assert.equal(
          (yield* service.find(archivedTask.task.id))?.title,
          "Still editable without model sync",
        );

        // 2. Departed thread refuses model sync.
        const departedErr = yield* service
          .upsert(
            baseUpsert({
              id: ScheduledTaskId.make("task:departed"),
              threadId: departedThreadId,
              modelSelection: { instanceId: codexInstanceId, model: "gpt-5.5" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(departedErr.message, "moved");
        assert.isNull(yield* service.find(ScheduledTaskId.make("task:departed")));

        // 3. Disabled provider instance for project refuses model sync.
        disabledInstance = claudeInstanceId;
        const disabledErr = yield* service
          .upsert(
            baseUpsert({
              id: ScheduledTaskId.make("task:disabled-provider"),
              threadId: busyThreadId,
              modelSelection: { instanceId: claudeInstanceId, model: "claude-sonnet-4-6" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(disabledErr.message, "disabled");
        disabledInstance = null;

        // 4. Busy thread refuses ANY other instance (including same driver) without saving, while same-instance update succeeds.
        const busyAltErr = yield* service
          .upsert(
            baseUpsert({
              id: ScheduledTaskId.make("task:busy"),
              title: "Should not exist",
              threadId: busyThreadId,
              modelSelection: { instanceId: codexAltInstanceId, model: "gpt-5.5" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(busyAltErr.message, "current turn");
        assert.isNull(yield* service.find(ScheduledTaskId.make("task:busy")));

        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:busy"),
            threadId: busyThreadId,
            modelSelection: { instanceId: codexInstanceId, model: "gpt-5.5" },
            syncBoundThreadModel: true,
          }),
        );
        assert.equal(
          (yield* threadManagement.getThreadShell(busyThreadId))?.modelSelection.model,
          "gpt-5.5",
        );

        // 5. No-handoff session refuses switching to another instance (even same driver) in `continue` mode, but allows `fresh_session`.
        const handoffErr = yield* service
          .upsert(
            baseUpsert({
              id: ScheduledTaskId.make("task:no-handoff"),
              threadId: lockedHandoffThreadId,
              threadMode: "continue",
              modelSelection: { instanceId: codexAltInstanceId, model: "gpt-5.5" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(handoffErr.message, "does not support switching providers");

        yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:no-handoff-fresh"),
            threadId: lockedHandoffThreadId,
            threadMode: "fresh_session",
            modelSelection: { instanceId: claudeInstanceId, model: "claude-sonnet-4-6" },
            syncBoundThreadModel: true,
          }),
        );
        assert.equal(
          (yield* threadManagement.getThreadShell(lockedHandoffThreadId))?.providerInstanceId,
          claudeInstanceId,
        );

        // 6. Adapter rejects same-instance model transition after preflight: neither create nor update commits or publishes.
        const existingAcpTask = yield* service.upsert(
          baseUpsert({
            id: ScheduledTaskId.make("task:acp-existing"),
            title: "Original ACP task",
            threadId: acpRejectThreadId,
            modelSelection: { instanceId: acpLockedInstanceId, model: "acp-v1" },
          }),
        );
        const subscribed = yield* Deferred.make<void>();
        const notifications = yield* Ref.make(0);
        const subscriber = yield* service.subscribeList().pipe(
          Stream.runForEach(() =>
            Deferred.isDone(subscribed).pipe(
              Effect.flatMap((ready) =>
                ready
                  ? Ref.update(notifications, (count) => count + 1)
                  : Deferred.succeed(subscribed, undefined).pipe(Effect.asVoid),
              ),
            ),
          ),
          Effect.forkChild,
        );
        yield* Deferred.await(subscribed);

        const createRejectErr = yield* service
          .upsert(
            baseUpsert({
              id: undefined,
              title: "Must not duplicate on retry",
              threadId: acpRejectThreadId,
              modelSelection: { instanceId: acpLockedInstanceId, model: "acp-v2" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(createRejectErr.message, "does not support switching models");

        const updateRejectErr = yield* service
          .upsert(
            baseUpsert({
              id: existingAcpTask.task.id,
              requireExisting: true,
              title: "Changed title must not commit",
              threadId: acpRejectThreadId,
              modelSelection: { instanceId: acpLockedInstanceId, model: "acp-v2" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(updateRejectErr.message, "does not support switching models");

        yield* Effect.yieldNow;
        yield* Fiber.interrupt(subscriber);
        assert.equal(yield* Ref.get(notifications), 0);
        assert.equal((yield* service.find(existingAcpTask.task.id))?.title, "Original ACP task");
        const allTasks = yield* service.list();
        assert.isFalse(
          allTasks.tasks.some((entry) => entry.title === "Must not duplicate on retry"),
        );
        assert.equal(
          (yield* threadManagement.getThreadShell(acpRejectThreadId))?.modelSelection.model,
          "acp-v1",
        );

        // 7. Invalid task save (requireExisting on missing task) refuses before mutating the bound thread.
        const missingTaskErr = yield* service
          .upsert(
            baseUpsert({
              id: ScheduledTaskId.make("task:does-not-exist"),
              requireExisting: true,
              threadId: busyThreadId,
              modelSelection: { instanceId: codexInstanceId, model: "gpt-5.6" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(missingTaskErr.message, "not found");
        assert.equal(
          (yield* threadManagement.getThreadShell(busyThreadId))?.modelSelection.model,
          "gpt-5.5",
        );
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "rolls back the bound thread's model when a concurrent rebind or fiber interruption interrupts the commit",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const threadA = ThreadId.make("thread:rebind-a");
      const threadB = ThreadId.make("thread:rebind-b");
      const taskId = ScheduledTaskId.make("task:concurrent-rebind");
      const codexAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
        instanceId: codexInstanceId,
        driver: ProviderDriverKind.make("codex"),
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: () => Effect.die("unused"),
      };
      let simulateRebindAfterDispatch = false;
      const layer = makeScheduledTaskServiceLayer({
        sql,
        adapters: [codexAdapter],
        decorateThreadManagement: (real) => ({
          ...real,
          dispatch: (command) =>
            real.dispatch(command).pipe(
              Effect.tap(() =>
                simulateRebindAfterDispatch &&
                command.type === "thread.model-selection.set" &&
                command.threadId === threadA
                  ? Effect.gen(function* () {
                      simulateRebindAfterDispatch = false;
                      yield* sql`UPDATE scheduled_tasks SET thread_id = ${threadB} WHERE task_id = ${taskId}`.pipe(
                        Effect.orDie,
                      );
                    })
                  : Effect.void,
              ),
            ),
        }),
      });

      yield* Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const random = yield* SecureRandom.SecureRandom;
        const originalSelection: ModelSelection = {
          instanceId: codexInstanceId,
          model: "gpt-5.4",
          options: [{ id: "reasoningEffort", value: "low" }],
        };
        yield* seedThread(threadA, {
          providerInstanceId: codexInstanceId,
          modelSelection: originalSelection,
        });
        yield* seedThread(threadB, {
          providerInstanceId: codexInstanceId,
          modelSelection: originalSelection,
        });
        yield* service.upsert(
          baseUpsert({
            id: taskId,
            title: "Original title",
            threadId: threadA,
            modelSelection: originalSelection,
          }),
        );

        // 1. Concurrent rebind between model dispatch and SQLite commit rejects and rolls thread A back.
        simulateRebindAfterDispatch = true;
        const rebindErr = yield* service
          .upsert(
            baseUpsert({
              id: taskId,
              requireExisting: true,
              title: "Should not overwrite after rebind",
              threadId: threadA,
              modelSelection: { instanceId: codexInstanceId, model: "gpt-5.5" },
              syncBoundThreadModel: true,
            }),
          )
          .pipe(Effect.flip);
        assert.include(rebindErr.message, "destination thread changed");
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadA))?.modelSelection,
          originalSelection,
        );
        const persisted = yield* service.find(taskId);
        assert.equal(persisted?.threadId, threadB);
        assert.equal(persisted?.title, "Original title");

        // 2. Fiber interruption during commit after successful model dispatch rolls the thread back.
        const interruptedExit = yield* Effect.exit(
          runUpsertWithBoundModelSync({
            taskId: ScheduledTaskId.make("task:interrupt"),
            upsertInput: baseUpsert({
              id: ScheduledTaskId.make("task:interrupt"),
              threadId: threadA,
              modelSelection: { instanceId: codexInstanceId, model: "gpt-5.6" },
              syncBoundThreadModel: true,
            }),
            effectiveThreadId: threadA,
            initial: null,
            threadMode: "continue",
            taskChecks: {
              loadExistingTask: Effect.succeed(null),
              loadExistingWebhookSecret: Effect.succeed(null),
              resolveThreadMode: () => "continue",
              requireFutureOnce: () => Effect.void,
              webhookPolicyBlock: undefined,
            },
            random,
            threadManagement,
            commitTask: () => Effect.interrupt,
          }),
        );
        assert.isTrue(Exit.isFailure(interruptedExit));
        assert.deepEqual(
          (yield* threadManagement.getThreadShell(threadA))?.modelSelection,
          originalSelection,
        );
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
