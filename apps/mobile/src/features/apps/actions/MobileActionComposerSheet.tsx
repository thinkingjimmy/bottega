/**
 * [INPUT]: Active mobile action sheet state (`mobileActionsStore.ts`), live `BottegaActionView`, environment server config, and native `Sheet`/`FitSheet` primitives.
 * [OUTPUT]: Native mobile H1 Action Composer Sheet (`MobileActionComposerSheetHost`) enforcing P0 footer boundaries (editable title/worktree/permission/model for `launch_thread` & hard-stale fallback with bounded scrollable pickers; read-only target metadata + context usage for `send_to_thread` & `followup_prompt`).
 * [POS]: Mounted once inside `ThreadFeed.tsx` to host preview, editing, and human confirmation of Mobile In-Place Action Cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionLaunchOptions, BottegaActionView } from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput, PLAIN_INPUT_CLASS_NAME } from "../../../components/ui/AppText";
import { FitSheet } from "../../../components/ui/FitSheet";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useEnvironmentServerConfig, useProject } from "../../../state/entities";
import {
  RUNTIME_MODE_CHOICES,
  withManagedRuntimeModeLimits,
} from "../../threads/thread-settings-options";
import {
  actionScopeKey,
  applyActionModelReasoningValue,
  bottegaActionComposerResetKey,
  buildDefaultActionModelSelection,
  capInitialLaunchRuntimeMode,
  formatActionEffortLabel,
  isFallbackLaunchCandidate,
  isLaunchLikeAction,
  resolveActionModelReasoningState,
} from "./mobileActions.logic";
import {
  acknowledgeMobileActiveActionPermissions,
  closeMobileActionComposerSheet,
  mobileActionCardsStoreAtom,
  mobileActiveActionSheetAtom,
  updateMobileActiveActionDraft,
  useMobileExecuteActionCard,
} from "./mobileActionsStore";

const RUNTIME_MODE_SYMBOL: Record<RuntimeMode, AppSymbolName> = {
  "approval-required": "lock",
  "auto-accept-edits": "pencil",
  auto: "checkmark.shield",
  "full-access": "shield.slash",
};

function listAvailableMobileModels(providers: ReadonlyArray<ServerProvider>): ReadonlyArray<{
  readonly instanceId: ProviderInstanceId;
  readonly slug: string;
  readonly name: string;
}> {
  if (providers.length === 0) return [];
  const entries: Array<{
    readonly instanceId: ProviderInstanceId;
    readonly slug: string;
    readonly name: string;
  }> = [];
  for (const provider of providers) {
    if (!provider.enabled) continue;
    for (const model of provider.models) {
      entries.push({
        instanceId: provider.instanceId,
        slug: model.slug,
        name: model.shortName || model.name || model.slug,
      });
    }
  }
  return entries;
}

function SheetProjectBadge({
  environmentId,
  projectId,
  projectName,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly projectName: string;
}) {
  const project = useProject(projectId ? scopeProjectRef(environmentId, projectId) : null);
  return (
    <ProjectFavicon
      environmentId={environmentId}
      size={15}
      projectTitle={project?.title ?? projectName}
      workspaceRoot={project?.workspaceRoot}
      faviconPath={project?.faviconPath}
      projectIcon={project?.projectIcon}
    />
  );
}

function MobileActionComposerSheetContent({
  environmentId,
  action,
  draftMessage,
  draftTitle,
  previewReason,
  reviewedTargetRuntimeMode,
  onAcknowledgePermissions,
  onDraftChange,
  onSubmit,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly action: BottegaActionView;
  readonly draftMessage: string;
  readonly draftTitle: string;
  readonly previewReason?: string | undefined;
  readonly reviewedTargetRuntimeMode: RuntimeMode | null;
  readonly onAcknowledgePermissions: (nextMode: RuntimeMode | null) => void;
  readonly onDraftChange: (patch: {
    readonly draftMessage?: string | undefined;
    readonly draftTitle?: string | undefined;
  }) => void;
  readonly onSubmit: (input: {
    readonly editedMessage: string;
    readonly editedTitle?: string | undefined;
    readonly fallbackLaunch?: boolean | undefined;
    readonly launchOptions?: BottegaActionLaunchOptions | undefined;
    readonly expectedTargetRuntimeMode?: RuntimeMode | null | undefined;
  }) => Promise<{ readonly ok: boolean; readonly errorMessage?: string | undefined }>;
}) {
  const gt = useGT();
  const resolveMessages = useMessages();
  const serverConfig = useEnvironmentServerConfig(environmentId);
  const providers = serverConfig?.providers ?? [];
  const availableModels = listAvailableMobileModels(providers);
  const runtimeChoices = withManagedRuntimeModeLimits(
    RUNTIME_MODE_CHOICES,
    [serverConfig?.managedPolicy],
    resolveMessages,
  );

  const isFallback = isFallbackLaunchCandidate(action);
  const isLaunch = isLaunchLikeAction(action);
  const targetProjectId =
    (isFallback ? action.staleness.fallbackProjectId : action.resolvedTarget.projectId) ??
    action.sourceProjectId;
  const targetProjectName = action.resolvedTarget.projectName ?? gt`Project`;
  const targetThreadName = action.resolvedTarget.threadTitle ?? gt`Thread`;
  const branchLabel = action.resolvedTarget.workspaceBranch ?? "main";

  // Bind confirmation to the permissions actually displayed; any live change while open
  // requires renewed confirmation before submitting with the updated displayed ceiling.
  const permissionsChangedSinceReview =
    !isLaunch && action.targetRuntimeMode !== reviewedTargetRuntimeMode;
  const [selectedRuntimeMode, setSelectedRuntimeMode] = useState<RuntimeMode>(() =>
    capInitialLaunchRuntimeMode(action.targetRuntimeMode),
  );
  const [selectedModel, setSelectedModel] = useState<ModelSelection | null>(
    () =>
      action.targetModelSelection ??
      (availableModels[0]
        ? buildDefaultActionModelSelection(
            providers,
            availableModels[0].instanceId,
            availableModels[0].slug,
          )
        : null),
  );
  const [workspaceMode, setWorkspaceMode] = useState<"root" | "worktree">("root");
  const [expandedPicker, setExpandedPicker] = useState<"permission" | "model" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const currentModelEntry = selectedModel
    ? availableModels.find(
        (entry) =>
          entry.instanceId === selectedModel.instanceId && entry.slug === selectedModel.model,
      )
    : availableModels[0];
  const readOnlyModelEntry = action.targetModelSelection
    ? availableModels.find(
        (entry) =>
          entry.instanceId === action.targetModelSelection!.instanceId &&
          entry.slug === action.targetModelSelection!.model,
      )
    : undefined;

  const activeReasoning = resolveActionModelReasoningState(providers, selectedModel);
  const readOnlyReasoning = resolveActionModelReasoningState(
    providers,
    action.targetModelSelection,
  );

  const activeModelDisplayName = selectedModel
    ? (currentModelEntry?.name ?? selectedModel.model)
    : gt`Default model`;
  const readOnlyModelDisplayName = action.targetModelSelection
    ? (readOnlyModelEntry?.name ?? action.targetModelSelection.model)
    : gt`Current model`;
  const readOnlyEffortLabel =
    readOnlyReasoning.currentLabel ?? formatActionEffortLabel(action.targetModelSelection);

  const activeRuntimeChoice =
    runtimeChoices.find((choice) => choice.mode === selectedRuntimeMode) ?? runtimeChoices[1]!;
  const readOnlyRuntimeChoice =
    RUNTIME_MODE_CHOICES.find(
      (choice) => choice.mode === (action.targetRuntimeMode ?? "auto-accept-edits"),
    ) ?? RUNTIME_MODE_CHOICES[1]!;

  const verbLabel = isLaunch
    ? gt`New thread`
    : action.kind === "followup_prompt"
      ? gt`Reply`
      : gt`Send to`;

  const canSubmit =
    !submitting &&
    action.status !== "executing" &&
    draftMessage.trim().length > 0 &&
    (!isLaunch || draftTitle.trim().length > 0);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    if (permissionsChangedSinceReview) {
      onAcknowledgePermissions(action.targetRuntimeMode);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const launchOptions: BottegaActionLaunchOptions | undefined = isLaunch
      ? {
          runtimeMode: selectedRuntimeMode,
          ...(selectedModel ? { modelSelection: selectedModel } : {}),
          workspaceStrategy:
            workspaceMode === "worktree"
              ? { type: "worktree", baseRef: branchLabel }
              : { type: "root" },
        }
      : undefined;

    const outcome = await onSubmit({
      editedMessage: draftMessage.trim(),
      ...(isLaunch ? { editedTitle: draftTitle.trim() } : {}),
      ...(isFallback ? { fallbackLaunch: true } : {}),
      ...(launchOptions ? { launchOptions } : {}),
      ...(!isLaunch ? { expectedTargetRuntimeMode: action.targetRuntimeMode } : {}),
    });
    setSubmitting(false);
    if (!outcome.ok && outcome.errorMessage) {
      setSubmitError(outcome.errorMessage);
    }
  };

  const permissionChangeNotice = permissionsChangedSinceReview
    ? gt`Target thread permissions changed to ${{ mode: resolveMessages(readOnlyRuntimeChoice.label) }}. Review and confirm again before sending.`
    : null;
  const errorNotice = submitError ?? action.errorMessage ?? null;
  const infoNotice =
    errorNotice === null && permissionChangeNotice === null
      ? isFallback
        ? gt`The original thread is archived or unavailable. Confirm to start a new thread in the same project.`
        : previewReason
          ? previewReason
          : action.staleness.kind === "soft"
            ? gt`This action was suggested in an earlier briefing.`
            : null
      : null;
  const hasReasoningControl = activeReasoning.reasoningDescriptor !== null;

  return (
    <FitSheet
      header={null}
      avoidsKeyboard
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-3 px-4 pt-2 pb-4"
      footer={
        <View className="gap-2.5">
          {isLaunch && expandedPicker === "permission" ? (
            <View className="rounded-2xl border border-border bg-card p-2">
              <ScrollView
                style={{ maxHeight: 240 }}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                <View className="gap-1">
                  {runtimeChoices.map((choice) => {
                    const selected = choice.mode === selectedRuntimeMode;
                    const disabled = choice.disabledReason !== undefined;
                    return (
                      <Pressable
                        key={choice.mode}
                        accessibilityRole="radio"
                        accessibilityState={{ selected, disabled }}
                        disabled={disabled}
                        onPress={() => {
                          setSelectedRuntimeMode(choice.mode);
                          setExpandedPicker(null);
                        }}
                        className={cn(
                          "flex-row items-center justify-between gap-2 rounded-xl px-3 py-2",
                          selected && "bg-muted",
                          disabled && "opacity-45",
                        )}
                      >
                        <View className="min-w-0 flex-1 flex-row items-center gap-2">
                          <SymbolView
                            name={RUNTIME_MODE_SYMBOL[choice.mode]}
                            size={15}
                            tintColorClassName="accent-foreground"
                            type="monochrome"
                          />
                          <View className="min-w-0 flex-1">
                            <AppText className="text-xs font-medium text-foreground">
                              {resolveMessages(choice.label)}
                            </AppText>
                            <AppText numberOfLines={1} className="text-xs text-muted-foreground">
                              {choice.disabledReason ?? resolveMessages(choice.description)}
                            </AppText>
                          </View>
                        </View>
                        {selected ? (
                          <SymbolView
                            name="checkmark"
                            size={14}
                            tintColorClassName="accent-foreground"
                            type="monochrome"
                          />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          ) : null}

          {isLaunch && expandedPicker === "model" ? (
            <View className="gap-2 rounded-2xl border border-border bg-card p-2.5">
              <View className="gap-1">
                <AppText className="px-1 text-xs font-semibold text-muted-foreground">
                  {gt`Model`}
                </AppText>
                {/* Bounded scrollable catalog so long provider lists never push footer actions off-screen. */}
                <ScrollView
                  style={{ maxHeight: 220 }}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                >
                  <View className="gap-1">
                    {availableModels.map((entry) => {
                      const selected =
                        selectedModel?.instanceId === entry.instanceId &&
                        selectedModel?.model === entry.slug;
                      return (
                        <Pressable
                          key={`${entry.instanceId}:${entry.slug}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => {
                            const nextSelection = buildDefaultActionModelSelection(
                              providers,
                              entry.instanceId,
                              entry.slug,
                            );
                            setSelectedModel(nextSelection);
                            if (
                              !resolveActionModelReasoningState(providers, nextSelection)
                                .reasoningDescriptor
                            ) {
                              setExpandedPicker(null);
                            }
                          }}
                          className={cn(
                            "flex-row items-center justify-between rounded-xl px-2.5 py-2",
                            selected && "bg-muted",
                          )}
                        >
                          <AppText
                            numberOfLines={1}
                            className="min-w-0 flex-1 text-xs font-medium text-foreground"
                          >
                            {entry.name}
                          </AppText>
                          {selected ? (
                            <SymbolView
                              name="checkmark"
                              size={13}
                              tintColorClassName="accent-foreground"
                              type="monochrome"
                            />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
              {hasReasoningControl ? (
                <View className="gap-1 border-t border-border pt-2">
                  <AppText className="px-1 text-xs font-semibold text-muted-foreground">
                    {gt`Reasoning`}
                  </AppText>
                  <View className="flex-row flex-wrap gap-1.5">
                    {activeReasoning.selectableOptions.map((option) => {
                      const selected = activeReasoning.currentValue === option.id;
                      return (
                        <Pressable
                          key={option.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => {
                            setSelectedModel((prev) =>
                              prev
                                ? applyActionModelReasoningValue(providers, prev, option.id)
                                : prev,
                            );
                            setExpandedPicker(null);
                          }}
                          className={cn(
                            "rounded-full border px-3 py-1",
                            selected
                              ? "border-foreground bg-foreground"
                              : "border-border bg-transparent",
                          )}
                        >
                          <AppText
                            className={cn(
                              "text-xs font-medium",
                              selected ? "text-background" : "text-foreground",
                            )}
                          >
                            {option.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Mobile P0 footer: icon-only permission on left, model + context/send on right */}
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-1.5">
              {isLaunch ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Permissions: ${{ mode: resolveMessages(activeRuntimeChoice.label) }}`}
                  onPress={() =>
                    setExpandedPicker((prev) => (prev === "permission" ? null : "permission"))
                  }
                  className={cn(
                    "size-9 items-center justify-center rounded-full",
                    expandedPicker === "permission" ? "bg-muted" : "bg-muted/60 active:bg-muted",
                  )}
                >
                  <SymbolView
                    name={RUNTIME_MODE_SYMBOL[selectedRuntimeMode]}
                    size={16}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                </Pressable>
              ) : (
                <View className="h-8 flex-row items-center gap-1.5 rounded-full bg-muted/40 px-2.5">
                  <SymbolView
                    name={RUNTIME_MODE_SYMBOL[action.targetRuntimeMode ?? "auto-accept-edits"]}
                    size={14}
                    tintColorClassName="accent-icon-subtle"
                    type="monochrome"
                  />
                  <AppText numberOfLines={1} className="text-xs text-muted-foreground">
                    {resolveMessages(readOnlyRuntimeChoice.label)}
                  </AppText>
                </View>
              )}
            </View>

            <View className="min-w-0 flex-1 flex-row items-center justify-end gap-1.5">
              {isLaunch ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Model and reasoning effort`}
                  onPress={() => setExpandedPicker((prev) => (prev === "model" ? null : "model"))}
                  className={cn(
                    "h-8 max-w-44 flex-row items-center gap-1.5 rounded-full px-2.5",
                    expandedPicker === "model" ? "bg-muted" : "bg-muted/60 active:bg-muted",
                  )}
                >
                  <SymbolView
                    name="robot"
                    size={14}
                    tintColorClassName="accent-icon-subtle"
                    type="monochrome"
                  />
                  <AppText numberOfLines={1} className="shrink text-xs font-medium text-foreground">
                    {activeModelDisplayName}
                  </AppText>
                  {activeReasoning.currentLabel ? (
                    <AppText className="text-xs text-muted-foreground">
                      {activeReasoning.currentLabel}
                    </AppText>
                  ) : null}
                </Pressable>
              ) : (
                <View className="min-w-0 flex-row items-center gap-1.5">
                  <View className="h-8 max-w-40 flex-row items-center gap-1 rounded-full px-2">
                    <SymbolView
                      name="robot"
                      size={13}
                      tintColorClassName="accent-icon-subtle"
                      type="monochrome"
                    />
                    <AppText numberOfLines={1} className="shrink text-xs text-muted-foreground">
                      {readOnlyModelDisplayName}
                    </AppText>
                    {readOnlyEffortLabel ? (
                      <AppText className="text-xs text-muted-foreground/75">
                        {readOnlyEffortLabel}
                      </AppText>
                    ) : null}
                  </View>
                  {action.targetContextUsage ? (
                    <View className="h-6 items-center justify-center rounded-full border border-border px-1.5">
                      <AppText className="text-xs text-muted-foreground">
                        {action.targetContextUsage.percent}%
                      </AppText>
                    </View>
                  ) : null}
                </View>
              )}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isLaunch ? gt`Create thread and send` : gt`Confirm and send`}
                disabled={!canSubmit}
                onPress={() => {
                  void handleSubmit();
                }}
                className={cn(
                  "size-9 shrink-0 items-center justify-center rounded-full bg-primary",
                  !canSubmit && "opacity-45",
                )}
              >
                {submitting ? (
                  <AppActivityIndicator size="small" />
                ) : (
                  <SymbolView
                    name="arrow.up"
                    size={16}
                    tintColorClassName="accent-primary-foreground"
                    type="monochrome"
                  />
                )}
              </Pressable>
            </View>
          </View>
        </View>
      }
    >
      {/* Top context pill + optional Worktree toggle chip */}
      <View className="flex-row flex-wrap items-center gap-1.5">
        <View className="max-w-full flex-row items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
          <SheetProjectBadge
            environmentId={environmentId}
            projectId={targetProjectId}
            projectName={targetProjectName}
          />
          <AppText className="text-xs text-muted-foreground">{verbLabel}</AppText>
          {isLaunch ? (
            <AppText numberOfLines={1} className="shrink text-xs font-semibold text-foreground">
              {targetProjectName}
            </AppText>
          ) : (
            <>
              <AppText numberOfLines={1} className="shrink text-xs text-muted-foreground">
                {targetProjectName}
              </AppText>
              <AppText className="text-xs text-muted-foreground/50">/</AppText>
              <AppText numberOfLines={1} className="shrink text-xs font-semibold text-foreground">
                {targetThreadName}
              </AppText>
            </>
          )}
        </View>

        {isLaunch && action.resolvedTarget.isGitRepo !== false ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Switch between local workspace and a new worktree`}
            onPress={() => setWorkspaceMode((prev) => (prev === "worktree" ? "root" : "worktree"))}
            className="flex-row items-center gap-1 rounded-full bg-muted px-2.5 py-1 active:opacity-80"
          >
            <SymbolView
              name={workspaceMode === "worktree" ? "arrow.triangle.branch" : "laptopcomputer"}
              size={12}
              tintColorClassName="accent-icon-subtle"
              type="monochrome"
            />
            <AppText className="text-xs text-muted-foreground">
              {workspaceMode === "worktree"
                ? gt`Worktree · ${{ branch: branchLabel }}`
                : gt`Local · ${{ branch: branchLabel }}`}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {permissionChangeNotice ? (
        <AppText className="text-xs font-medium text-warning">{permissionChangeNotice}</AppText>
      ) : null}

      {errorNotice ? (
        <AppText className="text-xs text-destructive">{errorNotice}</AppText>
      ) : infoNotice ? (
        <AppText className="text-xs text-muted-foreground">{infoNotice}</AppText>
      ) : null}

      {isLaunch ? (
        <AppTextInput
          value={draftTitle}
          onChangeText={(text) => onDraftChange({ draftTitle: text })}
          placeholder={gt`New thread title…`}
          accessibilityLabel={gt`New thread title`}
          className={cn(PLAIN_INPUT_CLASS_NAME, "text-base font-semibold text-foreground")}
        />
      ) : null}

      {/* Unconstrained multiline message editor; FitSheet ScrollView handles long body overflow */}
      <AppTextInput
        multiline
        scrollEnabled={false}
        textAlignVertical="top"
        value={draftMessage}
        onChangeText={(text) => onDraftChange({ draftMessage: text })}
        placeholder={gt`Edit message before sending…`}
        accessibilityLabel={gt`Action message`}
        className={cn(PLAIN_INPUT_CLASS_NAME, "min-h-24 text-sm leading-relaxed text-foreground")}
      />
    </FitSheet>
  );
}

