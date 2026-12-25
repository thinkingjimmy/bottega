/**
 * [INPUT]: Bound thread shell/projection, scheduled task draft model state, provider catalog, server sync capability, and permissions.
 * [OUTPUT]: Unified composer-style model picker (with docked reasoning slider and options footer), clickable sync Info popover, pending-edit discard control, and save/draft reconciliation for Web scheduled tasks.
 * [POS]: Bottega Web UI layer for bidirectional bound-thread model sync inside ScheduledTasksSettings.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  describeBoundThreadModelSync,
  resolveBoundThreadModelState,
  updateBoundThreadModelOverride,
  type BoundThreadModelOverride,
  type BoundThreadModelState,
  type BoundThreadModelTarget,
} from "@t3tools/client-runtime/bottega/scheduled-task-bound-model";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ScheduledTaskThreadMode } from "@t3tools/contracts/scheduledTask";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import {
  createModelSelection,
  draftModelPickMatchesThread,
  withImplicitFastModeDefault,
} from "@t3tools/shared/model";
import { T, useGT, useMessages } from "gt-react";
import { InfoIcon } from "lucide-react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "~/modelSelection";
import { providerInstanceEntriesFor, type ProviderInstanceEntry } from "~/providerInstances";
import { getProviderModelCapabilities } from "~/providerModels";
import { useQuietThreadProjection } from "~/state/entities";
import {
  ComposerEffortColumn,
  ComposerPickerFooter,
  describeComposerEffort,
} from "~/components/chat/ComposerModelEffort";
import { getComposerProviderState } from "~/components/chat/composerProviderState";
import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { toastManager } from "~/components/ui/toast";

function normalizeComposerModelSelection(
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>,
  instanceId: ProviderInstanceId,
  model: string,
  options?: ModelSelection["options"],
): ModelSelection {
  const entry = instanceEntries.find((candidate) => candidate.instanceId === instanceId);
  if (!entry) return createModelSelection(instanceId, model, options);
  const { modelOptionsForDispatch } = getComposerProviderState({
    provider: entry.driverKind,
    model,
    models: entry.models,
    modelOptions: options,
    includePlanAgent: selectsPlanAgent(options),
  });
  return createModelSelection(instanceId, model, modelOptionsForDispatch);
}

/**
 * Captures the composer draft pick before save if releasing it after sync is safe: preserves any
 * explicit unsent pick that differs from what Settings synced, and uses reference-checked release
 * so any newer pick made while saving is untouched.
 */
function captureReleasableBoundThreadModelDraft(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  syncedSelection: ModelSelection,
): () => void {
  const ref = scopeThreadRef(environmentId, threadId);
  const store = useComposerDraftStore.getState();
  const draft = store.draftsByThreadKey[scopedThreadKey(ref)];
  const pendingPick = draft?.activeProvider
    ? draft.modelSelectionByProvider[draft.activeProvider]
    : undefined;
  if (
    !pendingPick ||
    (draft?.modelSelectionExplicit === true &&
      !draftModelPickMatchesThread(pendingPick, syncedSelection))
  ) {
    return () => {};
  }
  return () => {
    useComposerDraftStore.getState().releaseModelSelection(ref, pendingPick);
  };
}

export type PreparedWebBoundThreadModelSave =
  | { readonly blockedReason: string }
  | {
      readonly blockedReason: null;
      readonly selection: ModelSelection | null;
      readonly syncBoundThreadModel: boolean;
      readonly onSaved: () => void;
    };

/**
 * Resolves the model selection to persist on scheduled task save, blocking saves that would
 * silently drop a pending bound-thread model edit when editability lapsed and preserving untouched
 * stored selections verbatim.
 */
export function prepareWebBoundThreadModelSave(input: {
  readonly environmentId: EnvironmentId;
  readonly boundThreadId: ThreadId | null;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly boundModelState: BoundThreadModelState;
  readonly boundModelOverride: BoundThreadModelOverride | null;
  readonly activeSelection: ModelSelection | null;
}): PreparedWebBoundThreadModelSave {
  if (input.boundModelState.pendingBoundModelBlockReason !== null) {
    return { blockedReason: input.boundModelState.pendingBoundModelBlockReason };
  }
  const syncBoundThreadModel =
    input.boundModelState.hasExplicitBoundModelChange && input.boundModelOverride !== null;
  const selection = syncBoundThreadModel
    ? input.boundModelOverride.selection
    : (input.activeSelection ?? input.boundThread?.modelSelection ?? null);
  const onSaved =
    syncBoundThreadModel && input.boundThreadId !== null && selection !== null
      ? captureReleasableBoundThreadModelDraft(input.environmentId, input.boundThreadId, selection)
      : () => {};
  return {
    blockedReason: null,
    selection,
    syncBoundThreadModel,
    onSaved,
  };
}

