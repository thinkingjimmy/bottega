/**
 * [INPUT]: Orchestration v2 project move proposal command/records (`project_move_request.record` and user `message.dispatch`), current timestamp, and turn-item ordinal allocator.
 * [OUTPUT]: Pure transition planners (`planProjectMoveRequestRecordTransition` and `planExpireWaitingProjectMoveProposals`) producing `turn-item.updated` event descriptors without embedding Bottega proposal logic inside inherited `Orchestrator.ts`.
 * [POS]: Owns the state-transition and user-message expiration rules for `project_move_request` turn items, invoked via single-call hooks in `Orchestrator.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NodeId, ProviderTurnId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2Command,
  OrchestrationV2InternalCommand,
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as DateTime from "effect/DateTime";

export type ProjectMoveRequestRecordCommand = Extract<
  OrchestrationV2InternalCommand,
  { readonly type: "project_move_request.record" }
>;

export type ProjectMoveRequestTurnItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "project_move_request" }
>;

export interface PlannedProjectMoveTurnItemEvent {
  readonly type: "turn-item.updated";
  readonly threadId: ThreadId;
  readonly runId?: RunId;
  readonly nodeId?: NodeId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly occurredAt: DateTime.Utc;
  readonly payload: ProjectMoveRequestTurnItem;
}

export type ProjectMoveRequestTransitionPlan =
  | { readonly kind: "noop" }
  | { readonly kind: "reject"; readonly reason: string }
  | { readonly kind: "emit"; readonly event: PlannedProjectMoveTurnItemEvent };

const ACTIVE_PROPOSAL_RUN_STATUSES = new Set([
  "preparing",
  "starting",
  "running",
  "waiting_approval",
  "interrupting",
  "cancelling",
]);

/**
 * Plans the `turn-item.updated` transition for a `project_move_request.record` command.
 */
