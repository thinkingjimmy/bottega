/**
 * [INPUT]: Live scoped `BottegaActionView`, thread/environment context, streaming state, and HAST action links from `ChatMarkdown`.
 * [OUTPUT]: Desktop/Web A2 two-row hairline gallery card (`ChatInlineActionCard`), pure presentational view (`ChatInlineActionCardView`), inline fallback chip, and single-call Markdown node adapters for `ChatMarkdown.tsx`.
 * [POS]: Web/Desktop P0 In-Place Action Cards UI rendered directly beneath relevant Markdown sections.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionView } from "@t3tools/contracts/bottega";
import { parseBottegaActionHref } from "@t3tools/shared/bottega/actionLinks";
import { useGT, useMessages } from "gt-react";
import type { Element as HastElement } from "hast";
import { AlertCircleIcon, ArrowUpRightIcon, CheckIcon, SlidersHorizontalIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { getDisplayModelName } from "~/components/chat/providerIconUtils";
import { resolveRuntimeModeOption } from "~/components/chat/runtimeModeConfig";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";
import { useProject } from "~/state/entities";

import {
  type ExtractedHastActionLink,
  extractStandaloneActionLinksFromHast,
  formatActionMarkdownCopy,
  hastActionPlainText,
  isBottegaActionHardUnrecoverable,
  isFallbackLaunchCandidate,
  isLaunchLikeAction,
} from "./actions.logic";
import {
  openActionComposerDialog,
  useActivateActionCard,
  useNavigateToActionTarget,
  useScopedActionCard,
} from "./actionsStore";

function CardProjectBadge({
  environmentId,
  projectId,
  projectName,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly projectId: ProjectId | null;
  readonly projectName: string | null;
}) {
  const project = useProject(
    environmentId && projectId ? scopeProjectRef(environmentId, projectId) : null,
  );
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

export interface ChatInlineActionCardViewProps {
  readonly environmentId: EnvironmentId | null;
  readonly action: BottegaActionView;
  readonly isStreaming?: boolean | undefined;
  readonly onDirectExecute: () => void;
  readonly onOpenPreview: () => void;
  readonly onOpenDoneLink: () => void;
}

/**
 * Pure A2 gallery hairline card view implementing the 6-state machine (`idle`, `preview`,
 * `executing`, `done`, `failed`, `stale`) with Sidebar two-row cadence and zero horizontal dividers.
 */
