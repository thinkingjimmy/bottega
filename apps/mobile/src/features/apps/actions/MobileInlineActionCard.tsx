/**
 * [INPUT]: Live scoped `BottegaActionView`, mobile thread/environment context, operator permission scope, and navigation/execution hooks.
 * [OUTPUT]: Mobile M1 zero-divider hairline card (`MobileInlineActionCard`) with single-pill CTA, body-tap preview Sheet trigger, 6-state machine, and silent plain-text degradation for unregistered actions.
 * [POS]: Rendered inline inside `ThreadFeed.tsx` (`AssistantMarkdownBlocks`) via block-level markdown segmentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionView } from "@t3tools/contracts/bottega";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { useProject } from "../../../state/entities";
import { useEnvironmentScope } from "../../../state/session";
import { RUNTIME_MODE_CHOICES } from "../../threads/thread-settings-options";
import { isMobileFallbackLaunchAction, isMobileLaunchLikeAction } from "./mobileActions.logic";
import {
  openMobileActionComposerSheet,
  useMobileExecuteActionCard,
  useMobileNavigateToActionTarget,
  useMobileScopedActionCard,
} from "./mobileActionsStore";

function MobileCardProjectBadge({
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

export function MobileInlineActionCard({
  environmentId,
  threadId,
  actionId,
  fallbackLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly actionId: string;
  readonly fallbackLabel: string;
}) {
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const { action } = useMobileScopedActionCard(environmentId, threadId, actionId);
  const executeAction = useMobileExecuteActionCard(environmentId, threadId);
  const navigateToTarget = useMobileNavigateToActionTarget(environmentId);

  // Defense Layer 2 & Guest read-only view: unregistered / cross-thread / non-operator mutating
  // links degrade silently to plain muted text without card chrome or press behavior.
  if (!action || !threadId || (!canOperate && action.kind !== "open_target")) {
    return (
      <AppText className="my-1 text-sm text-muted-foreground">
        {action?.label ?? fallbackLabel}
      </AppText>
    );
  }

  return (
    <MobileInlineActionCardView
      environmentId={environmentId}
      action={action}
      onDirectExecute={() => {
        if (!canOperate && action.kind === "open_target") {
          void navigateToTarget(action, action.result);
          return;
        }
        void executeAction({ action, executionIntent: "direct" });
      }}
      onOpenPreview={() => {
        openMobileActionComposerSheet({
          environmentId,
          threadId,
          action,
        });
      }}
      onOpenDoneLink={() => {
        void navigateToTarget(action, action.result);
      }}
    />
  );
}

function MobileInlineActionCardView({
  environmentId,
  action,
  onDirectExecute,
  onOpenPreview,
  onOpenDoneLink,
}: {
  readonly environmentId: EnvironmentId;
  readonly action: BottegaActionView;
  readonly onDirectExecute: () => void;
  readonly onOpenPreview: () => void;
  readonly onOpenDoneLink: () => void;
}) {
  const gt = useGT();
  const resolveMessages = useMessages();
  const isOpen = action.kind === "open_target";
  const isDone = action.status === "done";
  const isExecuting = action.status === "executing";
  const isFailed = action.status === "failed";
  const isHardStale = action.staleness.kind === "hard";
  const isSoftStale = action.staleness.kind === "soft";
  const isFallback = isMobileFallbackLaunchAction(action);
  const isLaunch = isMobileLaunchLikeAction(action);
  const mustPreview = action.requiresPreview;

  // Quiet single-line done receipt matching desktop A2.
  if (isDone) {
    const donePrefix = isLaunch
      ? gt`Created`
      : action.kind === "send_to_thread"
        ? gt`Sent`
        : gt`Started`;
    const doneLinkLabel =
      action.kind === "followup_prompt"
        ? gt`View reply`
        : isLaunch
          ? gt`Open thread`
          : gt`View thread`;
    return (
      <View className="my-2 flex-row items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 py-2 ps-3 pe-2.5">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <SymbolView
            name="checkmark"
            size={13}
            tintColorClassName="accent-success"
            type="monochrome"
          />
          <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs text-muted-foreground">
            {donePrefix} · {action.label}
          </AppText>
        </View>
        {action.kind !== "followup_prompt" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={doneLinkLabel}
            onPress={onOpenDoneLink}
            className="flex-row items-center gap-1 rounded-lg px-2 py-1 active:bg-muted"
          >
            <AppText className="text-xs font-medium text-foreground">{doneLinkLabel}</AppText>
            <SymbolView
              name="arrow.up.right"
              size={11}
              tintColorClassName="accent-foreground"
              type="monochrome"
            />
          </Pressable>
        ) : null}
      </View>
    );
  }

  const projectName = action.resolvedTarget.projectName ?? gt`Bottega`;
  const secondaryLabel =
    action.kind === "launch_thread"
      ? gt`New thread`
      : (action.resolvedTarget.threadTitle ??
        action.resolvedTarget.artifactTitle ??
        action.resolvedTarget.tableName ??
        null);

  const runtimeLabel = (() => {
    if (action.targetRuntimeMode !== "auto" && action.targetRuntimeMode !== "full-access") {
      return null;
    }
    const found = RUNTIME_MODE_CHOICES.find((choice) => choice.mode === action.targetRuntimeMode);
    return found ? resolveMessages(found.label) : action.targetRuntimeMode;
  })();

  const statusToken = (() => {
    if (isHardStale) {
      if (action.staleness.reason === "project_moving") return gt`Project moving`;
      if (action.staleness.reason === "project_moved_out") return gt`Project moved`;
      if (action.staleness.reason === "project_not_found") return gt`Project unavailable`;
      return gt`Original thread archived`;
    }
    if (isOpen) return null;
    if (action.kind === "launch_thread") {
      return action.targetModelSelection?.model ?? null;
    }
    if (runtimeLabel) return runtimeLabel;
    if (action.declaredSideFx === "external") return gt`Draft only`;
    if (isSoftStale) return gt`Earlier briefing`;
    return null;
  })();

  const showWarningDot =
    !isHardStale &&
    !isOpen &&
    (action.targetRuntimeMode === "auto" || action.targetRuntimeMode === "full-access");

  const primaryCtaLabel = isOpen
    ? gt`Open`
    : isFallback || action.kind === "launch_thread"
      ? gt`New thread`
      : action.kind === "send_to_thread"
        ? mustPreview
          ? gt`Preview & send`
          : gt`Send`
        : action.declaredSideFx === "external"
          ? gt`Preview draft`
          : mustPreview
            ? gt`Preview`
            : gt`Run`;

  const executingLabel = isLaunch ? gt`Creating…` : gt`Sending…`;
  const disabledHardUnrecoverable = isHardStale && !isFallback && !isOpen;
  const showChevronHint = !isOpen && !mustPreview && !isFailed && !disabledHardUnrecoverable;

  const handleCardPress = () => {
    if (isExecuting || disabledHardUnrecoverable) return;
    if (isOpen) {
      onDirectExecute();
    } else {
      onOpenPreview();
    }
  };

  const handleCtaPress = () => {
    if (isExecuting || disabledHardUnrecoverable) return;
    if (isOpen) {
      onDirectExecute();
      return;
    }
    if (mustPreview || isFailed) {
      onOpenPreview();
      return;
    }
    onDirectExecute();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      disabled={isExecuting || disabledHardUnrecoverable}
      onPress={handleCardPress}
      className={cn(
        "my-2 gap-1.5 rounded-2xl border px-3.5 py-2.5 active:opacity-90",
        isHardStale
          ? "border-dashed border-border bg-transparent"
          : isFailed
            ? "border-destructive/50 bg-card"
            : "border-border bg-card",
        isSoftStale && "opacity-80",
      )}
    >
      {/* Row 1: Full-width target path + quiet right-aligned monochrome status token */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <MobileCardProjectBadge
            environmentId={environmentId}
            projectId={action.resolvedTarget.projectId}
            projectName={projectName}
          />
          <AppText numberOfLines={1} className="shrink text-xs text-muted-foreground">
            {projectName}
          </AppText>
          {secondaryLabel ? (
            <>
              <AppText className="text-xs text-muted-foreground/50">/</AppText>
              <AppText
                numberOfLines={1}
                className="min-w-0 flex-1 text-xs font-medium text-foreground/75"
              >
                {secondaryLabel}
              </AppText>
            </>
          ) : null}
        </View>
        {statusToken ? (
          <View className="shrink-0 flex-row items-center gap-1.5">
            {showWarningDot ? <View className="size-1.5 rounded-full bg-warning" /> : null}
            <AppText numberOfLines={1} className="text-xs text-muted-foreground">
              {statusToken}
            </AppText>
          </View>
        ) : null}
      </View>

      {/* Row 2: Sculptural action title + subtle chevron hint + single tactile rounded-pill CTA */}
      <View className="flex-row items-center justify-between gap-2.5">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          {isFailed ? (
            <SymbolView
              name="exclamationmark.circle"
              size={14}
              tintColorClassName="accent-destructive"
              type="monochrome"
            />
          ) : null}
          <AppText numberOfLines={2} className="min-w-0 flex-1 text-sm font-medium text-foreground">
            {action.label}
          </AppText>
          {showChevronHint ? (
            <SymbolView
              name="chevron.right"
              size={12}
              tintColorClassName="accent-icon-subtle"
              type="monochrome"
            />
          ) : null}
        </View>

        {disabledHardUnrecoverable ? (
          <AppText className="text-xs text-muted-foreground">{gt`Unavailable`}</AppText>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isFailed ? gt`Retry` : primaryCtaLabel}
            disabled={isExecuting}
            onPress={(event) => {
              event.stopPropagation();
              handleCtaPress();
            }}
            className={cn(
              "h-8 shrink-0 flex-row items-center justify-center gap-1 rounded-full px-3.5",
              isOpen ? "bg-transparent px-2 active:bg-muted" : "bg-muted active:bg-primary/20",
              isExecuting && "opacity-65",
            )}
          >
            {isExecuting ? (
              <>
                <AppActivityIndicator size="small" />
                <AppText className="text-xs font-medium text-foreground">{executingLabel}</AppText>
              </>
            ) : isOpen ? (
              <>
                <AppText className="text-xs font-medium text-muted-foreground">
                  {primaryCtaLabel}
                </AppText>
                <SymbolView
                  name="arrow.up.right"
                  size={12}
                  tintColorClassName="accent-icon-subtle"
                  type="monochrome"
                />
              </>
            ) : (
              <AppText className="text-xs font-medium text-foreground">
                {isFailed ? gt`Retry` : primaryCtaLabel}
              </AppText>
            )}
          </Pressable>
        )}
      </View>

      {isFailed && action.errorMessage ? (
        <AppText numberOfLines={2} className="text-xs text-destructive">
          {action.errorMessage}
        </AppText>
      ) : null}
    </Pressable>
  );
}