export function planProjectMoveRequestRecordTransition(input: {
  readonly command: ProjectMoveRequestRecordCommand;
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly resolveProviderTurnId: (run: OrchestrationV2Run) => ProviderTurnId | null;
  readonly nextOrdinal: () => number;
  readonly now: DateTime.Utc;
}): ProjectMoveRequestTransitionPlan {
  const { command, now } = input;
  const run = input.runs.find((candidate) => candidate.id === command.runId);
  const existing = input.turnItems.find((item) => item.id === command.turnItemId);
  if (
    existing !== undefined &&
    (existing.type !== "project_move_request" || existing.runId !== command.runId)
  ) {
    return {
      kind: "reject",
      reason: `Turn item ${command.turnItemId} is not a project move proposal of run ${command.runId}.`,
    };
  }
  const isMatchingClaimRollback =
    existing !== undefined &&
    existing.moveStatus === "started" &&
    command.moveStatus === "expired" &&
    command.moveId !== undefined &&
    existing.moveId === command.moveId;
  if (
    existing !== undefined &&
    existing.moveStatus !== "pending" &&
    existing.moveStatus !== "waiting_turn_end" &&
    !isMatchingClaimRollback
  ) {
    if (
      command.moveStatus === "started" ||
      command.moveStatus === "declined" ||
      command.moveStatus === "waiting_turn_end"
    ) {
      return {
        kind: "reject",
        reason: "This project move proposal was already settled.",
      };
    }
    return { kind: "noop" };
  }
  if (existing === undefined && command.moveStatus === "started") {
    return {
      kind: "reject",
      reason: "Project move proposal does not exist.",
    };
  }
  if (
    command.moveStatus === "started" &&
    input.runs.some((candidate) => ACTIVE_PROPOSAL_RUN_STATUSES.has(candidate.status))
  ) {
    return {
      kind: "reject",
      reason: "Another run became active on this thread before the project move could start.",
    };
  }
  if (existing !== undefined && command.moveStatus === "pending") {
    return { kind: "noop" };
  }
  if (run === undefined) {
    return { kind: "reject", reason: `Run ${command.runId} does not exist.` };
  }
  if (existing === undefined && run.rootNodeId !== command.nodeId) {
    return {
      kind: "reject",
      reason: `Node ${command.nodeId} is not the root of run ${command.runId}.`,
    };
  }

  const nodeId = existing?.nodeId ?? command.nodeId;
  const active = command.moveStatus === "pending" || command.moveStatus === "waiting_turn_end";
  return {
    kind: "emit",
    event: {
      type: "turn-item.updated",
      threadId: command.threadId,
      runId: command.runId,
      ...(nodeId === null ? {} : { nodeId }),
      providerInstanceId: run.providerInstanceId,
      occurredAt: now,
      payload: {
        id: command.turnItemId,
        threadId: command.threadId,
        runId: command.runId,
        nodeId,
        providerThreadId: existing?.providerThreadId ?? run.providerThreadId,
        providerTurnId:
          existing === undefined ? input.resolveProviderTurnId(run) : existing.providerTurnId,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: existing?.ordinal ?? input.nextOrdinal(),
        status: active ? "waiting" : command.moveStatus === "started" ? "completed" : "cancelled",
        title: "Move this project",
        startedAt: existing?.startedAt ?? now,
        completedAt: active ? null : now,
        updatedAt: now,
        type: "project_move_request",
        requestId: existing?.requestId ?? command.requestId,
        projectId: existing?.projectId ?? command.projectId,
        ...(command.projectTitle !== undefined
          ? { projectTitle: command.projectTitle }
          : existing?.projectTitle !== undefined
            ? { projectTitle: existing.projectTitle }
            : {}),
        ...(command.targetEnvironmentId !== undefined
          ? { targetEnvironmentId: command.targetEnvironmentId }
          : existing?.targetEnvironmentId !== undefined
            ? { targetEnvironmentId: existing.targetEnvironmentId }
            : {}),
        ...(command.targetLabel !== undefined
          ? { targetLabel: command.targetLabel }
          : existing?.targetLabel !== undefined
            ? { targetLabel: existing.targetLabel }
            : {}),
        ...(command.reason !== undefined
          ? { reason: command.reason }
          : existing?.reason !== undefined
            ? { reason: existing.reason }
            : {}),
        ...(command.preflightFingerprint !== undefined
          ? { preflightFingerprint: command.preflightFingerprint }
          : existing?.preflightFingerprint !== undefined
            ? { preflightFingerprint: existing.preflightFingerprint }
            : {}),
        moveStatus: command.moveStatus,
        ...(command.acceptedTargetEnvironmentId !== undefined
          ? { acceptedTargetEnvironmentId: command.acceptedTargetEnvironmentId }
          : existing?.acceptedTargetEnvironmentId !== undefined
            ? { acceptedTargetEnvironmentId: existing.acceptedTargetEnvironmentId }
            : {}),
        ...(command.acceptedTargetLabel !== undefined
          ? { acceptedTargetLabel: command.acceptedTargetLabel }
          : existing?.acceptedTargetLabel !== undefined
            ? { acceptedTargetLabel: existing.acceptedTargetLabel }
            : {}),
        ...(command.acceptedStripGit !== undefined
          ? { acceptedStripGit: command.acceptedStripGit }
          : existing?.acceptedStripGit !== undefined
            ? { acceptedStripGit: existing.acceptedStripGit }
            : {}),
        ...(command.moveId !== undefined
          ? { moveId: command.moveId }
          : existing?.moveId !== undefined
            ? { moveId: existing.moveId }
            : {}),
        ...(command.failure !== undefined
          ? { failure: command.failure }
          : existing?.failure !== undefined
            ? { failure: existing.failure }
            : {}),
      },
    },
  };
}

/**
 * Plans expiration events for any `waiting_turn_end` project move proposal cards when a user sends
 * a new message to the thread.
 */
export function planExpireWaitingProjectMoveProposals(input: {
  readonly command: Extract<OrchestrationV2Command, { readonly type: "message.dispatch" }>;
  readonly thread: Pick<OrchestrationV2AppThread, "providerInstanceId">;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly now: DateTime.Utc;
}): ReadonlyArray<PlannedProjectMoveTurnItemEvent> {
  if (input.command.createdBy !== "user") return [];
  return input.turnItems
    .filter(
      (item): item is ProjectMoveRequestTurnItem =>
        item.type === "project_move_request" && item.moveStatus === "waiting_turn_end",
    )
    .map((item) => ({
      type: "turn-item.updated" as const,
      threadId: input.command.threadId,
      ...(item.runId === null ? {} : { runId: item.runId }),
      ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
      providerInstanceId: input.thread.providerInstanceId,
      occurredAt: input.now,
      payload: {
        ...item,
        status: "cancelled",
        completedAt: input.now,
        updatedAt: input.now,
        moveStatus: "expired",
        failure: "Cancelled because a new message was sent while waiting for the turn to finish.",
      },
    }));
}