export function ChatInlineActionCardView({
  environmentId,
  action,
  isStreaming = false,
  onDirectExecute,
  onOpenPreview,
  onOpenDoneLink,
}: ChatInlineActionCardViewProps) {
  const gt = useGT();
  const resolveMessages = useMessages();
  const copyText = formatActionMarkdownCopy(action);
  const isOpen = action.kind === "open_target";
  const isDone = action.status === "done";
  const isExecuting = action.status === "executing";
  const isFailed = action.status === "failed";
  const isHardStale = action.staleness.kind === "hard";
  const isSoftStale = action.staleness.kind === "soft";
  const isFallback = isFallbackLaunchCandidate(action);
  const isLaunch = isLaunchLikeAction(action);
  const mustPreview = action.requiresPreview;

  // Streaming stability: reserve exact two-row card height (70px) until streaming settles.
  if (isStreaming) {
    return (
      <div
        data-bottega-action-card={action.actionId}
        data-bottega-non-citation="true"
        data-markdown-copy={copyText}
        data-state="streaming"
        className="my-2 flex min-h-[70px] flex-col justify-center gap-1.5 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 opacity-80 shadow-2xs"
      >
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CardProjectBadge
            environmentId={environmentId}
            projectId={action.resolvedTarget.projectId}
            projectName={action.resolvedTarget.projectName}
          />
          <span className="truncate">{action.resolvedTarget.projectName ?? gt`Bottega`}</span>
        </div>
        <div className="truncate text-sm font-medium text-foreground">{action.label}</div>
      </div>
    );
  }

  // Quiet single-line done receipt (zero loud green fill, zero timeline toast banner).
  if (isDone) {
    const donePrefix = isLaunch
      ? gt`Created`
      : action.kind === "send_to_thread"
        ? gt`Sent`
        : gt`Started`;
    const doneLinkLabel =
      action.kind === "followup_prompt"
        ? gt`View reply ↓`
        : isLaunch
          ? gt`Open thread ↗`
          : gt`View thread ↗`;
    return (
      <div
        data-bottega-action-card={action.actionId}
        data-bottega-non-citation="true"
        data-markdown-copy={copyText}
        data-state="done"
        className="my-2 flex items-center justify-between gap-2.5 rounded-lg border border-border/60 bg-muted/35 py-2 ps-3 pe-2.5"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <CheckIcon aria-hidden className="size-3.5 shrink-0 text-success-foreground" />
          <span className="truncate">
            {donePrefix} · {action.label}
          </span>
        </span>
        <button
          type="button"
          onClick={onOpenDoneLink}
          className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted"
        >
          {doneLinkLabel}
        </button>
      </div>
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

  // Ultra-quiet monochrome metadata token (5px warm amber dot ONLY for auto/full-access).
  const renderStatusToken = () => {
    if (isHardStale) {
      const staleLabel =
        action.staleness.reason === "project_moving"
          ? gt`Project moving`
          : action.staleness.reason === "project_moved_out"
            ? gt`Project moved`
            : action.staleness.reason === "project_not_found"
              ? gt`Project unavailable`
              : gt`Original thread archived`;
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground/80">
          {staleLabel}
        </span>
      );
    }
    if (isOpen) return null;
    if (action.kind === "launch_thread") {
      if (!action.targetModelSelection) return null;
      return (
        <span className="inline-flex shrink-0 items-center text-2xs whitespace-nowrap text-muted-foreground/75">
          {getDisplayModelName({
            slug: action.targetModelSelection.model,
            name: action.targetModelSelection.model,
          })}
        </span>
      );
    }
    if (action.targetRuntimeMode === "auto" || action.targetRuntimeMode === "full-access") {
      const modeOption = resolveRuntimeModeOption(action.targetRuntimeMode, resolveMessages);
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs font-medium whitespace-nowrap text-muted-foreground">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
          <span>{modeOption.label}</span>
        </span>
      );
    }
    if (action.declaredSideFx === "external") {
      return (
        <span className="inline-flex shrink-0 items-center text-2xs whitespace-nowrap text-muted-foreground/80">
          {gt`Draft only`}
        </span>
      );
    }
    if (isSoftStale) {
      return (
        <span className="inline-flex shrink-0 items-center text-2xs whitespace-nowrap text-muted-foreground/75">
          {gt`Earlier briefing`}
        </span>
      );
    }
    return null;
  };

  const primaryCtaLabel = isOpen
    ? gt`Open`
    : isFallback
      ? gt`New thread`
      : action.kind === "launch_thread"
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
  const disabledHardUnrecoverable = isBottegaActionHardUnrecoverable(action);
  const handleCardHit = () => {
    if (isExecuting || disabledHardUnrecoverable) return;
    if (isOpen) {
      onDirectExecute();
    } else {
      onOpenPreview();
    }
  };

  return (
    <div
      data-bottega-action-card={action.actionId}
      data-bottega-non-citation="true"
      data-markdown-copy={copyText}
      data-state={action.status}
      data-stale={action.staleness.kind === "none" ? undefined : action.staleness.kind}
      className={cn(
        "my-2 flex min-h-[70px] flex-col gap-1.5 rounded-xl border px-3.5 py-2.5 transition-[border-color,box-shadow,background-color]",
        isHardStale
          ? "border-dashed border-border/80 bg-transparent shadow-none"
          : isFailed
            ? "border-destructive/45 bg-card shadow-2xs"
            : "border-border/80 bg-card shadow-2xs hover:border-border hover:shadow-xs",
        isSoftStale && "opacity-80",
      )}
    >
      {/* Row 1: Sidebar eyebrow + right-aligned borderless status token */}
      <button
        type="button"
        disabled={isExecuting || disabledHardUnrecoverable}
        onClick={handleCardHit}
        className="flex w-full min-w-0 cursor-pointer items-center justify-between gap-2.5 text-left disabled:cursor-default"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs leading-tight">
          <CardProjectBadge
            environmentId={environmentId}
            projectId={action.resolvedTarget.projectId}
            projectName={projectName}
          />
          <span className="max-w-36 shrink-0 truncate font-normal text-muted-foreground">
            {projectName}
          </span>
          {secondaryLabel ? (
            <>
              <span aria-hidden="true" className="shrink-0 text-2xs text-muted-foreground/45">
                /
              </span>
              <span className="min-w-0 flex-1 truncate font-medium text-foreground/75">
                {secondaryLabel}
              </span>
            </>
          ) : null}
        </span>
        {renderStatusToken()}
      </button>

      {/* Row 2: Sculptural action title + tactile soft-filled CTA (split or single by requiresPreview) */}
      <div className="flex min-w-0 items-center justify-between gap-3">
        <button
          type="button"
          disabled={isExecuting || disabledHardUnrecoverable}
          onClick={handleCardHit}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-0.5 text-left disabled:cursor-default"
        >
          {isFailed ? (
            <AlertCircleIcon aria-hidden className="size-3.5 shrink-0 text-destructive" />
          ) : null}
          <span className="min-w-0 truncate text-sm leading-snug font-medium tracking-tight text-foreground">
            {action.label}
          </span>
        </button>

        {isOpen ? (
          <button
            type="button"
            disabled={disabledHardUnrecoverable}
            onClick={(event) => {
              event.stopPropagation();
              if (!disabledHardUnrecoverable) onDirectExecute();
            }}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-45"
          >
            <span>{primaryCtaLabel}</span>
            <ArrowUpRightIcon aria-hidden className="size-3.5" />
          </button>
        ) : disabledHardUnrecoverable ? (
          <span className="text-xs text-muted-foreground/75">{gt`Unavailable`}</span>
        ) : mustPreview || isFailed ? (
          <button
            type="button"
            disabled={isExecuting}
            onClick={(event) => {
              event.stopPropagation();
              onOpenPreview();
            }}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-muted/75 px-3 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-primary hover:text-primary-foreground active:scale-98 disabled:cursor-default disabled:opacity-65"
          >
            {isExecuting ? (
              <>
                <Spinner size="xs" aria-hidden />
                <span>{executingLabel}</span>
              </>
            ) : isFailed ? (
              gt`Retry`
            ) : (
              primaryCtaLabel
            )}
          </button>
        ) : (
          /* Controlled target: machined one-piece soft-filled split button */
          <div className="inline-flex shrink-0 items-stretch overflow-hidden rounded-lg bg-muted/75">
            <button
              type="button"
              disabled={isExecuting}
              onClick={(event) => {
                event.stopPropagation();
                onDirectExecute();
              }}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:cursor-default disabled:opacity-65"
            >
              {isExecuting ? (
                <>
                  <Spinner size="xs" aria-hidden />
                  <span>{executingLabel}</span>
                </>
              ) : (
                primaryCtaLabel
              )}
            </button>
            <span aria-hidden="true" className="my-1.5 w-px bg-border/90" />
            <SharedTooltipTrigger
              label={gt`Preview and edit before sending`}
              render={
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenPreview();
                  }}
                  aria-label={gt`Preview and edit before sending`}
                  className="inline-flex size-7 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                />
              }
            >
              <SlidersHorizontalIcon aria-hidden className="size-3.5" />
            </SharedTooltipTrigger>
          </div>
        )}
      </div>

      {isFailed && action.errorMessage ? (
        <div className="truncate text-xs text-destructive">{action.errorMessage}</div>
      ) : null}
    </div>
  );
}

