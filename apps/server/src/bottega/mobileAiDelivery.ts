/**
 * [INPUT]: The snapshot of the adapter that owns a session and a message's approved service.
 * [OUTPUT]: Delivery checks against the selected instance, even when a provider ID is reused.
 * [POS]: The host side of iOS recipient checks for queued, started and steered messages.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderSessionManagerV2Shape } from "../orchestration-v2/ProviderSessionManager.ts";
import type { OrchestratorDispatchError } from "../orchestration-v2/Orchestrator.ts";
import type { ProviderAdapterRegistryV2Shape } from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as DateTime from "effect/DateTime";
import {
  mobileGenerationFailure,
  allowsAiService,
  approvedAiFields,
  type AiService,
  type ApprovedAi,
  type ApprovedQueue,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import type { ThreadManagementService } from "../orchestration-v2/ThreadManagementService.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import * as Effect from "effect/Effect";

export interface DeliverySource {
  readonly recipientSnapshot?: Effect.Effect<AiService> | undefined;
}

export const permitsDelivery = Effect.fnUntraced(function* (
  source: DeliverySource,
  approval: ApprovedAi | undefined,
  selection: ModelSelection,
  replacement?: ModelSelection,
) {
  if (!approval) return true;
  if (!source.recipientSnapshot) return false;
  const providers = [yield* source.recipientSnapshot];
  const services = [approval.service];
  return (
    allowsAiService(services, providers, selection) &&
    (!replacement || allowsAiService(services, providers, replacement))
  );
});

// Keep the original flat model JSON readable by hosts that predate recipient limits.
const decodeStored = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeSelection = Schema.decodeUnknownEffect(ScheduledTask.fields.modelSelection);
const decodeLimit = Schema.decodeUnknownEffect(Schema.Struct(approvedAiFields));
export const decodeScheduledSelection = Effect.fnUntraced(function* (json: string) {
  const stored = yield* decodeStored(json);
  return {
    modelSelection: yield* decodeSelection(stored),
    approvedAi: (yield* decodeLimit(stored)).approvedAi,
  };
});
export const encodeScheduledSelection = ({
  modelSelection,
  approvedAi,
}: Pick<ScheduledTask, "modelSelection" | "approvedAi">) =>
  JSON.stringify({ ...modelSelection, approvedAi });

export const verifyScheduledDelivery = Effect.fnUntraced(function* (
  active: Pick<ScheduledTask, "modelSelection" | "approvedAi">,
  manual: ApprovedAi | undefined,
  threadId: ScheduledTask["threadId"],
  threads: Pick<ThreadManagementService["Service"], "getThreadShell">,
) {
  const approvedAi = manual ?? active.approvedAi;
  if (!approvedAi) return { approvedAi, denied: false };
  const registry = yield* Effect.serviceOption(ProviderRegistry);
  const selection =
    threadId === null
      ? active.modelSelection
      : (yield* threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null)))
          ?.modelSelection;
  const denied =
    !selection ||
    Option.isNone(registry) ||
    !allowsAiService([approvedAi.service], yield* registry.value.getProviders, selection);
  return { approvedAi, denied };
});

type Queue = Pick<OrchestrationV2ThreadProjection, "thread" | "runs" | "messages">;

type QueueCommand = Extract<
  OrchestrationV2Command,
  { type: "queue.resume" | "queued-run.start" | "queued-message.promote-to-steer" }
>;
interface Promotion {
  readonly queued: OrchestrationV2Run;
  readonly target: OrchestrationV2Run | undefined;
  readonly providerThreads: OrchestrationV2ThreadProjection["providerThreads"];
}

// Validate the complete snapshot before releasing even one item. A previous restriction wins.
export function makeQueueAuthorization(
  adapters: ProviderAdapterRegistryV2Shape,
  sessions: Pick<ProviderSessionManagerV2Shape, "get">,
  resolve: (queue: Queue, run: OrchestrationV2Run) => ModelSelection,
  DispatchError: typeof OrchestratorDispatchError,
) {
  const verify = Effect.fnUntraced(function* (
    queue: Queue,
    approved: ApprovedQueue | undefined,
    promotion?: Promotion,
  ) {
    const updates: OrchestrationV2ConversationMessage[] = [];
    if (!approved && !promotion) return updates;
    const queued = approved
      ? queue.runs.filter((run) => run.status === "queued")
      : [promotion!.queued];
    const items = new Map(approved?.messages.map((item) => [item.id, item]));
    if (approved && queued.length !== items.size) return null;
    for (const run of queued) {
      const message = queue.messages.find((item) => item.id === run.userMessageId);
      if (!message) return null;
      const item = items.get(message.id);
      if (approved && (!item || item.updatedAt !== DateTime.toEpochMillis(message.updatedAt)))
        return null;
      const limit =
        message.approvedAi ??
        (item && approved ? { service: item.service, helpers: approved.helpers } : undefined);
      if (!limit) continue;
      if (item && item.service !== limit.service) return null;
      const selection = resolve(queue, run);
      const adapter = yield* adapters
        .get(selection.instanceId)
        .pipe(Effect.orElseSucceed(() => null));
      const target = promotion?.queued.id === run.id ? promotion.target : undefined;
      if (!adapter || !(yield* permitsDelivery(adapter, limit, selection, target?.modelSelection)))
        return null;
      // A running session can still belong to the old instance after a settings change.
      if (target?.status === "running") {
        const sessionId = promotion?.providerThreads.find(
          (t) => t.id === target.providerThreadId,
        )?.providerSessionId;
        if (sessionId) {
          const live = yield* sessions
            .get(sessionId, { touchActivity: false })
            .pipe(Effect.orElseSucceed(() => null));
          if (
            !live ||
            (Option.isSome(live) &&
              !(yield* permitsDelivery(live.value, limit, selection, target.modelSelection)))
          )
            return null;
        }
      }
      if (!message.approvedAi) updates.push({ ...message, approvedAi: limit });
    }
    return updates;
  });

  return Effect.fnUntraced(function* (
    command: QueueCommand,
    queue: Queue,
    emit: (
      event: Omit<OrchestrationV2DomainEvent, "id">,
    ) => Effect.Effect<unknown, OrchestratorDispatchError>,
    now: DateTime.Utc,
    promotion?: Promotion,
  ) {
    const updates = yield* verify(queue, command.approvedQueue, promotion);
    if (!updates)
      return yield* new DispatchError({
        commandId: command.commandId,
        commandType: command.type,
        cause: mobileGenerationFailure.queue,
      });
    for (const message of updates) {
      yield* emit({
        type: "message.updated",
        threadId: command.threadId,
        runId: message.runId ?? undefined,
        occurredAt: now,
        payload: message,
      });
    }
    return updates;
  });
}
