/**
 * [INPUT]: Scheduled task upsert inputs, bound thread state, pre-commit task context, commit callback, and ThreadManagementService.
 * [OUTPUT]: Interruption-safe coordinated preflight, task validation, dispatch, expected-binding commit guard, and failure/interruption rollback for bound-thread model sync.
 * [POS]: Bottega server logic keeping bound scheduled-task model edits coordinated with task persistence while preserving runtime bound-thread safety.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CommandId, type ScheduledTaskId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { isProviderNativeSubagentThread } from "@t3tools/contracts/orchestrationV2";
import {
  type ScheduledTask,
  ScheduledTaskError,
  type ScheduledTaskThreadMode,
  type ScheduledTaskUpsertInput,
} from "@t3tools/contracts/scheduledTask";
import { modelSelectionsEqual } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as SecureRandom from "effect/crypto/SecureRandom";

import { isActiveRun } from "../orchestration-v2/CommandPolicy.ts";
import type * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { userFacingDispatchErrorMessage } from "../orchestration-v2/UserFacingErrors.ts";
import { isSameSchedule } from "../scheduledTasks/Schedule.ts";

function syncError(message: string, taskId: ScheduledTaskId, cause?: unknown) {
  return new ScheduledTaskError({
    message,
    taskId,
    ...(cause === undefined ? {} : { cause }),
  });
}

function formatSyncFailureMessage(error: unknown): string {
  return (
    userFacingDispatchErrorMessage(error) ??
    (error instanceof Error && error.message.trim().length > 0
      ? error.message
      : "Could not update the bound thread's model.")
  );
}

/**
 * Resolves the thread whose model should be updated when an upsert explicitly asks for
 * `syncBoundThreadModel: true`, or null when the task is unbound, unbinding, or replaying an
 * already-created commandId.
 */
function resolveBoundModelSyncTarget(
  input: Pick<
    ScheduledTaskUpsertInput,
    | "id"
    | "commandId"
    | "syncBoundThreadModel"
    | "threadMode"
    | "unbindThread"
    | "threadId"
    | "projectId"
  >,
  initial: Pick<ScheduledTask, "threadId" | "projectId"> | null,
): ThreadId | null {
  if (input.syncBoundThreadModel !== true) return null;
  // Replaying an already-accepted idempotent create must not overwrite later model picks on the thread.
  if (input.id === undefined && input.commandId !== undefined && initial !== null) return null;
  if (input.threadMode === "new_thread" || input.unbindThread === true) return null;
  if (input.threadId != null) return input.threadId;
  if (initial !== null && initial.projectId === input.projectId && initial.threadId !== null) {
    return initial.threadId;
  }
  return null;
}

interface AppliedBoundThreadModelSync {
  readonly targetThreadId: ThreadId;
  readonly previousSelection: ModelSelection;
  readonly appliedSelection: ModelSelection;
}

export interface BoundModelSyncTaskChecks {
  readonly loadExistingTask: Effect.Effect<ScheduledTask | null, ScheduledTaskError>;
  readonly loadExistingWebhookSecret: Effect.Effect<string | null, ScheduledTaskError>;
  readonly resolveThreadMode: (
    existing: Pick<ScheduledTask, "threadId" | "threadMode"> | null,
  ) => ScheduledTaskThreadMode;
  readonly requireFutureOnce: (
    enabled: boolean,
    schedule: Extract<ScheduledTask["schedule"], { readonly type: "once" }>,
  ) => Effect.Effect<void, ScheduledTaskError>;
  readonly webhookPolicyBlock: string | undefined;
}

