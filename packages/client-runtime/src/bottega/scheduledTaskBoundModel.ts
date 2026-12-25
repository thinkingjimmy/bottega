/**
 * [INPUT]: Bound thread shell/projection state, task thread mode, server sync capability, local model override, permissions, and provider list.
 * [OUTPUT]: Shared bound-thread model editability, pending-edit blocking state, cross-provider constraints, override updates, and sync info copy.
 * [POS]: Single source of truth for scheduled-task bound-thread model sync behavior across Web and Mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ScheduledTaskThreadMode } from "@t3tools/contracts/scheduledTask";
import type { ServerProvider } from "@t3tools/contracts/server";
import { draftModelPickMatchesThread } from "@t3tools/shared/model";
import type * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { type M, mSource, msg } from "gt-i18n";

import { sideThreadComposer, sideThreadKindOf } from "../sideThread.ts";
import type { EnvironmentThreadShell, ThreadStructure } from "../state/models.ts";
import { resolveActiveThreadRun, threadSupportsProviderHandoff } from "../state/threadWorkflows.ts";

const isProviderDriverKind = Schema.is(ProviderDriverKind);

const ACTIVE_RUN_STATUSES = new Set(["preparing", "starting", "running", "waiting"]);

export interface BoundThreadModelOverride {
  readonly threadId: ThreadId;
  readonly selection: ModelSelection;
}

type ThreadTimestamp = DateTime.Utc | string | null | undefined;

export interface BoundThreadModelTarget {
  readonly id: ThreadId;
  readonly title?: string | null | undefined;
  readonly modelSelection: ModelSelection;
  readonly archivedAt?: ThreadTimestamp;
  readonly deletedAt?: ThreadTimestamp;
  readonly handoff?:
    | Pick<NonNullable<EnvironmentThreadShell["handoff"]>, "state">
    | null
    | undefined;
  readonly lineage?: OrchestrationV2AppThread["lineage"] | null | undefined;
  readonly creationSource?: OrchestrationV2AppThread["creationSource"] | undefined;
  readonly source?:
    | {
        readonly lineage: OrchestrationV2AppThread["lineage"];
        readonly creationSource?: OrchestrationV2AppThread["creationSource"];
      }
    | undefined;
  readonly latestRun?:
    | Pick<NonNullable<EnvironmentThreadShell["latestRun"]>, "status">
    | null
    | undefined;
  readonly runtime?:
    | Pick<
        NonNullable<EnvironmentThreadShell["runtime"]>,
        "status" | "providerName" | "providerInstanceId" | "activeRunId"
      >
    | null
    | undefined;
  readonly latestUserMessageAt?: ThreadTimestamp;
  readonly itemCount?: number | undefined;
}

export interface BoundThreadModelState {
  readonly isBound: boolean;
  /** Selection shown in the picker: pending bound override, bound thread's live selection, or unbound selection. */
  readonly shownSelection: ModelSelection | null;
  /** True whenever the user has an unapplied bound-thread model edit, even if editability later lapsed. */
  readonly hasPendingBoundModelEdit: boolean;
  /** True only when the pending bound-thread model edit can actually be synced right now. */
  readonly hasExplicitBoundModelChange: boolean;
  /** Non-null when a pending bound-thread model edit cannot be saved until editable again or discarded. */
  readonly pendingBoundModelBlockReason: string | null;
  /** Whether the model & traits controls can be interacted with. */
  readonly canEdit: boolean;
  /** Explains why the bound model controls are disabled, or null when editable (or disconnected). */
  readonly readOnlyReason: string | null;
  readonly hasActiveRun: boolean;
  readonly supportsProviderSwitch: boolean;
  /** Driver to lock Web's ProviderModelPicker to when cross-provider switching is disallowed. */
  readonly lockedProviderDriver: ProviderDriverKind | null;
  /** Instance ID to lock Web and Mobile pickers to when cross-provider switching is disallowed. */
  readonly lockedProviderInstanceId: ProviderInstanceId | null;
  /** Explains why picking another provider is disallowed, or null when switching providers is allowed. */
  readonly providerSwitchBlockReason: string | null;
}