export function useScheduledTaskBoundModelState(input: {
  readonly environmentId: EnvironmentId;
  readonly boundThreadId: ThreadId | null;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly override: BoundThreadModelOverride | null;
  readonly unboundSelection: ModelSelection | null;
  readonly connected: boolean;
  readonly canOperate: boolean;
  readonly supportsBoundModelSync: boolean;
  readonly providers: ReadonlyArray<ServerProvider>;
}): BoundThreadModelState {
  const messages = useMessages();
  const boundThreadRef =
    input.connected && input.boundThreadId !== null && input.boundThread !== null
      ? scopeThreadRef(input.environmentId, input.boundThreadId)
      : null;
  const boundThreadStructure = useQuietThreadProjection(boundThreadRef);
  return resolveBoundThreadModelState({
    boundThreadId: input.boundThreadId,
    boundThread: input.boundThread,
    boundProjection: boundThreadStructure?.projection,
    threadMode: input.threadMode,
    override: input.override,
    unboundSelection: input.unboundSelection,
    connected: input.connected,
    canOperate: input.canOperate,
    supportsBoundModelSync: input.supportsBoundModelSync,
    providers: input.providers,
    resolve: messages,
  });
}

function BoundThreadModelSyncInfoButton(props: {
  readonly threadTitle: string | null | undefined;
  readonly readOnlyReason: string | null;
  readonly providerSwitchBlockReason: string | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const info = describeBoundThreadModelSync({
    threadTitle: props.threadTitle,
    readOnlyReason: props.readOnlyReason,
    providerSwitchBlockReason: props.providerSwitchBlockReason,
    resolve: messages,
  });
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`About bound thread model sync`}
          />
        }
      >
        <InfoIcon aria-hidden="true" className="size-3.5" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm" padding="compact">
        <div className="space-y-1.5 text-xs leading-relaxed">
          <p className="font-medium text-foreground">{info.title}</p>
          <p className="text-muted-foreground">{info.description}</p>
          {info.note ? <p className="text-muted-foreground">{info.note}</p> : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function ScheduledTaskModelControl(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly workspaceCwd: string | null;
  readonly settings: UnifiedSettings;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly saving: boolean;
  readonly connected: boolean;
  readonly boundThreadId: ThreadId | null;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly boundModelState: BoundThreadModelState;
  readonly activeSelection: ModelSelection | null;
  readonly onUnboundModelChange: (selection: ModelSelection) => void;
  readonly onBoundModelOverrideChange: (override: BoundThreadModelOverride | null) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const resolvedProviders = resolveProvidersForCwd(props.providers, props.workspaceCwd);
  const instanceEntries = providerInstanceEntriesFor(
    resolvedProviders,
    props.settings,
    props.projectId,
  );
  const firstInstance = instanceEntries[0];
  const { boundModelState, boundThreadId, boundThread } = props;
  const shownSelection = boundModelState.shownSelection;
  const shownInstanceId =
    shownSelection?.instanceId ??
    props.activeSelection?.instanceId ??
    firstInstance?.instanceId ??
    ("" as ProviderInstanceId);
  const shownModel = shownSelection?.model ?? "";
  const shownEntry = instanceEntries.find((entry) => entry.instanceId === shownInstanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    props.settings,
    resolvedProviders,
    shownInstanceId,
    shownModel,
  );
  const lockedContinuationGroupKey =
    boundModelState.lockedProviderDriver !== null && boundModelState.lockedProviderInstanceId
      ? (instanceEntries.find(
          (entry) => entry.instanceId === boundModelState.lockedProviderInstanceId,
        )?.continuationGroupKey ?? null)
      : null;

  // Enforce the exact locked instance across picker and server (no same-continuation-group bypass).
  const getModelDisabledReason = (
    instanceId: ProviderInstanceId,
    _model: string,
  ): string | null => {
    if (!boundModelState.isBound || boundModelState.providerSwitchBlockReason === null) {
      return null;
    }
    return instanceId === boundModelState.lockedProviderInstanceId
      ? null
      : boundModelState.providerSwitchBlockReason;
  };

  const applySelectionChange = (nextSelection: ModelSelection) => {
    if (boundModelState.isBound && boundThreadId !== null) {
      props.onBoundModelOverrideChange(
        updateBoundThreadModelOverride({
          boundThreadId,
          boundThread,
          nextSelection,
        }),
      );
      return;
    }
    props.onUnboundModelChange(nextSelection);
  };

  const handleModelChange = (instanceId: ProviderInstanceId, model: string) => {
    const blockedReason = getModelDisabledReason(instanceId, model);
    if (blockedReason) {
      toastManager.add({
        type: "warning",
        title: gt`Could not switch provider`,
        description: blockedReason,
      });
      return;
    }
    if (
      shownSelection &&
      instanceId === shownSelection.instanceId &&
      model === shownSelection.model
    ) {
      return;
    }
    const carryOptions =
      boundModelState.isBound &&
      boundThread !== null &&
      boundThread.modelSelection.instanceId === instanceId &&
      boundThread.modelSelection.model === model
        ? boundThread.modelSelection.options
        : undefined;
    applySelectionChange(
      normalizeComposerModelSelection(instanceEntries, instanceId, model, carryOptions),
    );
  };

  const handleModelOptionsChange = (options: ModelSelection["options"]) => {
    if (!shownSelection) return;
    applySelectionChange(
      normalizeComposerModelSelection(instanceEntries, shownInstanceId, shownModel, options),
    );
  };

  const pickerDisabled = props.saving || !props.connected || !boundModelState.canEdit;
  const includePlanAgent = selectsPlanAgent(shownSelection?.options);
  const shownCaps = shownEntry
    ? getProviderModelCapabilities(
        shownEntry.models,
        shownModel,
        shownEntry.driverKind,
        includePlanAgent,
      )
    : undefined;
  const displayModelOptions = shownCaps
    ? withImplicitFastModeDefault(shownCaps, shownSelection?.options)
    : shownSelection?.options;
  const traits: TraitsSelectionInput | null =
    shownSelection && shownEntry
      ? {
          provider: shownEntry.driverKind,
          instanceId: shownInstanceId,
          models: shownEntry.models,
          model: shownModel,
          modelOptions: displayModelOptions ?? [],
          allowPromptInjectedEffort: false,
          includePlanAgent,
          onModelOptionsChange: handleModelOptionsChange,
        }
      : null;
  const effort = describeComposerEffort(traits, props.settings.effortDisplay, "sm", messages);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <ProviderModelPicker
          environmentId={props.environmentId}
          workspaceCwd={props.workspaceCwd}
          disabled={pickerDisabled}
          activeInstanceId={shownInstanceId}
          model={shownModel}
          lockedProvider={boundModelState.lockedProviderDriver}
          lockedContinuationGroupKey={lockedContinuationGroupKey}
          instanceEntries={instanceEntries}
          modelOptionsByInstance={modelOptionsByInstance}
          getModelDisabledReason={getModelDisabledReason}
          isComposerOwned={false}
          showChevron
          triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} max-w-full shrink`}
          triggerSuffix={effort.suffix}
          triggerDetail={effort.detail}
          effortColumn={<ComposerEffortColumn traits={traits} />}
          footer={<ComposerPickerFooter traits={traits} />}
          onInstanceModelChange={handleModelChange}
        />
        {boundModelState.isBound ? (
          <BoundThreadModelSyncInfoButton
            threadTitle={boundThread?.title}
            readOnlyReason={boundModelState.readOnlyReason}
            providerSwitchBlockReason={
              boundModelState.canEdit ? boundModelState.providerSwitchBlockReason : null
            }
          />
        ) : null}
      </div>
      {boundModelState.isBound && boundModelState.pendingBoundModelBlockReason ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" role="status">
          <p className="text-destructive">{boundModelState.pendingBoundModelBlockReason}</p>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => props.onBoundModelOverrideChange(null)}
          >
            <T>Discard model change</T>
          </Button>
        </div>
      ) : boundModelState.isBound && boundModelState.readOnlyReason ? (
        <p className="text-xs text-muted-foreground" role="status">
          {boundModelState.readOnlyReason}
        </p>
      ) : null}
    </div>
  );
}
