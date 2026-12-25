/**
 * [INPUT]: Bound thread shell/structure, scheduled task draft model state, server config, provider catalog, and permissions.
 * [OUTPUT]: Mobile bound-thread model state hook, editable Model row with clickable Info dialog and pending-edit discard control, picker bindings, and save/draft reconciliation.
 * [POS]: Bottega Mobile UI layer for bidirectional bound-thread model sync inside Scheduled Tasks settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  describeBoundThreadModelSync,
  resolveBoundThreadModelState,
  updateBoundThreadModelOverride,
  type BoundThreadModelOverride,
  type BoundThreadModelState,
  type BoundThreadModelTarget,
} from "@t3tools/client-runtime/bottega/scheduled-task-bound-model";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { buildTraitsTriggerDisplay } from "@t3tools/client-runtime/model-traits";
import type { EnvironmentThreadStructure } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ScheduledTaskThreadMode } from "@t3tools/contracts/scheduledTask";
import type { ServerProvider } from "@t3tools/contracts/server";
import { draftModelPickMatchesThread } from "@t3tools/shared/model";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages } from "gt-react-native";
import { useMemo } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import {
  groupByProvider,
  serverConfigForCwd,
  withStoredThreadModelOptions,
  type ModelOption,
} from "../../../lib/modelOptions";
import {
  resolveProviderOptionDescriptors,
  withImplicitFastModeSelection,
} from "../../../lib/providerOptions";
import { scopedThreadKey } from "../../../lib/scopedEntities";
import { useEnvironmentServerConfig, useProjects } from "../../../state/entities";
import { serverEnvironment } from "../../../state/server";
import { environmentThreadDetails } from "../../../state/threads";
import {
  getComposerDraftSnapshot,
  releaseComposerDraftModelSelection,
} from "../../../state/use-composer-drafts";
import { useScheduledTaskThread } from "../../settings/scheduled-task-editor";
import type { ScheduledTaskDraft } from "../../settings/scheduledTaskDraft";
import type { ScheduledTaskEditor } from "../../settings/scheduled-task-editor-state";
import { ListRowSeparator } from "./ListRowSeparator";
import {
  buildScheduledTaskMobilePickerModels,
  selectReleasableMobileBoundModelDraft,
} from "./ScheduledTaskBoundModelSync.logic";

const EMPTY_BOUND_THREAD_STRUCTURE_ATOM = Atom.make<EnvironmentThreadStructure | null>(null).pipe(
  Atom.withLabel("mobile-scheduled-task-bound-thread-structure:empty"),
);
const NO_EDITOR_PERMISSION_ATOM = Atom.make(false);

/**
 * Captures the mobile composer draft selection before save only when it matches what Settings is
 * syncing, and releases it by object identity so unrelated unsent picks and newer picks survive.
 */
function captureReleasableMobileBoundThreadModelDraft(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  syncedSelection: ModelSelection,
): () => void {
  const threadKey = scopedThreadKey(environmentId, threadId);
  const releasable = selectReleasableMobileBoundModelDraft(
    getComposerDraftSnapshot(threadKey).modelSelection,
    syncedSelection,
  );
  if (!releasable) {
    return () => {};
  }
  return () => {
    releaseComposerDraftModelSelection(threadKey, releasable);
  };
}

export type PreparedMobileBoundThreadModelSave =
  | { readonly blockedReason: string }
  | {
      readonly blockedReason: null;
      readonly selection: ModelSelection | null;
      readonly syncBoundThreadModel: boolean;
      readonly onSaved: () => void;
    };

/**
 * Resolves the model selection to persist on mobile scheduled task save, blocking saves that would
 * silently drop a pending bound-thread model edit when editability lapsed.
 */