function threadTargetHasStarted(thread: BoundThreadModelTarget): boolean {
  return Boolean(
    thread.latestRun != null ||
    thread.latestUserMessageAt != null ||
    (thread.itemCount ?? 0) > 0 ||
    thread.runtime != null,
  );
}

function threadTargetHasActiveRun(
  thread: BoundThreadModelTarget,
  projection: ThreadStructure | null | undefined,
): boolean {
  if (projection != null) {
    return resolveActiveThreadRun(projection) !== null;
  }
  return Boolean(
    (thread.latestRun != null && ACTIVE_RUN_STATUSES.has(thread.latestRun.status)) ||
    thread.runtime?.activeRunId != null ||
    thread.runtime?.status === "running",
  );
}

function isReadOnlyBoundThread(thread: BoundThreadModelTarget): boolean {
  const source =
    thread.source ??
    (thread.lineage
      ? {
          lineage: thread.lineage,
          ...(thread.creationSource === undefined ? {} : { creationSource: thread.creationSource }),
        }
      : null);
  const kind = sideThreadKindOf(source);
  return kind !== null && sideThreadComposer(kind) === "read-only";
}

function resolveLockedDriverKind(
  thread: BoundThreadModelTarget,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver">>,
): ProviderDriverKind | null {
  const sessionDriver = thread.runtime?.providerName ?? null;
  if (sessionDriver && isProviderDriverKind(sessionDriver)) {
    return sessionDriver;
  }
  const instanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const matched = providers.find((provider) => provider.instanceId === instanceId)?.driver;
  if (matched && isProviderDriverKind(matched)) return matched;
  return isProviderDriverKind(instanceId) ? instanceId : null;
}

export function resolveBoundThreadModelState(input: {
  readonly boundThreadId: ThreadId | null;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly boundProjection?: ThreadStructure | null | undefined;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly override: BoundThreadModelOverride | null | undefined;
  readonly unboundSelection: ModelSelection | null;
  readonly connected: boolean;
  readonly canOperate: boolean;
  readonly supportsBoundModelSync?: boolean | undefined;
  readonly providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver">>;
  readonly resolve?: M;
}): BoundThreadModelState {
  const resolve = input.resolve ?? mSource;
  const {
    boundThreadId,
    boundThread,
    boundProjection,
    threadMode,
    override,
    connected,
    canOperate,
  } = input;
  const supportsBoundModelSync = input.supportsBoundModelSync !== false;
  const isBound = boundThreadId !== null;

  if (!isBound) {
    return {
      isBound: false,
      shownSelection: input.unboundSelection,
      hasPendingBoundModelEdit: false,
      hasExplicitBoundModelChange: false,
      pendingBoundModelBlockReason: null,
      canEdit: connected && canOperate,
      readOnlyReason: null,
      hasActiveRun: false,
      supportsProviderSwitch: true,
      lockedProviderDriver: null,
      lockedProviderInstanceId: null,
      providerSwitchBlockReason: null,
    };
  }

  const activeOverride =
    override != null && override.threadId === boundThreadId ? override.selection : null;
  const liveSelection = boundThread?.modelSelection ?? null;
  const shownSelection = activeOverride ?? liveSelection;

  let readOnlyReason: string | null = null;
  if (!connected) {
    readOnlyReason = null;
  } else if (!supportsBoundModelSync) {
    readOnlyReason = resolve(msg("Update this environment to change a bound thread's model here."));
  } else if (!canOperate) {
    readOnlyReason = resolve(msg("You don't have permission to change this thread's model."));
  } else if (boundThread === null) {
    readOnlyReason = resolve(msg("Loading the bound thread's current model…"));
  } else if (boundThread.deletedAt != null) {
    readOnlyReason = resolve(msg("The bound thread no longer exists."));
  } else if (boundThread.archivedAt != null) {
    readOnlyReason = resolve(msg("This thread is archived. Unarchive it to change its model."));
  } else if (boundThread.handoff?.state === "departed") {
    readOnlyReason = resolve(msg("This thread moved to another environment."));
  } else if (
    boundThread.handoff?.state === "pending" ||
    boundThread.handoff?.state === "departing"
  ) {
    readOnlyReason = resolve(msg("This thread is moving to another environment."));
  } else if (isReadOnlyBoundThread(boundThread)) {
    readOnlyReason = resolve(msg("This thread is read-only and its model cannot be changed."));
  }

  const canEdit =
    connected &&
    supportsBoundModelSync &&
    canOperate &&
    boundThread !== null &&
    readOnlyReason === null;
  const hasPendingBoundModelEdit =
    activeOverride !== null &&
    (liveSelection === null || !draftModelPickMatchesThread(activeOverride, liveSelection));
  const hasExplicitBoundModelChange = canEdit && hasPendingBoundModelEdit;
  const pendingBoundModelBlockReason =
    hasPendingBoundModelEdit && !canEdit
      ? (readOnlyReason ??
        resolve(
          msg("Reconnect this environment or discard the pending model change before saving."),
        ))
      : null;

  if (boundThread === null) {
    return {
      isBound: true,
      shownSelection,
      hasPendingBoundModelEdit,
      hasExplicitBoundModelChange: false,
      pendingBoundModelBlockReason,
      canEdit,
      readOnlyReason,
      hasActiveRun: false,
      supportsProviderSwitch: false,
      lockedProviderDriver: null,
      lockedProviderInstanceId: null,
      providerSwitchBlockReason: null,
    };
  }

  const hasActiveRun = threadTargetHasActiveRun(boundThread, boundProjection);
  const supportsProviderSwitch = hasActiveRun
    ? false
    : threadMode === "fresh_session"
      ? true
      : boundProjection != null
        ? threadSupportsProviderHandoff(boundProjection)
        : !threadTargetHasStarted(boundThread);

  const lockedProviderInstanceId = supportsProviderSwitch
    ? null
    : (boundThread.runtime?.providerInstanceId ?? boundThread.modelSelection.instanceId);
  const lockedProviderDriver = supportsProviderSwitch
    ? null
    : resolveLockedDriverKind(boundThread, input.providers);
  const providerSwitchBlockReason = supportsProviderSwitch
    ? null
    : hasActiveRun
      ? resolve(msg("Wait for the current turn to finish before changing providers."))
      : resolve(msg("This thread does not support switching providers after it has started."));

  return {
    isBound: true,
    shownSelection,
    hasPendingBoundModelEdit,
    hasExplicitBoundModelChange,
    pendingBoundModelBlockReason,
    canEdit,
    readOnlyReason,
    hasActiveRun,
    supportsProviderSwitch,
    lockedProviderDriver,
    lockedProviderInstanceId,
    providerSwitchBlockReason,
  };
}