const validateTaskBeforeModelDispatch = Effect.fnUntraced(function* (input: {
  readonly taskId: ScheduledTaskId;
  readonly upsertInput: ScheduledTaskUpsertInput;
  readonly initial: ScheduledTask | null;
  readonly checks: BoundModelSyncTaskChecks;
}): Effect.fn.Return<ThreadId | null, ScheduledTaskError> {
  const { taskId, upsertInput, initial, checks } = input;
  const existingTask = yield* checks.loadExistingTask;
  if (upsertInput.requireExisting === true && existingTask === null) {
    return yield* syncError("Schedule task not found.", taskId);
  }
  const enabled =
    initial?.enabled === upsertInput.enabled && existingTask !== null
      ? existingTask.enabled
      : upsertInput.enabled;
  if (
    enabled &&
    upsertInput.schedule.type === "webhook" &&
    checks.webhookPolicyBlock !== undefined
  ) {
    return yield* syncError(checks.webhookPolicyBlock, taskId);
  }
  const threadMode = checks.resolveThreadMode(existingTask ?? initial);
  const keptThreadId =
    upsertInput.threadId ??
    (upsertInput.unbindThread === true ? null : (existingTask?.threadId ?? null));
  const movedOffThread =
    existingTask !== null &&
    existingTask.projectId !== upsertInput.projectId &&
    keptThreadId === existingTask.threadId;
  const resolvedThreadId = threadMode === "new_thread" || movedOffThread ? null : keptThreadId;
  if (upsertInput.schedule.type === "once") {
    const schedule: Extract<ScheduledTask["schedule"], { readonly type: "once" }> = {
      type: "once",
      runAt: DateTime.formatIso(DateTime.makeUnsafe(upsertInput.schedule.runAt)),
    };
    const scheduleUnchanged =
      existingTask !== null &&
      existingTask.enabled === enabled &&
      isSameSchedule(existingTask.schedule, schedule);
    if (!scheduleUnchanged) {
      yield* checks.requireFutureOnce(enabled, schedule);
    }
  }
  if (upsertInput.schedule.type === "webhook" && upsertInput.schedule.signature != null) {
    const existingSecret = existingTask === null ? null : yield* checks.loadExistingWebhookSecret;
    if (
      upsertInput.schedule.signature.secretRef === undefined &&
      upsertInput.schedule.signature.secret === undefined &&
      existingSecret === null
    ) {
      return yield* syncError("A webhook signature check needs a signing secret.", taskId);
    }
  }
  return resolvedThreadId;
});

const syncBoundThreadModelForUpsert = Effect.fn(
  "ScheduledTaskBoundModelSync.syncBoundThreadModelForUpsert",
)(function* (input: {
  readonly taskId: ScheduledTaskId;
  readonly upsertInput: ScheduledTaskUpsertInput;
  readonly effectiveThreadId: ThreadId | null;
  readonly initial: ScheduledTask | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly taskChecks: BoundModelSyncTaskChecks;
  readonly random: SecureRandom.SecureRandom["Service"];
  readonly threadManagement: ThreadManagementService.ThreadManagementService["Service"];
}): Effect.fn.Return<AppliedBoundThreadModelSync | null, ScheduledTaskError> {
  const threadId = resolveBoundModelSyncTarget(input.upsertInput, input.initial);
  if (threadId === null) return null;
  const { taskId, threadMode, threadManagement, random } = input;
  const { projectId, modelSelection } = input.upsertInput;
  const thread = yield* threadManagement
    .getThreadShell(threadId)
    .pipe(
      Effect.mapError((cause) =>
        syncError("Could not read the destination thread.", taskId, cause),
      ),
    );
  if (thread === null || thread.deletedAt !== null) {
    return yield* syncError("That thread no longer exists.", taskId);
  }
  if (thread.projectId !== projectId) {
    return yield* syncError("That thread belongs to a different project.", taskId);
  }
  if (thread.archivedAt !== null) {
    return yield* syncError(
      "That thread is archived. Unarchive it before changing its model.",
      taskId,
    );
  }
  if (thread.handoff?.state === "departed") {
    return yield* syncError("That thread moved to another environment.", taskId);
  }
  if (thread.handoff?.state === "pending" || thread.handoff?.state === "departing") {
    return yield* syncError(
      "That thread is moving to another environment. Try again once the move finishes.",
      taskId,
    );
  }
  if (isProviderNativeSubagentThread(thread)) {
    return yield* syncError("That thread is read-only and its model cannot be changed.", taskId);
  }
  const instanceEnabled = yield* threadManagement.isProviderInstanceEnabledForProject({
    projectId: thread.projectId,
    instanceId: modelSelection.instanceId,
  });
  if (!instanceEnabled) {
    return yield* syncError(
      `Provider instance "${modelSelection.instanceId}" is disabled for this project.`,
      taskId,
    );
  }
  if (modelSelectionsEqual(thread.modelSelection, modelSelection)) {
    return null;
  }
  const switchingInstance = thread.modelSelection.instanceId !== modelSelection.instanceId;
  if (switchingInstance) {
    const records = yield* threadManagement
      .getThreadRecords(threadId, ["runs", "providerSessions"])
      .pipe(
        Effect.mapError((cause) =>
          syncError("Could not read the destination thread.", taskId, cause),
        ),
      );
    if (records.runs.some(isActiveRun)) {
      return yield* syncError(
        "Wait for the current turn to finish before changing providers.",
        taskId,
      );
    }
    if (threadMode !== "fresh_session") {
      const liveSession = records.providerSessions.find(
        (session) =>
          session.providerInstanceId === thread.modelSelection.instanceId &&
          session.status !== "stopped" &&
          session.status !== "error",
      );
      if (
        liveSession !== undefined &&
        !liveSession.capabilities.sessions.supportsProviderSwitchingViaHandoff
      ) {
        return yield* syncError(
          "This thread does not support switching providers after it has started.",
          taskId,
        );
      }
    }
  }
  const resolvedThreadId = yield* validateTaskBeforeModelDispatch({
    taskId,
    upsertInput: { ...input.upsertInput, threadId: input.effectiveThreadId },
    initial: input.initial,
    checks: input.taskChecks,
  });
  if (resolvedThreadId !== threadId) {
    return null;
  }
  const previousSelection = thread.modelSelection;
  const commandId = CommandId.make(
    `scheduled-task-model-sync:${taskId}:${yield* random
      .uuidV4()
      .pipe(
        Effect.mapError((cause) =>
          syncError("Could not generate model sync command id.", taskId, cause),
        ),
      )}`,
  );
  yield* threadManagement
    .dispatch({
      type: "thread.model-selection.set",
      commandId,
      threadId,
      modelSelection,
    })
    .pipe(
      Effect.mapError((cause) => syncError(formatSyncFailureMessage(cause), taskId, cause)),
      Effect.asVoid,
    );
  return {
    targetThreadId: threadId,
    previousSelection,
    appliedSelection: modelSelection,
  };
});

