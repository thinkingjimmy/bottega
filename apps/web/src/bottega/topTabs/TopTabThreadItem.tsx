/**
 * [INPUT]: Live thread shell, project/environment/provider metadata, active state, variant, and settle/unsettle callbacks.
 * [OUTPUT]: TopTabThreadItem and classifyThreadAttention helper for horizontal browser-style thread tabs.
 * [POS]: Renders connected Chrome-style active tabs, clean borderless inactive tabs, compact pinned tabs, and sidebar-identical hover cards.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomMount, useAtomValue } from "@effect/atom-react";
import {
  normalizeConnectionRowStatus,
  type EnvironmentListIssue,
  isOfflineLikeAvailability,
} from "@t3tools/client-runtime/bottega/environment-availability";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadConnectionStatus } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentMachineKind, ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { WakeIcon, CircleCheckIcon, PinIcon, Undo2Icon } from "~/bottega/icons";
import { memo, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";

import { useThreadRunningDevices } from "~/bottega/device/BottegaSidebarDevices";
import {
  environmentAvailabilityLabel,
  SidebarEnvironmentStatusDot,
} from "~/bottega/sidebar/SidebarEnvironmentStatusBadge";
import { resolveLocalCheckoutBranchMismatch } from "~/components/BranchToolbar.logic";
import { canShareWithGuestAtom } from "~/components/chat/guestShareAvailability";
import { getTriggerDisplayModelName } from "~/components/chat/providerIconUtils";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import {
  resolveThreadStatusPill,
  useRetainedValue,
  useSidebarRowSubscriptionLease,
  withoutRemovedCheckout,
} from "~/components/Sidebar.logic";
import {
  SidebarThreadTooltip,
  type SidebarProviderEntry,
} from "~/components/sidebar/SidebarThreadRow";
import { terminalStatusFromRunningIds } from "~/components/ThreadStatusIndicators";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipTrigger } from "~/components/ui/tooltip";
import { contextMenuPositionOf, contextMenuSourceOf } from "~/contextMenuSource";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { shortcutLabelForCommand } from "~/keybindings";
import { isRemoteControlCarriedAvailability } from "@t3tools/client-runtime/bottega/environment-availability";
import { cn } from "~/lib/utils";
import { shouldShowInstanceBadge } from "~/providerInstances";
import { useThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useThreadRunningTerminalIds } from "~/state/terminalSessions";
import { vcsBranchRevalidation, vcsEnvironment } from "~/state/vcs";
import { textDirection } from "~/textDirection";
import type { TopTabAttentionKind } from "./topTabBar.logic";

const EMPTY_PROJECT_ICON_FALLBACKS: ReadonlyArray<EnvironmentProject> = [];
const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();

export function classifyThreadAttention(
  thread: EnvironmentThreadShell,
  environmentAvailability?: EnvironmentListIssue,
): TopTabAttentionKind {
  if (
    thread.hasPendingApprovals ||
    thread.pendingSubagentRequest === "approval" ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest === "user_input" ||
    (thread.pendingGuestMessageCount ?? 0) > 0
  ) {
    return "attention";
  }
  if (hasUnseenRunFailure(thread)) {
    return "failed";
  }
  if (
    environmentAvailability === undefined &&
    (thread.remoteWorking ||
      (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
      thread.runtime?.status === "waiting" ||
      thread.runtime?.status === "preparing" ||
      thread.runtime?.status === "starting" ||
      thread.runtime?.status === "queued")
  ) {
    return "working";
  }
  if (hasUnseenCompletion(thread)) {
    return "unread";
  }
  return "idle";
}

export function TopTabAttentionDot({
  kind,
  className,
}: {
  readonly kind: TopTabAttentionKind;
  readonly className?: string;
}) {
  if (kind === "idle") return null;
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        kind === "attention" && "bg-warning",
        kind === "failed" && "bg-destructive",
        kind === "working" && "animate-status-pulse bg-info",
        kind === "unread" && "bg-success",
        className,
      )}
    />
  );
}

/** Smooth 8px Chrome-style concave fillet connecting the active tab into the workspace card. */
function ActiveTabFillet({ side }: { readonly side: "left" | "right" }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 8 8"
      className={cn(
        "pointer-events-none absolute -bottom-px size-2 shrink-0 overflow-visible",
        side === "left" ? "-left-2" : "-right-2 -scale-x-100",
      )}
    >
      <path d="M 0 8 L 8 8 L 8 0 A 8 8 0 0 1 0 8 Z" className="fill-background" />
      <path
        d="M 7.5 0 A 7.5 7.5 0 0 1 0 7.5"
        fill="none"
        strokeWidth="1"
        className="stroke-border/80"
      />
    </svg>
  );
}