export function prepareMobileBoundThreadModelSave(input: {
  readonly environmentId: EnvironmentId;
  readonly draft: ScheduledTaskDraft;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly boundModelState: BoundThreadModelState;
  readonly providers: ReadonlyArray<ServerProvider>;
}): PreparedMobileBoundThreadModelSave {
  if (input.boundModelState.pendingBoundModelBlockReason !== null) {
    return { blockedReason: input.boundModelState.pendingBoundModelBlockReason };
  }
  const boundOverride =
    input.draft.threadId !== null &&
    input.draft.boundModelOverride != null &&
    input.draft.boundModelOverride.threadId === input.draft.threadId
      ? input.draft.boundModelOverride.selection
      : null;
  const syncBoundThreadModel =
    input.boundModelState.canEdit &&
    boundOverride !== null &&
    (input.boundThread === null ||
      !draftModelPickMatchesThread(boundOverride, input.boundThread.modelSelection));
  const rawSelection = syncBoundThreadModel
    ? boundOverride
    : (input.draft.modelSelection ?? input.boundThread?.modelSelection ?? null);
  const selection = rawSelection
    ? withImplicitFastModeSelection(rawSelection, input.providers)
    : null;
  const onSaved =
    syncBoundThreadModel && input.draft.threadId !== null && selection !== null
      ? captureReleasableMobileBoundThreadModelDraft(
          input.environmentId,
          input.draft.threadId,
          selection,
        )
      : () => {};
  return {
    blockedReason: null,
    selection,
    syncBoundThreadModel,
    onSaved,
  };
}

export function useScheduledTaskBoundModelState(input: {
  readonly environmentId: EnvironmentId | null;
  readonly boundThreadId: ThreadId | null;
  readonly boundThread: BoundThreadModelTarget | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly override: BoundThreadModelOverride | null | undefined;
  readonly unboundSelection: ModelSelection | null;
  readonly connected: boolean;
  readonly canOperate: boolean;
  readonly supportsBoundModelSync: boolean;
  readonly providers: ReadonlyArray<ServerProvider>;
}): BoundThreadModelState {
  const m = useMessages();
  const ref =
    input.connected &&
    input.environmentId !== null &&
    input.boundThreadId !== null &&
    input.boundThread !== null
      ? scopeThreadRef(input.environmentId, input.boundThreadId)
      : null;
  const structure = useAtomValue(
    ref === null
      ? EMPTY_BOUND_THREAD_STRUCTURE_ATOM
      : environmentThreadDetails.quietThreadAtom(ref),
  );
  return resolveBoundThreadModelState({
    boundThreadId: input.boundThreadId,
    boundThread: input.boundThread,
    boundProjection: structure?.projection,
    threadMode: input.threadMode,
    override: input.override,
    unboundSelection: input.unboundSelection,
    connected: input.connected,
    canOperate: input.canOperate,
    supportsBoundModelSync: input.supportsBoundModelSync,
    providers: input.providers,
    resolve: m,
  });
}

/**
 * Encapsulates workspace resolution, bound-thread model options, strict instance locking, and
 * selection callbacks for ScheduledTaskModelPickerRouteScreen so the inherited picker stays minimal.
 */