/**
 * Native system Sheet host for Mobile In-Place Action Cards.
 */
export function MobileActionComposerSheetHost() {
  const gt = useGT();
  const active = useAtomValue(mobileActiveActionSheetAtom);
  const action = useAtomValue(mobileActionCardsStoreAtom, (snapshot) => {
    if (!active) return null;
    const scope = snapshot.scopes[actionScopeKey(active.environmentId, active.threadId)];
    return scope?.actionsById[active.actionId] ?? null;
  });
  const executeAction = useMobileExecuteActionCard(
    active?.environmentId ?? null,
    active?.threadId ?? null,
  );

  if (!active || !action) return null;

  const isLaunch = isLaunchLikeAction(action);
  const title = isLaunch
    ? gt`New thread`
    : action.kind === "followup_prompt"
      ? gt`Reply`
      : gt`Send to thread`;

  return (
    <Sheet
      title={title}
      headerStyle="centered-close"
      initialDetent={0.62}
      onClose={closeMobileActionComposerSheet}
    >
      <MobileActionComposerSheetContent
        key={`${bottegaActionComposerResetKey(action)}:${active.confirmationRevision}`}
        environmentId={active.environmentId}
        threadId={active.threadId}
        action={action}
        draftMessage={active.draftMessage}
        draftTitle={active.draftTitle}
        previewReason={active.previewReason}
        reviewedTargetRuntimeMode={active.reviewedTargetRuntimeMode}
        onAcknowledgePermissions={acknowledgeMobileActiveActionPermissions}
        onDraftChange={updateMobileActiveActionDraft}
        onSubmit={async (submission) =>
          executeAction({
            action,
            executionIntent: "preview_confirmed",
            editedMessage: submission.editedMessage,
            editedTitle: submission.editedTitle,
            fallbackLaunch: submission.fallbackLaunch,
            launchOptions: submission.launchOptions,
            expectedTargetRuntimeMode: submission.expectedTargetRuntimeMode,
          })
        }
      />
    </Sheet>
  );
}