/**
 * Updates the local bound-thread model override. Returning to the thread's live selection clears
 * the override so saving does not trigger a redundant thread model write.
 */
export function updateBoundThreadModelOverride(input: {
  readonly boundThreadId: ThreadId;
  readonly boundThread: Pick<BoundThreadModelTarget, "modelSelection"> | null;
  readonly nextSelection: ModelSelection;
}): BoundThreadModelOverride | null {
  if (
    input.boundThread !== null &&
    draftModelPickMatchesThread(input.nextSelection, input.boundThread.modelSelection)
  ) {
    return null;
  }
  return { threadId: input.boundThreadId, selection: input.nextSelection };
}

/** Copy shown in the clickable Info popover / dialog beside the bound model picker. */
export function describeBoundThreadModelSync(input: {
  readonly threadTitle?: string | null | undefined;
  readonly readOnlyReason?: string | null | undefined;
  readonly providerSwitchBlockReason?: string | null | undefined;
  readonly resolve?: M;
}): {
  readonly title: string;
  readonly description: string;
  readonly note: string | null;
} {
  const resolve = input.resolve ?? mSource;
  const trimmedTitle = input.threadTitle?.trim() ?? "";
  return {
    title: resolve(msg("Synced with bound thread")),
    description:
      trimmedTitle.length > 0
        ? resolve(
            msg`This task is bound to “${{ threadTitle: trimmedTitle }}”. Changing the model or options here updates that thread when you save, and model changes made in the thread appear here.`,
          )
        : resolve(
            msg(
              "This task is bound to an existing thread. Changing the model or options here updates that thread when you save, and model changes made in the thread appear here.",
            ),
          ),
    note: input.readOnlyReason ?? input.providerSwitchBlockReason ?? null,
  };
}