/**
 * Best-effort compensation when the task transaction fails or is interrupted after the bound
 * thread's model was updated: restores the previous selection only if the thread still holds our
 * applied selection.
 */
const rollbackBoundThreadModelSync = Effect.fn(
  "ScheduledTaskBoundModelSync.rollbackBoundThreadModelSync",
)(function* (input: {
  readonly taskId: ScheduledTaskId;
  readonly applied: AppliedBoundThreadModelSync | null;
  readonly random: SecureRandom.SecureRandom["Service"];
  readonly threadManagement: ThreadManagementService.ThreadManagementService["Service"];
}) {
  if (input.applied === null) return;
  const { targetThreadId, previousSelection, appliedSelection } = input.applied;
  yield* Effect.gen(function* () {
    const current = yield* input.threadManagement.getThreadShell(targetThreadId);
    if (current === null || !modelSelectionsEqual(current.modelSelection, appliedSelection)) {
      return;
    }
    const commandId = CommandId.make(
      `scheduled-task-model-rollback:${input.taskId}:${yield* input.random.uuidV4()}`,
    );
    yield* input.threadManagement.dispatch({
      type: "thread.model-selection.set",
      commandId,
      threadId: targetThreadId,
      modelSelection: previousSelection,
    });
  }).pipe(
    Effect.catch((cause) =>
      Effect.logWarning(
        "Failed to roll back bound thread model after scheduled task save failure",
        {
          taskId: input.taskId,
          threadId: targetThreadId,
          cause,
        },
      ),
    ),
  );
});

/**
 * Coordinates bound-thread model dispatch with the scheduled-task transaction so adapter
 * transition rejections never commit or publish partial task writes, concurrent rebinds fail
 * inside the transaction, and failures or interruptions after model dispatch roll the thread back.
 */
export const runUpsertWithBoundModelSync = Effect.fn(
  "ScheduledTaskBoundModelSync.runUpsertWithBoundModelSync",
)(function* <A>(input: {
  readonly taskId: ScheduledTaskId;
  readonly upsertInput: ScheduledTaskUpsertInput;
  readonly effectiveThreadId: ThreadId | null;
  readonly initial: ScheduledTask | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly taskChecks: BoundModelSyncTaskChecks;
  readonly random: SecureRandom.SecureRandom["Service"];
  readonly threadManagement: ThreadManagementService.ThreadManagementService["Service"];
  readonly commitTask: (
    expectedBoundThreadId: ThreadId | null,
  ) => Effect.Effect<A, ScheduledTaskError>;
}): Effect.fn.Return<A, ScheduledTaskError> {
  return yield* Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const applied = yield* syncBoundThreadModelForUpsert({
        taskId: input.taskId,
        upsertInput: input.upsertInput,
        effectiveThreadId: input.effectiveThreadId,
        initial: input.initial,
        threadMode: input.threadMode,
        taskChecks: input.taskChecks,
        random: input.random,
        threadManagement: input.threadManagement,
      });
      return yield* restore(input.commitTask(applied?.targetThreadId ?? null)).pipe(
        Effect.onError(() =>
          rollbackBoundThreadModelSync({
            taskId: input.taskId,
            applied,
            random: input.random,
            threadManagement: input.threadManagement,
          }),
        ),
      );
    }),
  );
});