export function useScheduledTaskModelPickerBindings(input: {
  readonly editor: ScheduledTaskEditor | null;
  readonly setEditor: (
    update: (current: ScheduledTaskEditor | null) => ScheduledTaskEditor | null,
  ) => void;
}) {
  const { editor, setEditor } = input;
  const projects = useProjects();
  const config = useEnvironmentServerConfig(editor?.environmentId ?? null);
  const projectId = editor?.draft.projectId ?? null;
  const boundThreadId = editor?.draft.threadId ?? null;
  const boundThread = useScheduledTaskThread(editor?.environmentId ?? null, boundThreadId);
  const project =
    projects.find(
      (entry) => entry.environmentId === editor?.environmentId && entry.id === projectId,
    ) ?? null;
  const cwd = boundThread?.worktreePath ?? project?.workspaceRoot ?? null;
  const workspaceConfig = serverConfigForCwd(config, cwd);
  const canOperate = useAtomValue(
    editor
      ? serverEnvironment.upsertScheduledTask.permissionAtom(editor.environmentId)
      : NO_EDITOR_PERMISSION_ATOM,
  );
  const boundModelState = useScheduledTaskBoundModelState({
    environmentId: editor?.environmentId ?? null,
    boundThreadId,
    boundThread,
    threadMode: editor?.draft.threadMode ?? "new_thread",
    override: editor?.draft.boundModelOverride,
    unboundSelection: editor?.draft.modelSelection ?? null,
    connected: config !== null,
    canOperate,
    supportsBoundModelSync: config?.environment.capabilities.scheduledTaskBoundModelSync === true,
    providers: workspaceConfig?.providers ?? [],
  });
  const selectedModel = boundModelState.shownSelection;
  const lockedProviderInstanceId = boundModelState.lockedProviderInstanceId ?? undefined;
  const models = useMemo(
    () =>
      buildScheduledTaskMobilePickerModels({
        workspaceConfig,
        selectedModel,
        lockedProviderInstanceId,
        projectId,
      }),
    [workspaceConfig, selectedModel, lockedProviderInstanceId, projectId],
  );
  const providerGroups = useMemo(() => groupByProvider(models), [models]);
  const selectedOption = models.find(
    (option) =>
      option.selection.instanceId === selectedModel?.instanceId &&
      option.selection.model === selectedModel.model,
  );
  const optionDescriptors = useMemo(
    () =>
      resolveProviderOptionDescriptors({
        capabilities: selectedOption?.capabilities,
        selections: selectedModel?.options,
      }),
    [selectedOption?.capabilities, selectedModel?.options],
  );

  const onSelectModel = (option: ModelOption) => {
    if (
      boundModelState.canEdit &&
      lockedProviderInstanceId !== undefined &&
      option.selection.instanceId !== lockedProviderInstanceId
    ) {
      return;
    }
    setEditor((current) => {
      if (!current) return current;
      // Preserve staged bound picks even if editability lapsed while the picker was open so the
      // task form shows the pending-edit block reason and Discard action instead of dropping it.
      if (current.draft.threadId !== null) {
        const nextSelection = boundThread
          ? withStoredThreadModelOptions(option, boundThread.modelSelection)
          : option.selection;
        return {
          ...current,
          draft: {
            ...current.draft,
            boundModelOverride: updateBoundThreadModelOverride({
              boundThreadId: current.draft.threadId,
              boundThread,
              nextSelection,
            }),
          },
        };
      }
      if (!boundModelState.canEdit) return current;
      return {
        ...current,
        draft: {
          ...current.draft,
          modelSelection: option.selection,
          modelSelectionIsExplicit: true,
        },
      };
    });
  };

  const onUpdateOptionSelections = (options: ReadonlyArray<ProviderOptionSelection>) => {
    setEditor((current) => {
      if (!current) return current;
      if (current.draft.threadId !== null) {
        if (!selectedModel) return current;
        const nextSelection = { ...selectedModel, options };
        return {
          ...current,
          draft: {
            ...current.draft,
            boundModelOverride: updateBoundThreadModelOverride({
              boundThreadId: current.draft.threadId,
              boundThread,
              nextSelection,
            }),
          },
        };
      }
      if (!boundModelState.canEdit) return current;
      return current.draft.modelSelection
        ? {
            ...current,
            draft: {
              ...current.draft,
              modelSelection: { ...current.draft.modelSelection, options },
              modelSelectionIsExplicit: true,
            },
          }
        : current;
    });
  };

  return {
    projectId,
    cwd,
    selectedModel,
    lockedProviderInstanceId,
    strictLockedProviderInstance: lockedProviderInstanceId !== undefined,
    hideRuntimeMode: boundThreadId !== null,
    providerGroups,
    optionDescriptors,
    onSelectModel,
    onUpdateOptionSelections,
  };
}

