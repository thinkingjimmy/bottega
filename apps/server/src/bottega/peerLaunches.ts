/**
 * [INPUT]: A validated remote launch, the caller's request namespace and its original parent run.
 * [OUTPUT]: One durable request per caller key. Recover its first run or finish stopping it.
 * [POS]: Bridges the gap between a launch on another host and the local task receipt.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  CommandId,
  EnvironmentId,
  NodeId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  OrchestratorMcpFailure,
  OrchestratorMcpThreadListInput,
  OrchestratorMcpThreadListResult,
} from "@t3tools/contracts/orchestratorMcp";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import * as Tool from "effect/ai/Tool";
import * as SqlClient from "effect/sql/SqlClient";

import type { McpThreadInvocationScope } from "../mcp/McpInvocationContext.ts";
import { CommandReceiptStoreV2 } from "../orchestration-v2/CommandReceiptStore.ts";
import type { PeerForwarding } from "../peer/PeerForwarding.ts";
import { isUnconfirmedPeerCall } from "../peer/PeerMcpClient.ts";

const PendingLaunch = Schema.Struct({
  commandId: CommandId,
  requestNamespace: Schema.String,
  clientRequestId: Schema.String,
  parentThreadId: ThreadId,
  parentRunId: RunId,
  parentNodeId: NodeId,
  providerInstanceId: ProviderInstanceId,
  environmentId: EnvironmentId,
  projectId: ProjectId,
  task: Schema.String,
  title: Schema.optional(Schema.String),
  parentTitle: Schema.String,
  completionWake: Schema.Literals(["settled_only", "always"]),
  stopThreadId: Schema.optional(ThreadId),
});
export type PendingLaunch = typeof PendingLaunch.Type;
const encodePending = Schema.encodeEffect(Schema.fromJsonString(PendingLaunch));
const decodePending = Schema.decodeUnknownEffect(Schema.fromJsonString(PendingLaunch));

export interface ConfirmedLaunch {
  readonly threadId: ThreadId;
  readonly runId: RunId | null;
  readonly modelSelection: ModelSelection;
}

const listTool = Tool.make("t3_thread_list", {
  parameters: OrchestratorMcpThreadListInput,
  success: OrchestratorMcpThreadListResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
});

const storageFailure = () =>
  new OrchestratorMcpFailure({
    code: "orchestration_error",
    message: "Could not read or save the original delegation request. Do not start it again.",
  });
// Keep the request key after cleanup, without retaining the prompt or inventing a task id.
const stopped = JSON.stringify({ stopped: true });
const parentEnded = new OrchestratorMcpFailure({
  code: "parent_not_active",
  message: "The parent run ended before it could accept the task. The remote thread was stopped.",
});
const stopPending = new OrchestratorMcpFailure({
  code: "orchestration_error",
  message:
    "The remote task started, but its parent is no longer active. Bottega will retry stopping it. Do not launch it again.",
});
const notVisible = new OrchestratorMcpFailure({
  code: "orchestration_error",
  message: "The original task is not visible yet.",
});
const unavailable = new OrchestratorMcpFailure({
  code: "orchestration_error",
  message:
    "Task progress is temporarily unavailable. The original request is pending confirmation. Do not send it again.",
});

const recoveryFailure = (error: OrchestratorMcpFailure) =>
  error === parentEnded || error === stopPending ? error : unavailable;

export const makePeerLaunches = Effect.fn("PeerLaunches.make")(function* (
  here: EnvironmentId,
  forwarding: PeerForwarding["Service"],
  followers: Scope.Scope,
  followRetry: Schedule.Schedule<unknown>,
  record: (
    intent: PendingLaunch,
    launched: ConfirmedLaunch,
  ) => Effect.Effect<{ taskId: NodeId }, OrchestratorMcpFailure>,
) {
  const sql = yield* SqlClient.SqlClient;
  const receipts = yield* CommandReceiptStoreV2;
  const locks = yield* KeyedLock.make<string>();
  const read = (commandId: string) =>
    sql<{
      readonly environment_id: string;
      readonly parent_id: string;
      readonly fingerprint: string;
      readonly pending_json: string | null;
      readonly task_id: string | null;
    }>`SELECT * FROM bottega_peer_launches WHERE command_id = ${commandId}`.pipe(
      Effect.map(([row]) => row),
      Effect.mapError(storageFailure),
    );

  // The forwarder scopes both the lookup and the launch with the same namespace.
  const scopeFor = (intent: PendingLaunch): McpThreadInvocationScope => ({
    environmentId: here,
    requestNamespace: intent.requestNamespace,
    thread: {
      threadId: intent.parentThreadId,
      providerInstanceId: intent.providerInstanceId,
      providerSessionId: intent.requestNamespace,
    },
    client: undefined,
    capabilities: new Set(["orchestration"]),
    issuedAt: 0,
  });

  const savePending = (commandId: CommandId, pending: string) =>
    sql`UPDATE bottega_peer_launches SET pending_json = ${pending}
      WHERE command_id = ${commandId} AND task_id IS NULL`.pipe(Effect.mapError(storageFailure));

  const stop = Effect.fn("PeerLaunches.stop")(function* (
    intent: PendingLaunch,
    threadId: ThreadId,
  ) {
    yield* forwarding
      .interruptThread(scopeFor(intent), intent.environmentId, {
        threadId,
        stop: true,
        clientRequestId: `unrecorded:${threadId}`,
      })
      .pipe(
        // A transport error describes the stop, not the launch. Never suggest another launch.
        Effect.mapError((error) => (error.code === "orchestration_error" ? stopPending : error)),
      );
    yield* savePending(intent.commandId, stopped);
    return yield* parentEnded;
  });

  const bind = Effect.fn("PeerLaunches.bind")(function* (
    intent: PendingLaunch,
    launched: ConfirmedLaunch,
  ) {
    const result = yield* record(intent, launched).pipe(Effect.result);
    if (result._tag === "Failure") {
      // A lost local reply can hide a committed task. Only a durable rejection
      // proves that this parent can never own the confirmed launch.
      const receipt = yield* receipts
        .getByCommandId(intent.commandId)
        .pipe(Effect.mapError(storageFailure));
      if (
        Option.isNone(receipt) ||
        receipt.value.status !== "rejected" ||
        receipt.value.commandType !== "delegated_task.remote.request" ||
        receipt.value.threadId !== intent.parentThreadId
      ) {
        return yield* result.failure;
      }
      const pending = yield* encodePending({ ...intent, stopThreadId: launched.threadId }).pipe(
        Effect.mapError(storageFailure),
      );
      yield* savePending(intent.commandId, pending);
      return yield* stop(intent, launched.threadId);
    }
    yield* sql`UPDATE bottega_peer_launches SET task_id = ${result.success.taskId}, pending_json = NULL
      WHERE command_id = ${intent.commandId}`.pipe(Effect.mapError(storageFailure));
    return result.success;
  });

  const recover = Effect.fn("PeerLaunches.recover")(function* (intent: PendingLaunch) {
    if (intent.stopThreadId) return yield* stop(intent, intent.stopThreadId);
    if (isHidden("connect-delegation-retry")) return yield* unavailable;
    const scope = scopeFor(intent);
    const list = yield* forwarding.call(scope, listTool, intent.environmentId, {
      projectId: intent.projectId,
      clientRequestId: intent.clientRequestId,
      limit: 2,
    });
    // A read can beat the commit of the thread or its first run. Only retry an empty result.
    if (list.total === 0 && list.threads.length === 0) return yield* notVisible;
    const [match] = list.threads;
    if (
      list.total !== 1 ||
      list.threads.length !== 1 ||
      !match ||
      match.projectId !== intent.projectId ||
      match.delegatedFrom?.threadId !== intent.parentThreadId ||
      match.delegatedFrom.environmentId !== here
    )
      return yield* unavailable;
    const read = yield* forwarding.readThread(scope, intent.environmentId, {
      threadId: match.threadId,
      runLimit: 50,
      limit: 1,
    });
    const run = read.recentRuns.find((run) => run.ordinal === 1);
    if (
      read.thread.threadId !== match.threadId ||
      read.thread.projectId !== intent.projectId ||
      read.thread.delegatedFrom?.threadId !== intent.parentThreadId ||
      read.thread.delegatedFrom.environmentId !== here
    ) {
      return yield* unavailable;
    }
    if (!run) return yield* notVisible;
    return yield* bind(intent, {
      threadId: match.threadId,
      runId: run.runId,
      modelSelection: { instanceId: run.providerInstanceId, model: run.model },
    });
  });

  const resume = (commandId: string) =>
    locks.withLock(
      commandId,
      Effect.gen(function* () {
        const row = yield* read(commandId);
        if (row?.pending_json == null || row.pending_json === stopped) return;
        yield* recover(
          yield* decodePending(row.pending_json).pipe(Effect.mapError(storageFailure)),
        );
      }),
    );

  // Use the same lifetime and backoff as a recorded task. Neither startup nor a
  // duplicate client request can run the launch effect from this path.
  const following = new Set<string>();
  const followPending = (commandId: string) =>
    Effect.suspend(() => {
      if (following.has(commandId)) return Effect.void;
      following.add(commandId);
      return resume(commandId).pipe(
        Effect.retry({
          schedule: followRetry,
          while: (failure) => failure !== unavailable && failure.code === "orchestration_error",
        }),
        Effect.ignore,
        Effect.ensuring(
          Effect.sync(() => {
            following.delete(commandId);
          }),
        ),
        Effect.forkIn(followers),
        Effect.asVoid,
      );
    });

  const previous = Effect.fn("PeerLaunches.previous")(function* (
    commandId: CommandId,
    environmentId: EnvironmentId,
    parentThreadId: ThreadId,
    fingerprint: string,
  ) {
    const row = yield* read(commandId);
    if (!row) return null;
    if (
      row.environment_id !== environmentId ||
      row.parent_id !== parentThreadId ||
      row.fingerprint !== fingerprint
    ) {
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message:
          "This request ID belongs to a different task. Keep the original computer and request.",
      });
    }
    if (row.task_id !== null) return { taskId: NodeId.make(row.task_id) };
    if (row.pending_json === stopped) return yield* parentEnded;
    const intent = yield* decodePending(row.pending_json).pipe(Effect.mapError(storageFailure));
    return yield* recover(intent).pipe(Effect.mapError(recoveryFailure));
  });

  const submit = (
    intent: PendingLaunch,
    fingerprint: string,
    launch: Effect.Effect<ConfirmedLaunch, OrchestratorMcpFailure>,
  ) =>
    locks.withLock(
      intent.commandId,
      Effect.gen(function* () {
        const saved = yield* sql`INSERT INTO bottega_peer_launches
      (command_id, environment_id, parent_id, fingerprint, pending_json)
      VALUES (${intent.commandId},${intent.environmentId},${intent.parentThreadId},${fingerprint},${yield* encodePending(intent).pipe(Effect.mapError(storageFailure))})
      ON CONFLICT(command_id) DO NOTHING RETURNING command_id`.pipe(
          Effect.mapError(storageFailure),
        );
        if (!saved.length) {
          const prior = yield* previous(
            intent.commandId,
            intent.environmentId,
            intent.parentThreadId,
            fingerprint,
          );
          if (!prior) return yield* storageFailure();
          return prior;
        }
        const result = yield* Effect.result(launch);
        if (result._tag === "Success") return yield* bind(intent, result.success);
        if (isUnconfirmedPeerCall(result.failure)) {
          return yield* recover(intent).pipe(Effect.mapError(recoveryFailure));
        }
        // An explicit refusal or a failure before submission cannot have started a task.
        yield* sql`DELETE FROM bottega_peer_launches WHERE command_id = ${intent.commandId}`.pipe(
          Effect.mapError(storageFailure),
        );
        return yield* result.failure;
      }).pipe(Effect.onError(() => followPending(intent.commandId))),
    );

  const outstanding = sql<{
    command_id: string;
  }>`SELECT command_id FROM bottega_peer_launches WHERE task_id IS NULL AND pending_json <> ${stopped}`.pipe(
    Effect.map((rows) => rows.map((row) => row.command_id)),
    Effect.mapError(storageFailure),
  );
  return {
    submit,
    followPending,
    outstanding,
    lookup: (
      commandId: CommandId,
      environmentId: EnvironmentId,
      parentThreadId: ThreadId,
      fingerprint: string,
    ) => locks.withLock(commandId, previous(commandId, environmentId, parentThreadId, fingerprint)),
  };
});
