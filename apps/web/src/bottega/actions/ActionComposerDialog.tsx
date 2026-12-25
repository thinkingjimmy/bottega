/**
 * [INPUT]: Active action composer state from `actionsStore.ts`, live `BottegaActionView`, server provider catalog, and managed policy limits.
 * [OUTPUT]: Unified H1 zero-divider Action Composer Dialog (Desktop/Web) with P0 footer boundaries: editable title/worktree/permission/model for `launch_thread` & hard-stale fallback, and read-only target state + context ring for `send_to_thread` & `followup_prompt`.
 * [POS]: Host confirmation and edit modal shared by all Web/Desktop In-Place Action Cards.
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
import { useGT, useMessages } from "gt-react";
import { ArrowUpIcon, BotIcon, CheckIcon, GitBranchIcon, LaptopIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { PermissionSliderPopup } from "~/bottega/composer/sliders/PermissionSlider";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { getDisplayModelName } from "~/components/chat/providerIconUtils";
import {
  resolveRuntimeModeOption,
  runtimeModeDenial,
  runtimeModeOptions,
} from "~/components/chat/runtimeModeConfig";
import { Dialog, DialogPopup } from "~/components/ui/dialog";
import { Menu, MenuTrigger } from "~/components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipProvider, SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";
import { useProject, useServerConfigs } from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";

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
} from "./actions.logic";
import {
  acknowledgeActiveActionComposerPermissions,
  actionCardsStoreAtom,
  activeActionComposerAtom,
  closeActionComposerDialog,
  updateActiveActionComposerDraft,
  useExecuteActionCard,
} from "./actionsStore";

function ContextUsageRing({ percent }: { readonly percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 6.5;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="shrink-0">
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="1.8"
      />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={offset.toFixed(1)}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

function ActionProjectBadge({
  environmentId,
  projectId,
  projectName,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly projectName: string | null;
}) {
  const project = useProject(projectId ? scopeProjectRef(environmentId, projectId) : null);
  if (project) {
    return <ProjectFavicon project={project} className="size-3.5 shrink-0" />;
  }
  const identity = deriveProjectIdentity(projectName ?? "Bottega");
  return (
    <ProjectMonogram
      text={identity.monogram}
      color={identity.color}
      className="size-3.5 shrink-0"
    />
  );
}

function listAvailableModels(providers: ReadonlyArray<ServerProvider>): ReadonlyArray<{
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
        name: getDisplayModelName(model, { preferShortName: true }),
      });
    }
  }
  return entries;
}

export interface ActionComposerDialogContentProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly action: BottegaActionView;
  readonly draftMessage: string;
  readonly draftTitle: string;
  readonly previewReason?: string | undefined;
  readonly reviewedTargetRuntimeMode?: RuntimeMode | null | undefined;
  readonly providersOverride?: ReadonlyArray<ServerProvider> | undefined;
  readonly onAcknowledgePermissions?: ((nextMode: RuntimeMode | null) => void) | undefined;
  readonly onDraftChange: (patch: {
    readonly draftMessage?: string | undefined;
    readonly draftTitle?: string | undefined;
  }) => void;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly editedMessage: string;
    readonly editedTitle?: string | undefined;
    readonly fallbackLaunch?: boolean | undefined;
    readonly launchOptions?: BottegaActionLaunchOptions | undefined;
    readonly expectedTargetRuntimeMode?: RuntimeMode | null | undefined;
  }) => Promise<{ readonly ok: boolean; readonly errorMessage?: string | undefined }>;
}

export function ActionComposerDialogContent({
  environmentId,
  action,
  draftMessage,
  draftTitle,
  previewReason,
  reviewedTargetRuntimeMode: reviewedRuntimeModeProp,
  providersOverride,
  onAcknowledgePermissions,
  onDraftChange,
  onClose,
  onSubmit,
}: ActionComposerDialogContentProps) {
  const gt = useGT();
  const resolveMessages = useMessages();
  const serverConfigs = useServerConfigs();
  const managedPolicy = serverConfigs.get(environmentId)?.managedPolicy;
  const environmentProviders = useEnvironmentProviders().get(environmentId);
  const providers = providersOverride ?? environmentProviders ?? [];
  const availableModels = listAvailableModels(providers);

  const isFallback = isFallbackLaunchCandidate(action);
  const isLaunch = isLaunchLikeAction(action);
  const targetProjectId =
    (isFallback ? action.staleness.fallbackProjectId : action.resolvedTarget.projectId) ??
    action.sourceProjectId;
  const targetProjectName = action.resolvedTarget.projectName ?? gt`Project`;
  const targetThreadName = action.resolvedTarget.threadTitle ?? gt`Thread`;

  // Bind confirmation to the permissions actually displayed; any live change while open
  // requires renewed confirmation before submitting with the updated displayed ceiling.
  const [localReviewedMode, setLocalReviewedMode] = useState<RuntimeMode | null>(
    () => action.targetRuntimeMode,
  );
  const effectiveReviewedMode =
    reviewedRuntimeModeProp !== undefined ? reviewedRuntimeModeProp : localReviewedMode;
  const permissionsChangedSinceReview =
    !isLaunch && action.targetRuntimeMode !== effectiveReviewedMode;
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
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const resizeTextarea = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${Math.max(86, el.scrollHeight)}px`;
  };

  const resolvedRuntimeOptions = runtimeModeOptions.map((mode) => {
    const option = resolveRuntimeModeOption(mode, resolveMessages);
    const disabledReason = runtimeModeDenial(managedPolicy, mode, resolveMessages);
    return disabledReason ? { ...option, disabledReason } : option;
  });

  const activeRuntimeOption =
    resolvedRuntimeOptions.find((opt) => opt.mode === selectedRuntimeMode) ??
    resolveRuntimeModeOption("auto-accept-edits", resolveMessages);

  const readOnlyRuntimeOption = resolveRuntimeModeOption(
    action.targetRuntimeMode ?? "auto-accept-edits",
    resolveMessages,
  );

  const currentModelEntry = selectedModel
    ? availableModels.find(
        (m) => m.instanceId === selectedModel.instanceId && m.slug === selectedModel.model,
      )
    : availableModels[0];

  const readOnlyModelEntry = action.targetModelSelection
    ? availableModels.find(
        (m) =>
          m.instanceId === action.targetModelSelection!.instanceId &&
          m.slug === action.targetModelSelection!.model,
      )
    : undefined;

  const activeReasoning = resolveActionModelReasoningState(providers, selectedModel);
  const readOnlyReasoning = resolveActionModelReasoningState(
    providers,
    action.targetModelSelection,
  );

  const activeModelDisplayName = selectedModel
    ? (currentModelEntry?.name ??
      getDisplayModelName({ slug: selectedModel.model, name: selectedModel.model }))
    : gt`Default model`;
  const readOnlyModelDisplayName = action.targetModelSelection
    ? (readOnlyModelEntry?.name ??
      getDisplayModelName({
        slug: action.targetModelSelection.model,
        name: action.targetModelSelection.model,
      }))
    : gt`Current model`;
  const readOnlyEffortLabel =
    readOnlyReasoning.currentLabel ?? formatActionEffortLabel(action.targetModelSelection);

  const branchLabel = action.resolvedTarget.workspaceBranch ?? "main";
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
      setLocalReviewedMode(action.targetRuntimeMode);
      onAcknowledgePermissions?.(action.targetRuntimeMode);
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
    ? gt`Target thread permissions changed to ${{ mode: readOnlyRuntimeOption.label }}. Review and confirm again before sending.`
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

  const ActivePermIcon = activeRuntimeOption.icon;
  const ReadOnlyPermIcon = readOnlyRuntimeOption.icon;
  const hasReasoningControl = activeReasoning.reasoningDescriptor !== null;

  return (
    <SharedTooltipProvider>
      <div
        data-bottega-action-composer="true"
        className="flex max-h-[calc(100vh-48px)] w-full flex-col text-foreground"
      >
        {/* Top integrated header: zero gray cap, zero horizontal divider */}
        <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="inline-flex h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-muted/75 ps-1.5 pe-2.5 text-xs text-muted-foreground">
              <ActionProjectBadge
                environmentId={environmentId}
                projectId={targetProjectId}
                projectName={targetProjectName}
              />
              <span className="shrink-0">{verbLabel}</span>
              {isLaunch ? (
                <strong className="truncate font-semibold text-foreground">
                  {targetProjectName}
                </strong>
              ) : (
                <>
                  <span className="truncate font-normal text-muted-foreground">
                    {targetProjectName}
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-2xs opacity-45">
                    /
                  </span>
                  <strong className="truncate font-semibold text-foreground">
                    {targetThreadName}
                  </strong>
                </>
              )}
            </span>

            {isLaunch && action.resolvedTarget.isGitRepo !== false ? (
              <SharedTooltipTrigger
                label={gt`Switch between local workspace and a new worktree`}
                render={
                  <button
                    type="button"
                    onClick={() =>
                      setWorkspaceMode((prev) => (prev === "worktree" ? "root" : "worktree"))
                    }
                    className="inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-full bg-muted/75 px-2.5 text-2xs whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  />
                }
              >
                {workspaceMode === "worktree" ? (
                  <GitBranchIcon aria-hidden className="size-3 shrink-0" />
                ) : (
                  <LaptopIcon aria-hidden className="size-3 shrink-0" />
                )}
                <span>
                  {workspaceMode === "worktree"
                    ? gt`Worktree · ${{ branch: branchLabel }}`
                    : gt`Local · ${{ branch: branchLabel }}`}
                </span>
              </SharedTooltipTrigger>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={gt`Close`}
            className="inline-flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground/75 transition-colors hover:bg-muted hover:text-foreground"
          >
            <XIcon aria-hidden className="size-3.5" />
          </button>
        </div>

        {permissionChangeNotice ? (
          <div
            role="status"
            data-bottega-permission-change-notice="true"
            className="px-4 pt-1.5 text-xs font-medium text-warning-foreground"
          >
            {permissionChangeNotice}
          </div>
        ) : null}

        {errorNotice ? (
          <div className="px-4 pt-1.5 text-xs text-destructive">{errorNotice}</div>
        ) : infoNotice ? (
          <div className="px-4 pt-1.5 text-xs text-muted-foreground">{infoNotice}</div>
        ) : null}

        {isLaunch ? (
          <div className="px-4 pt-2">
            <input
              type="text"
              value={draftTitle}
              onChange={(event) => onDraftChange({ draftTitle: event.target.value })}
              placeholder={gt`New thread title…`}
              aria-label={gt`New thread title`}
              className="w-full border-0 bg-transparent p-0 text-base leading-snug font-semibold tracking-tight text-foreground outline-none placeholder:font-medium placeholder:text-muted-foreground/60"
            />
          </div>
        ) : null}

        {/* Scrollable body region; textarea itself has no max-height cap */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2.5 pb-2">
          <textarea
            ref={(el) => {
              if (!el) return;
              resizeTextarea(el);
            }}
            autoFocus
            value={draftMessage}
            onChange={(event) => {
              resizeTextarea(event.currentTarget);
              onDraftChange({ draftMessage: event.target.value });
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={gt`Edit message before sending…`}
            aria-label={gt`Action message`}
            className="block min-h-[86px] w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60"
          />
        </div>

        {/* 1:1 ChatComposer footer with strict P0 boundary */}
        <div className="relative flex flex-nowrap items-center justify-between gap-1.5 px-2.5 pt-0.5 pb-2.5">
          <div className="flex min-w-0 items-center gap-0.5">
            {isLaunch ? (
              <Menu>
                <MenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={gt`Permissions: ${{ mode: activeRuntimeOption.label }}`}
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap text-foreground/85 transition-colors hover:bg-muted hover:text-foreground"
                    />
                  }
                >
                  <ActivePermIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="font-normal text-muted-foreground">
                    {activeRuntimeOption.label}
                  </span>
                </MenuTrigger>
                <PermissionSliderPopup
                  side="top"
                  align="start"
                  runtimeMode={selectedRuntimeMode}
                  runtimeModeOptions={resolvedRuntimeOptions}
                  onRuntimeModeChange={(mode) => setSelectedRuntimeMode(mode)}
                />
              </Menu>
            ) : (
              <SharedTooltipTrigger
                label={gt`Target thread permission mode (read-only)`}
                render={
                  <span className="inline-flex h-7 cursor-default items-center gap-1.5 rounded-full px-2 text-xs whitespace-nowrap text-muted-foreground select-none" />
                }
              >
                <ReadOnlyPermIcon aria-hidden className="size-3.5 shrink-0" />
                <span>{readOnlyRuntimeOption.label}</span>
              </SharedTooltipTrigger>
            )}
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-1">
            {isLaunch ? (
              <Popover open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      aria-label={gt`Model and reasoning effort`}
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap text-foreground/85 transition-colors hover:bg-muted hover:text-foreground"
                    />
                  }
                >
                  <BotIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="max-w-36 truncate">{activeModelDisplayName}</span>
                  {activeReasoning.currentLabel ? (
                    <span className="text-2xs font-normal text-muted-foreground/75">
                      {activeReasoning.currentLabel}
                    </span>
                  ) : null}
                </PopoverTrigger>
                <PopoverPopup
                  side="top"
                  align="end"
                  width={hasReasoningControl ? "md" : "sm"}
                  padding="compact"
                >
                  <div
                    className={cn(
                      "grid gap-2",
                      hasReasoningControl
                        ? "grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]"
                        : "grid-cols-1",
                    )}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="px-2 pt-0.5 pb-1 text-2xs font-semibold text-muted-foreground">
                        {gt`Model`}
                      </div>
                      <div className="max-h-56 overflow-y-auto">
                        {availableModels.length > 0 ? (
                          availableModels.map((entry) => {
                            const checked =
                              selectedModel?.instanceId === entry.instanceId &&
                              selectedModel?.model === entry.slug;
                            return (
                              <button
                                key={`${entry.instanceId}:${entry.slug}`}
                                type="button"
                                role="radio"
                                aria-checked={checked}
                                onClick={() => {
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
                                    setModelPopoverOpen(false);
                                  }
                                }}
                                className={cn(
                                  "flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                                  checked
                                    ? "bg-muted font-semibold text-foreground"
                                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                                )}
                              >
                                <span className="truncate">{entry.name}</span>
                                {checked ? (
                                  <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                                ) : null}
                              </button>
                            );
                          })
                        ) : (
                          <div className="px-2 py-1.5 text-xs text-muted-foreground">
                            {activeModelDisplayName}
                          </div>
                        )}
                      </div>
                    </div>
                    {hasReasoningControl ? (
                      <div className="flex min-w-0 flex-col gap-0.5 border-s border-border/70 ps-2">
                        <div className="px-2 pt-0.5 pb-1 text-2xs font-semibold text-muted-foreground">
                          {gt`Reasoning`}
                        </div>
                        {activeReasoning.selectableOptions.map((option) => {
                          const checked = activeReasoning.currentValue === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={checked}
                              onClick={() => {
                                setSelectedModel((prev) =>
                                  prev
                                    ? applyActionModelReasoningValue(providers, prev, option.id)
                                    : prev,
                                );
                                setModelPopoverOpen(false);
                              }}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                                checked
                                  ? "bg-muted font-semibold text-foreground"
                                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                              )}
                            >
                              <span className="truncate">{option.label}</span>
                              {checked ? (
                                <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </PopoverPopup>
              </Popover>
            ) : (
              <>
                <SharedTooltipTrigger
                  label={gt`Target thread model (read-only)`}
                  render={
                    <span className="inline-flex h-7 cursor-default items-center gap-1.5 rounded-full px-2 text-xs whitespace-nowrap text-muted-foreground select-none" />
                  }
                >
                  <BotIcon aria-hidden className="size-3.5 shrink-0" />
                  <span className="max-w-36 truncate">{readOnlyModelDisplayName}</span>
                  {readOnlyEffortLabel ? (
                    <span className="text-2xs opacity-75">{readOnlyEffortLabel}</span>
                  ) : null}
                </SharedTooltipTrigger>
                {action.targetContextUsage ? (
                  <SharedTooltipTrigger
                    label={gt`Target thread context ${{ percent: action.targetContextUsage.percent }}% used`}
                    render={
                      <span className="inline-flex size-6.5 shrink-0 items-center justify-center rounded-full text-muted-foreground" />
                    }
                  >
                    <ContextUsageRing percent={action.targetContextUsage.percent} />
                  </SharedTooltipTrigger>
                ) : null}
              </>
            )}

            <SharedTooltipTrigger
              label={isLaunch ? gt`Create thread and send (⌘↵)` : gt`Confirm and send (⌘↵)`}
              render={
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => void handleSubmit()}
                  aria-label={isLaunch ? gt`Create thread and send` : gt`Confirm and send`}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-[opacity,transform] hover:opacity-90 active:scale-95 disabled:cursor-default disabled:opacity-45"
                />
              }
            >
              {submitting ? (
                <Spinner size="xs" aria-hidden />
              ) : (
                <ArrowUpIcon aria-hidden className="size-4" />
              )}
            </SharedTooltipTrigger>
          </div>
        </div>
      </div>
    </SharedTooltipProvider>
  );
}

/**
 * Global host portal for the currently active H1 Action Composer Dialog.
 * Mounted once at the root shell (or rendered lazily when an action opens).
 */
export function ActionComposerDialogHost() {
  const active = useAtomValue(activeActionComposerAtom);
  const action = useAtomValue(actionCardsStoreAtom, (snapshot) => {
    if (!active) return null;
    const scope = snapshot.scopes[actionScopeKey(active.environmentId, active.threadId)];
    return scope?.actionsById[active.actionId] ?? null;
  });
  const executeAction = useExecuteActionCard(
    active?.environmentId ?? null,
    active?.threadId ?? null,
  );

  const open = active !== null && action !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeActionComposerDialog();
      }}
    >
      <DialogPopup showCloseButton={false} className="max-w-xl">
        {active && action ? (
          <ActionComposerDialogContent
            key={`${bottegaActionComposerResetKey(action)}:${active.confirmationRevision}`}
            environmentId={active.environmentId}
            threadId={active.threadId}
            action={action}
            draftMessage={active.draftMessage}
            draftTitle={active.draftTitle}
            previewReason={active.previewReason}
            reviewedTargetRuntimeMode={active.reviewedTargetRuntimeMode}
            onAcknowledgePermissions={acknowledgeActiveActionComposerPermissions}
            onDraftChange={updateActiveActionComposerDraft}
            onClose={closeActionComposerDialog}
            onSubmit={async (submission) => {
              const result = await executeAction({
                action,
                executionIntent: "preview_confirmed",
                editedMessage: submission.editedMessage,
                editedTitle: submission.editedTitle,
                fallbackLaunch: submission.fallbackLaunch,
                launchOptions: submission.launchOptions,
                expectedTargetRuntimeMode: submission.expectedTargetRuntimeMode,
              });
              return result;
            }}
          />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