export type TopTabVariant =
  | "pinned"
  | "tab"
  | "grouped"
  | "transient-settled"
  | "transient-snoozed";

export interface TopTabThreadItemProps {
  readonly thread: EnvironmentThreadShell;
  readonly project: EnvironmentProject | null;
  readonly projectIconFallbacks?: ReadonlyArray<EnvironmentProject>;
  readonly projectDisplayName: string | null;
  readonly environmentLabel?: string | null;
  readonly environmentMachine?: EnvironmentMachineKind;
  readonly environmentAvailability?: EnvironmentListIssue | undefined;
  readonly providerEntryByInstanceId?: ReadonlyMap<string, SidebarProviderEntry>;
  readonly variant: TopTabVariant;
  readonly isActive: boolean;
  readonly isRouteThread?: boolean;
  readonly settlementSupported: boolean;
  readonly onSelect: (threadRef: ScopedThreadRef) => void;
  readonly onSettle: (threadRef: ScopedThreadRef) => void;
  readonly onUnsettle: (threadRef: ScopedThreadRef) => void;
  readonly onUnsnooze: (threadRef: ScopedThreadRef) => void;
}

export const TopTabThreadItem = memo(function TopTabThreadItem({
  thread: quietThread,
  project,
  projectIconFallbacks = EMPTY_PROJECT_ICON_FALLBACKS,
  projectDisplayName,
  environmentLabel = null,
  environmentMachine = "server",
  environmentAvailability,
  providerEntryByInstanceId = EMPTY_PROVIDER_ENTRIES,
  variant,
  isActive,
  isRouteThread = false,
  settlementSupported,
  onSelect,
  onSettle,
  onUnsettle,
  onUnsnooze,
}: TopTabThreadItemProps) {
  const gt = useGT();
  const messages = useMessages();
  const threadRef = scopeThreadRef(quietThread.environmentId, quietThread.id);
  const liveThread = useThreadShell(threadRef);
  const thread =
    liveThread === null
      ? quietThread
      : quietThread.runtime !== null
        ? asLaunchingThread(liveThread)
        : liveThread;

  const canShareWithGuest = useAtomValue(canShareWithGuestAtom(thread.environmentId));
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { openMenu } = useThreadActionMenu({
    threadRef,
    projectCwd: project?.workspaceRoot ?? null,
    canShareWithGuest,
    ...(isRouteThread
      ? { shortcutLabel: (command) => shortcutLabelForCommand(keybindings, command) }
      : {}),
  });

  const itemRef = useRef<HTMLDivElement | null>(null);
  const { leaseLiveStatus, rowRef: leaseRowRef } = useSidebarRowSubscriptionLease(isActive);
  const setItemRef = (node: HTMLDivElement | null) => {
    itemRef.current = node;
    return leaseRowRef(node);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the active tab visible inside the horizontal scroll strip on route changes
  useEffect(() => {
    if (!isActive) return;
    itemRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [isActive]);

  const gitCwd = thread.worktreePath ?? project?.workspaceRoot ?? null;
  const branchTarget =
    leaseLiveStatus && (thread.branch != null || thread.worktreePath !== null) && gitCwd !== null
      ? { environmentId: thread.environmentId, cwd: gitCwd }
      : null;
  const gitStatus = useEnvironmentQuery(
    branchTarget === null
      ? null
      : vcsEnvironment.branch({
          environmentId: branchTarget.environmentId,
          input: { cwd: branchTarget.cwd },
        }),
  );
  useAtomMount(vcsBranchRevalidation(branchTarget));
  const visibleGitStatus = useRetainedValue(
    JSON.stringify([thread.environmentId, gitCwd]),
    gitStatus.data,
  );
  const checkoutThread = withoutRemovedCheckout(thread, visibleGitStatus, project);
  const branchMismatch = resolveLocalCheckoutBranchMismatch({
    effectiveEnvMode: thread.worktreePath === null ? "local" : "worktree",
    activeWorktreePath: thread.worktreePath,
    activeThreadBranch: thread.branch,
    currentGitBranch: visibleGitStatus?.refName ?? null,
  });

  const modelInstanceId =
    thread.runtime?.providerInstanceId ?? thread.modelSelection?.instanceId ?? "";
  const providerEntry = providerEntryByInstanceId.get(modelInstanceId) ?? null;
  const showInstanceBadge =
    providerEntry !== null &&
    shouldShowInstanceBadge(providerEntry, providerEntryByInstanceId.values());
  const selectedModel = providerEntry?.models.find(
    (model) => model.slug === thread.modelSelection?.model,
  );
  const modelLabel = selectedModel
    ? getTriggerDisplayModelName(selectedModel, providerEntry?.driverKind)
    : (thread.modelSelection?.model ?? "");
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const terminalStatus = terminalStatusFromRunningIds(runningTerminalIds, messages);
  const terminalProcessCount = runningTerminalIds.length;
  const runningDevices = useThreadRunningDevices(thread.environmentId, thread.id);

  const connectionStatus = resolveThreadConnectionStatus(thread);
  const normalizedConnectionStatus =
    connectionStatus === null
      ? null
      : normalizeConnectionRowStatus(connectionStatus, environmentAvailability);
  const statusPill = resolveThreadStatusPill({ thread, environmentAvailability });
  const rawAttentionKind = classifyThreadAttention(thread);
  const attentionKind = classifyThreadAttention(thread, environmentAvailability);
  const suppressStaleWorking =
    environmentAvailability !== undefined && rawAttentionKind === "working";
  const hasUrgentAttention = attentionKind === "attention";
  // A row pinned offline by a remote-control-off host keeps that status, but the visible
  // label comes from the availability.
  const normalizedConnectionIssue =
    normalizedConnectionStatus === "offline" && isOfflineLikeAvailability(environmentAvailability)
      ? environmentAvailability
      : normalizedConnectionStatus;
  const hostStatusIndicator = normalizedConnectionIssue ?? environmentAvailability ?? null;
  // A thread whose computer has its remote control off or paused is dimmed and shows no
  // visible status, as in the sidebar; the reason stays in the tooltip and the tab's name.
  const remoteControlRowCarried = isRemoteControlCarriedAvailability(environmentAvailability);
  const statusLabel = remoteControlRowCarried
    ? null
    : hasUrgentAttention
      ? statusPill
        ? messages(statusPill.label)
        : null
      : normalizedConnectionIssue !== null
        ? environmentAvailabilityLabel(normalizedConnectionIssue, gt)
        : suppressStaleWorking
          ? null
          : statusPill
            ? messages(statusPill.label)
            : null;
  const hostStatusAccessibleLabel =
    hostStatusIndicator === null || (!hasUrgentAttention && normalizedConnectionStatus !== null)
      ? null
      : environmentAvailabilityLabel(hostStatusIndicator, gt);
  const isPinned = variant === "pinned";
  const isTransient = variant === "transient-settled" || variant === "transient-snoozed";
  const showProjectIcon = variant === "tab" || variant === "pinned" || isTransient;

  // The off or paused reason is named exactly once: the duplicate-label guard above clears
  // hostStatusAccessibleLabel for the same computer, so the carried reason takes its place.
  const remoteControlAccessibleReason = isRemoteControlCarriedAvailability(environmentAvailability)
    ? environmentAvailabilityLabel(environmentAvailability, gt)
    : null;
  const accessibleLabel = [
    thread.title,
    projectDisplayName,
    statusLabel,
    remoteControlAccessibleReason ?? hostStatusAccessibleLabel,
  ]
    .filter(Boolean)
    .join(", ");

  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    openMenu(contextMenuPositionOf(event), contextMenuSourceOf(event));
  };

  return (
    <div
      ref={setItemRef}
      data-top-tab-item={variant}
      data-top-tab-active={isActive ? "true" : "false"}
      className={cn(
        "group/top-tab relative flex shrink-0 items-center border transition-colors [-webkit-app-region:no-drag]",
        isPinned && "min-w-8 max-w-28",
        (variant === "tab" || variant === "grouped") && "min-w-32 max-w-52",
        isTransient && "min-w-28 max-w-48",
        isActive
          ? "z-10 h-8.5 self-end rounded-t-lg border-border/80 border-b-background bg-background text-foreground"
          : cn(
              "mb-1 h-7 rounded-md",
              isTransient
                ? "border-dashed border-border/80 bg-background/55 text-muted-foreground hover:bg-background/80 hover:text-foreground"
                : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            ),
      )}
      onContextMenu={handleContextMenu}
    >
      {isActive ? (
        <>
          <ActiveTabFillet side="left" />
          <ActiveTabFillet side="right" />
        </>
      ) : null}

      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-current={isActive ? "page" : undefined}
              aria-label={accessibleLabel}
              onClick={() => onSelect(threadRef)}
              className={cn(
                "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2.5 text-left text-xs font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isActive ? "rounded-t-lg pb-0.5" : "rounded-md",
                isPinned && "px-2",
              )}
            />
          }
        >
          {showProjectIcon && project ? (
            <span className="relative flex shrink-0 items-center justify-center">
              <ProjectFavicon
                project={project}
                fallbackProjects={projectIconFallbacks}
                className={cn(
                  "size-3.5 shrink-0",
                  !isActive && "opacity-80",
                  hostStatusIndicator !== null &&
                    isOfflineLikeAvailability(hostStatusIndicator) &&
                    "opacity-60",
                )}
              />
              {attentionKind !== "idle" ? (
                <TopTabAttentionDot
                  kind={attentionKind}
                  className={cn(
                    "absolute -top-0.5 -right-0.5 ring-2",
                    isActive ? "ring-background" : "ring-muted dark:ring-sidebar",
                  )}
                />
              ) : null}
            </span>
          ) : attentionKind !== "idle" ? (
            <TopTabAttentionDot kind={attentionKind} />
          ) : isPinned ? (
            <PinIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
          ) : null}
          {hostStatusIndicator && !remoteControlRowCarried ? (
            <span
              data-top-tab-host-status={hostStatusIndicator}
              className="inline-flex shrink-0 items-center"
            >
              <SidebarEnvironmentStatusDot availability={hostStatusIndicator} />
            </span>
          ) : null}
          <span
            className={cn("min-w-0 flex-1 truncate", remoteControlRowCarried && "opacity-60")}
            dir={textDirection(thread.title)}
          >
            {thread.title}
          </span>
        </TooltipTrigger>
        <SidebarThreadTooltip
          side="bottom"
          sideOffset={6}
          thread={checkoutThread}
          project={project}
          projectIconFallbacks={projectIconFallbacks}
          projectDisplayName={projectDisplayName}
          environmentLabel={environmentLabel}
          environmentMachine={environmentMachine}
          environmentAvailability={environmentAvailability}
          providerEntry={providerEntry}
          providerEntryByInstanceId={providerEntryByInstanceId}
          showInstanceBadge={showInstanceBadge}
          modelInstanceId={modelInstanceId}
          modelLabel={modelLabel}
          branchMismatch={branchMismatch}
          terminalStatus={terminalStatus}
          terminalProcessCount={terminalProcessCount}
          runningDevices={runningDevices}
        />
      </Tooltip>

      {isActive && !isPinned && settlementSupported ? (
        <span className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center bg-gradient-to-l from-background via-background/95 to-transparent pb-0.5 pl-4 opacity-0 transition-opacity group-focus-within/top-tab:pointer-events-auto group-focus-within/top-tab:opacity-100 group-hover/top-tab:pointer-events-auto group-hover/top-tab:opacity-100">
          {variant === "transient-settled" ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Move ${{ title: thread.title }} back to active`}
                  data-top-tab-action="unsettle"
                  onClick={(event) => {
                    event.stopPropagation();
                    onUnsettle(threadRef);
                  }}
                  className="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
                />
              }
              label={gt`Move back to active`}
              side="bottom"
            >
              <Undo2Icon className="size-3" />
            </SharedTooltipTrigger>
          ) : variant === "transient-snoozed" ? (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Wake ${{ title: thread.title }}`}
                  data-top-tab-action="unsnooze"
                  onClick={(event) => {
                    event.stopPropagation();
                    onUnsnooze(threadRef);
                  }}
                  className="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
                />
              }
              label={gt`Wake`}
              side="bottom"
            >
              <WakeIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : (
            <SharedTooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Settle ${{ title: thread.title }}`}
                  data-top-tab-action="settle"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSettle(threadRef);
                  }}
                  className="flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
                />
              }
              label={gt`Settle`}
              side="bottom"
            >
              <CircleCheckIcon className="size-3" />
            </SharedTooltipTrigger>
          )}
        </span>
      ) : null}
    </div>
  );
});