/**
 * Connected A2 card backed by the scoped Thread Action Registry store.
 * Unregistered, cross-thread, or non-operable actions degrade silently to muted plain text.
 */
function ChatInlineActionCard({
  environmentId,
  threadId,
  actionId,
  fallbackLabel,
  canOperateHost,
  isStreaming = false,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly actionId: string;
  readonly fallbackLabel: string;
  readonly canOperateHost: boolean;
  readonly isStreaming?: boolean | undefined;
}) {
  const { action } = useScopedActionCard(environmentId, threadId, actionId);
  const activateAction = useActivateActionCard(environmentId, threadId, canOperateHost);
  const navigateToTarget = useNavigateToActionTarget(environmentId);

  // Defense Layer 2 & Guest read-only view: unregistered / cross-thread / non-operator mutating
  // actions NEVER render card chrome or clickable hrefs.
  if (!action || !environmentId || !threadId) {
    return (
      <span
        data-bottega-action-degraded="true"
        data-markdown-copy={fallbackLabel}
        className="text-muted-foreground"
      >
        {fallbackLabel}
      </span>
    );
  }
  if (!canOperateHost && action.kind !== "open_target") {
    return (
      <span
        data-bottega-action-degraded="true"
        data-markdown-copy={formatActionMarkdownCopy(action)}
        className="text-muted-foreground"
      >
        {action.label}
      </span>
    );
  }

  return (
    <ChatInlineActionCardView
      environmentId={environmentId}
      action={action}
      isStreaming={isStreaming}
      onDirectExecute={() => activateAction(action)}
      onOpenPreview={() => {
        openActionComposerDialog({
          environmentId,
          threadId,
          action,
        });
      }}
      onOpenDoneLink={() => {
        navigateToTarget(action, action.result);
      }}
    />
  );
}

