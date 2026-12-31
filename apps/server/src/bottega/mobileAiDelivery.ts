/**
 * [INPUT]: The snapshot of the adapter that owns a session and a message's approved service.
 * [OUTPUT]: Delivery checks against the selected instance, even when a provider ID is reused.
 * [POS]: The host side of iOS recipient checks for queued, started and steered messages.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderAdapterRegistryV2Shape } from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as DateTime from "effect/DateTime";
import {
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

// Validate the complete snapshot before releasing even one item. A previous restriction wins.
export const verifyQueuedDelivery = Effect.fnUntraced(function* (
  queue: Queue,
  approved: ApprovedQueue | undefined,
  adapters: ProviderAdapterRegistryV2Shape,
  resolve: (queue: Queue, run: OrchestrationV2Run) => ModelSelection,
  promotion?: { queued: OrchestrationV2Run; target: OrchestrationV2Run | undefined },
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
    const target = promotion?.queued.id === run.id ? promotion.target?.modelSelection : undefined;
    if (!adapter || !(yield* permitsDelivery(adapter, limit, selection, target))) return null;
    if (!message.approvedAi) updates.push({ ...message, approvedAi: limit });
  }
  return updates;
});