function BoundThreadModelInfoButton(props: {
  readonly threadTitle: string | null | undefined;
  readonly readOnlyReason: string | null;
  readonly providerSwitchBlockReason: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const info = describeBoundThreadModelSync({
    threadTitle: props.threadTitle,
    readOnlyReason: props.readOnlyReason,
    providerSwitchBlockReason: props.providerSwitchBlockReason,
    resolve: m,
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`About bound thread model sync`}
      hitSlop={8}
      onPress={() =>
        Dialog.alert(
          info.title,
          info.note ? `${info.description}\n\n${info.note}` : info.description,
        )
      }
      className="h-9 w-9 items-center justify-center rounded-full active:opacity-70"
    >
      <SymbolView
        name="info.circle"
        size={17}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
    </Pressable>
  );
}

export function ScheduledTaskModelRow(props: {
  readonly borderTop?: boolean;
  readonly modelOptions: ReadonlyArray<ModelOption>;
  readonly boundModelState: BoundThreadModelState;
  readonly boundThreadTitle: string | null | undefined;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly onDiscardPendingModelEdit: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { boundModelState } = props;
  const shownSelection = boundModelState.shownSelection;
  const matchedOption =
    props.modelOptions.find(
      (option) =>
        option.selection.instanceId === shownSelection?.instanceId &&
        option.selection.model === shownSelection?.model,
    ) ?? null;
  const descriptors = resolveProviderOptionDescriptors({
    capabilities: matchedOption?.capabilities,
    selections: shownSelection?.options,
  });
  const traitsSummary =
    matchedOption && shownSelection
      ? buildTraitsTriggerDisplay(
          {
            descriptors,
            primarySelectDescriptorId: null,
            ultrathinkPromptControlled: false,
            modelSelection: shownSelection,
          },
          m,
        ).label
      : "";
  const baseLabel =
    matchedOption?.label ??
    shownSelection?.model ??
    (props.modelOptions.length ? gt`Choose model` : gt`No models available`);
  const value = traitsSummary ? `${baseLabel} · ${traitsSummary}` : baseLabel;
  const rowDisabled = props.disabled || !boundModelState.canEdit;

  return (
    <View>
      {props.borderTop ? <ListRowSeparator inset="content" /> : null}
      <View className="min-h-14 flex-row items-center pr-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`${{ label: gt`Model` }}, ${{ value }}`}
          accessibilityState={{ disabled: rowDisabled }}
          disabled={rowDisabled}
          onPress={props.onPress}
          className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3 py-3 pl-4 pr-1 active:opacity-70 disabled:opacity-50"
        >
          <Text textRole="body" className="text-foreground">
            {gt`Model`}
          </Text>
          <Text
            textRole="footnote"
            className="min-w-0 flex-1 text-right text-foreground-muted"
            numberOfLines={1}
          >
            {value}
          </Text>
          <SymbolView
            name="chevron.right"
            size={14}
            tintColorClassName="accent-chevron"
            type="monochrome"
          />
        </Pressable>
        {boundModelState.isBound ? (
          <BoundThreadModelInfoButton
            threadTitle={props.boundThreadTitle}
            readOnlyReason={boundModelState.readOnlyReason}
            providerSwitchBlockReason={
              boundModelState.canEdit ? boundModelState.providerSwitchBlockReason : null
            }
          />
        ) : null}
      </View>
      {boundModelState.isBound && boundModelState.pendingBoundModelBlockReason ? (
        <View className="gap-1 px-4 pb-3">
          <Text className="text-sm text-danger-foreground">
            {boundModelState.pendingBoundModelBlockReason}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={props.onDiscardPendingModelEdit}
            className="self-start py-0.5 active:opacity-70"
          >
            <Text className="text-sm font-t3-medium text-accent">
              <T>Discard model change</T>
            </Text>
          </Pressable>
        </View>
      ) : boundModelState.isBound && boundModelState.readOnlyReason ? (
        <Text className="px-4 pb-3 text-sm text-foreground-muted">
          {boundModelState.readOnlyReason}
        </Text>
      ) : null}
    </View>
  );
}