/**
 * Renders a standalone Markdown paragraph/list item containing 1-2 Bottega action anchors as
 * in-place A2 gallery cards (stacked cleanly when 2 anchors appear together).
 */
function ChatInlineActionGroup({
  links,
  environmentId,
  threadId,
  canOperateHost,
  isStreaming,
}: {
  readonly links: ReadonlyArray<ExtractedHastActionLink>;
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly canOperateHost: boolean;
  readonly isStreaming: boolean;
}) {
  return (
    <div className="my-1.5 flex flex-col gap-1.5">
      {links.map((link) => (
        <ChatInlineActionCard
          key={link.actionId}
          environmentId={environmentId}
          threadId={threadId}
          actionId={link.actionId}
          fallbackLabel={link.fallbackLabel}
          canOperateHost={canOperateHost}
          isStreaming={isStreaming}
        />
      ))}
    </div>
  );
}

/**
 * Discreet inline capsule fallback when a valid Bottega action link is mixed into ordinary prose.
 * Shares subscription, read-only local navigation, receipt handling, and hard-stale guards with
 * standalone cards.
 */
function ChatInlineActionPill({
  environmentId,
  threadId,
  actionId,
  fallbackLabel,
  canOperateHost,
  isStreaming,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly actionId: string;
  readonly fallbackLabel: string;
  readonly canOperateHost: boolean;
  readonly isStreaming: boolean;
}) {
  const { action } = useScopedActionCard(environmentId, threadId, actionId);
  const activateAction = useActivateActionCard(environmentId, threadId, canOperateHost);

  if (
    !action ||
    !environmentId ||
    !threadId ||
    (!canOperateHost && action.kind !== "open_target")
  ) {
    return (
      <span
        data-bottega-action-degraded="true"
        data-markdown-copy={fallbackLabel}
        className="text-muted-foreground"
      >
        {fallbackLabel}
      </span>
    );
  }

  const disabled =
    isStreaming || action.status === "executing" || isBottegaActionHardUnrecoverable(action);

  return (
    <button
      type="button"
      disabled={disabled}
      data-bottega-non-citation="true"
      data-markdown-copy={formatActionMarkdownCopy(action)}
      onClick={() => activateAction(action)}
      className="mx-0.5 inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-muted/75 px-2.5 align-baseline text-xs font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:cursor-default disabled:opacity-60"
    >
      {action.status === "done" ? (
        <CheckIcon aria-hidden className="size-3 text-success-foreground" />
      ) : null}
      <span>{action.label}</span>
    </button>
  );
}

export interface ChatMarkdownActionRenderContext {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly canOperateHost: boolean;
  readonly isStreaming: boolean;
}

/**
 * Single-call adapter for inherited `ChatMarkdown.tsx` `<p>` / `<li>` renderers.
 */
export function renderBottegaActionGroupForNode(
  node: HastElement | undefined,
  ctx: ChatMarkdownActionRenderContext,
): ReactNode | null {
  const links = extractStandaloneActionLinksFromHast(node);
  if (!links) return null;
  return (
    <ChatInlineActionGroup
      links={links}
      environmentId={ctx.environmentId}
      threadId={ctx.threadId}
      canOperateHost={ctx.canOperateHost}
      isStreaming={ctx.isStreaming}
    />
  );
}

/**
 * Single-call adapter for inherited `ChatMarkdown.tsx` `<a>` renderer.
 */
export function renderBottegaActionPillForHref(
  href: string | undefined,
  node: HastElement | undefined,
  ctx: ChatMarkdownActionRenderContext,
): ReactNode | null {
  const parsed = href ? parseBottegaActionHref(href) : null;
  if (!parsed) return null;
  return (
    <ChatInlineActionPill
      environmentId={ctx.environmentId}
      threadId={ctx.threadId}
      actionId={parsed.actionId}
      fallbackLabel={hastActionPlainText(node).trim() || parsed.actionId}
      canOperateHost={ctx.canOperateHost}
      isStreaming={ctx.isStreaming}
    />
  );
}
