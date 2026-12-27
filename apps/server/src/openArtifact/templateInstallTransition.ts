/**
 * [INPUT]: Orchestration V2 `template_install_request.record` commands, thread projection runs/turnItems, timestamps, and ordinal allocator.
 * [OUTPUT]: Pure transition planners for recording, settling, and dismissing `template_install_request` turn items without embedding Bottega logic inside inherited `Orchestrator.ts`.
 * [POS]: Single-call hook companion for `Orchestrator.ts`, matching `proposalTransition.ts` and `secret_request` semantics.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NodeId, ProviderTurnId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2InternalCommand,
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
  OrchestrationV2TurnItemStatus,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

export type TemplateInstallRequestRecordCommand = Extract<
  OrchestrationV2InternalCommand,
  { readonly type: "template_install_request.record" }
>;

export type TemplateInstallRequestTurnItem = Extract<
  OrchestrationV2TurnItem,
  { readonly type: "template_install_request" }
>;

export interface PlannedTemplateInstallTurnItemEvent {
  readonly type: "turn-item.updated";
  readonly threadId: ThreadId;
  readonly runId?: RunId;
  readonly nodeId?: NodeId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly occurredAt: DateTime.Utc;
  readonly payload: TemplateInstallRequestTurnItem;
}

export type TemplateInstallRequestTransitionPlan =
  | { readonly kind: "noop" }
  | { readonly kind: "reject"; readonly reason: string }
  | {
      readonly kind: "emit";
      readonly event: PlannedTemplateInstallTurnItemEvent;
      readonly unsnooze: boolean;
    };

function turnItemStatusForInstallStatus(
  installStatus: TemplateInstallRequestRecordCommand["installStatus"],
): OrchestrationV2TurnItemStatus {
  switch (installStatus) {
    case "pending":
      return "waiting";
    case "installed":
    case "auto_installed":
      return "completed";
    case "declined":
    case "cancelled":
      return "cancelled";
    case "failed":
      return "failed";
  }
}

function planTemplateInstallRequestRecordTransition(input: {
  readonly command: TemplateInstallRequestRecordCommand;
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly resolveProviderTurnId: (run: OrchestrationV2Run) => ProviderTurnId | null;
  readonly nextOrdinal: () => number;
  readonly now: DateTime.Utc;
}): TemplateInstallRequestTransitionPlan {
  const { command, now } = input;
  const run = input.runs.find((candidate) => candidate.id === command.runId);
  if (run === undefined) {
    return { kind: "reject", reason: `Run ${command.runId} was not found.` };
  }
  const existing = input.turnItems.find((item) => item.id === command.turnItemId);
  if (existing === undefined && run.rootNodeId !== command.nodeId) {
    return {
      kind: "reject",
      reason: `Node ${command.nodeId} is not the root of run ${command.runId}.`,
    };
  }
  if (existing !== undefined && existing.type !== "template_install_request") {
    return {
      kind: "reject",
      reason: `Turn item ${command.turnItemId} is not a template install request.`,
    };
  }
  if (existing !== undefined && existing.runId !== command.runId) {
    return {
      kind: "reject",
      reason: `Template install request ${command.turnItemId} belongs to another run.`,
    };
  }

  const unchanged =
    existing !== undefined &&
    (existing.installStatus !== "pending" || command.installStatus === "pending");
  if (unchanged) {
    return { kind: "noop" };
  }

  const nodeId = existing?.nodeId ?? command.nodeId;
  const pending = command.installStatus === "pending";
  const resolvedSha256 = command.sha256 ?? existing?.sha256;
  const resolvedInstalledVersion = command.installedVersion ?? existing?.installedVersion;
  const resolvedError = command.error ?? existing?.error;

  const payload: TemplateInstallRequestTurnItem = {
    id: command.turnItemId,
    threadId: command.threadId,
    runId: command.runId,
    nodeId,
    providerThreadId: existing === undefined ? run.providerThreadId : existing.providerThreadId,
    providerTurnId:
      existing === undefined ? input.resolveProviderTurnId(run) : existing.providerTurnId,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: existing?.ordinal ?? input.nextOrdinal(),
    status: turnItemStatusForInstallStatus(command.installStatus),
    title: command.name,
    startedAt: existing?.startedAt ?? now,
    completedAt: pending ? null : now,
    updatedAt: now,
    type: "template_install_request",
    entryKey: existing?.entryKey ?? command.entryKey,
    slug: existing?.slug ?? command.slug,
    name: existing?.name ?? command.name,
    version: existing?.version ?? command.version,
    base: existing?.base ?? command.base,
    repo: existing?.repo ?? command.repo,
    hostLabel: existing?.hostLabel ?? command.hostLabel,
    reason: existing?.reason ?? command.reason,
    safetySummary: existing?.safetySummary ?? command.safetySummary,
    ...(resolvedSha256 === undefined ? {} : { sha256: resolvedSha256 }),
    installStatus: command.installStatus,
    ...(resolvedInstalledVersion === undefined
      ? {}
      : { installedVersion: resolvedInstalledVersion }),
    ...(resolvedError === undefined ? {} : { error: resolvedError }),
  };

  return {
    kind: "emit",
    unsnooze: command.installStatus === "installed",
    event: {
      type: "turn-item.updated",
      threadId: command.threadId,
      runId: command.runId,
      ...(nodeId === null ? {} : { nodeId }),
      providerInstanceId: run.providerInstanceId,
      occurredAt: now,
      payload,
    },
  };
}

export const executeTemplateInstallRequestRecord = Effect.fn(
  "templateInstallTransition.executeTemplateInstallRequestRecord",
)(function* <
  TProjection extends {
    readonly thread: {
      readonly providerInstanceId: ProviderInstanceId;
      readonly snoozedUntil?: DateTime.Utc | null | undefined;
    };
    readonly runs: ReadonlyArray<OrchestrationV2Run>;
    readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  },
  TDispatchError,
  TProjError,
  TRet,
>(input: {
  readonly command: TemplateInstallRequestRecordCommand;
  readonly loadProjection: () => Effect.Effect<TProjection, TProjError>;
  readonly nextOrdinal: (
    projection: TProjection,
  ) => Effect.Effect<number, TProjError | TDispatchError>;
  readonly resolveProviderTurnId: (
    projection: TProjection,
    run: OrchestrationV2Run,
  ) => ProviderTurnId | null;
  readonly resumeSnooze: (
    thread: TProjection["thread"],
    now: DateTime.Utc,
  ) => Effect.Effect<TRet, TDispatchError>;
  readonly emitUnsnoozed: (
    payload: TRet,
    now: DateTime.Utc,
    providerInstanceId: ProviderInstanceId,
  ) => Effect.Effect<unknown, TDispatchError>;
  readonly emitTurnItem: (
    event: PlannedTemplateInstallTurnItemEvent,
  ) => Effect.Effect<unknown, TDispatchError>;
  readonly makeRejectError: (reason: string) => TDispatchError;
}) {
  const projection = yield* input.loadProjection();
  const now = yield* DateTime.now;
  const ordinal = yield* input.nextOrdinal(projection);
  const plan = planTemplateInstallRequestRecordTransition({
    command: input.command,
    runs: projection.runs,
    turnItems: projection.turnItems,
    resolveProviderTurnId: (run) => input.resolveProviderTurnId(projection, run),
    nextOrdinal: () => ordinal,
    now,
  });
  if (plan.kind === "reject") {
    return yield* Effect.fail(input.makeRejectError(plan.reason));
  }
  if (plan.kind === "emit") {
    if (plan.unsnooze && projection.thread.snoozedUntil != null) {
      const payload = yield* input.resumeSnooze(projection.thread, now);
      yield* input.emitUnsnoozed(payload, now, projection.thread.providerInstanceId);
    }
    yield* input.emitTurnItem(plan.event);
  }
});

export function planDismissPendingTemplateInstallRequests(input: {
  readonly threadId: ThreadId;
  readonly run: Pick<OrchestrationV2Run, "id" | "providerInstanceId">;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly now: DateTime.Utc;
}): ReadonlyArray<PlannedTemplateInstallTurnItemEvent> {
  return input.turnItems
    .filter(
      (item): item is TemplateInstallRequestTurnItem =>
        item.type === "template_install_request" && item.installStatus === "pending",
    )
    .map((item) => ({
      type: "turn-item.updated" as const,
      threadId: input.threadId,
      runId: input.run.id,
      ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
      providerInstanceId: input.run.providerInstanceId,
      occurredAt: input.now,
      payload: {
        ...item,
        status: "cancelled",
        installStatus: "cancelled",
        completedAt: input.now,
        updatedAt: input.now,
      },
    }));
}
