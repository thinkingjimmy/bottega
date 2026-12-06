/**
 * [INPUT]: Live thread shell, project icon metadata, active state, variant, and settle/unsettle callbacks.
 * [OUTPUT]: TopTabThreadItem and classifyThreadAttention helper for horizontal browser-style thread tabs.
 * [POS]: Renders connected Chrome-style active tabs, hairline-separated inactive tabs, compact pinned tabs, and transient tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, CheckIcon, PinIcon, Undo2Icon } from "lucide-react";
import { memo, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";

import { canShareWithGuestAtom } from "~/components/chat/guestShareAvailability";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { resolveThreadStatusPill } from "~/components/Sidebar.logic";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { contextMenuPositionOf, contextMenuSourceOf } from "~/contextMenuSource";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";
import { textDirection } from "~/textDirection";
import type { TopTabAttentionKind } from "./topTabBar.logic";

export function classifyThreadAttention(thread: EnvironmentThreadShell): TopTabAttentionKind {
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
    thread.remoteWorking ||
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
    thread.runtime?.status === "waiting" ||
    thread.runtime?.status === "preparing" ||
    thread.runtime?.status === "starting" ||
    thread.runtime?.status === "queued"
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
        "pointer-events-none absolute bottom-0 size-2 shrink-0 overflow-visible",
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
  readonly projectDisplayName: string | null;
  readonly variant: TopTabVariant;
  readonly isActive: boolean;
  readonly showLeadingDivider?: boolean;
  readonly settlementSupported: boolean;
  readonly onSelect: (threadRef: ScopedThreadRef) => void;
  readonly onSettle: (threadRef: ScopedThreadRef) => void;
  readonly onUnsettle: (threadRef: ScopedThreadRef) => void;
  readonly onUnsnooze: (threadRef: ScopedThreadRef) => void;
}

export const TopTabThreadItem = memo(function TopTabThreadItem({
  thread: quietThread,
  project,
  projectDisplayName,
  variant,
  isActive,
  showLeadingDivider = false,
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
  const { openMenu } = useThreadActionMenu({
    threadRef,
    projectCwd: project?.workspaceRoot ?? null,
    canShareWithGuest,
  });

  const itemRef = useRef<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the active tab visible inside the horizontal scroll strip on route changes
  useEffect(() => {
    if (!isActive) return;
    itemRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [isActive]);

  const statusPill = resolveThreadStatusPill({ thread });
  const attentionKind = classifyThreadAttention(thread);
  const statusLabel = statusPill ? messages(statusPill.label) : null;
  const isPinned = variant === "pinned";
  const isTransient = variant === "transient-settled" || variant === "transient-snoozed";
  const showProjectIcon = variant === "tab" || variant === "pinned" || isTransient;

  const tooltipLines = [thread.title, projectDisplayName, statusLabel].filter(Boolean);

  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    openMenu(contextMenuPositionOf(event), contextMenuSourceOf(event));
  };

  return (
    <div
      ref={itemRef}
      data-top-tab-item={variant}
      data-top-tab-active={isActive ? "true" : "false"}
      className={cn(
        "group/top-tab relative flex shrink-0 items-center transition-colors [-webkit-app-region:no-drag]",
        isPinned && "min-w-8 max-w-28",
        (variant === "tab" || variant === "grouped") && "min-w-32 max-w-52",
        isTransient && "min-w-28 max-w-48",
        isActive
          ? "z-10 mx-1 h-8.5 self-end rounded-t-lg border border-b-0 border-border/80 bg-background text-foreground"
          : cn(
              "mb-1 h-7 rounded-md",
              isTransient
                ? "border border-dashed border-border/80 bg-background/55 text-muted-foreground hover:bg-background/80 hover:text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            ),
      )}
      onContextMenu={handleContextMenu}
    >
      {!isActive && showLeadingDivider ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -left-1 top-1/2 h-3.5 w-px -translate-y-1/2 bg-foreground/[0.12] transition-opacity group-hover/top-tab:opacity-0"
        />
      ) : null}

      {isActive ? (
        <>
          <ActiveTabFillet side="left" />
          <ActiveTabFillet side="right" />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-background"
          />
        </>
      ) : null}

      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-current={isActive ? "page" : undefined}
            aria-label={tooltipLines.join(", ")}
            onClick={() => onSelect(threadRef)}
            className={cn(
              "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              isActive ? "rounded-t-lg px-3 pb-0.5 font-medium" : "rounded-md px-2.5 font-normal",
              isPinned && "px-2",
            )}
          />
        }
        label={tooltipLines.join(" · ")}
        side="bottom"
      >
        {showProjectIcon && project ? (
          <span className="relative flex shrink-0 items-center justify-center">
            <ProjectFavicon
              project={project}
              className={cn("size-3.5 shrink-0", !isActive && "opacity-80")}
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
        <span className="min-w-0 flex-1 truncate" dir={textDirection(thread.title)}>
          {thread.title}
        </span>
      </SharedTooltipTrigger>

      {!isPinned && settlementSupported ? (
        <span
          className={cn(
            "pointer-events-none absolute inset-y-0 right-1.5 flex items-center opacity-0 transition-opacity group-focus-within/top-tab:pointer-events-auto group-focus-within/top-tab:opacity-100 group-hover/top-tab:pointer-events-auto group-hover/top-tab:opacity-100",
            isActive &&
              "bg-gradient-to-l from-background via-background/95 to-transparent pb-0.5 pl-4",
          )}
        >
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
                  className={cn(
                    "flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
                    isActive
                      ? "hover:bg-foreground/[0.08]"
                      : "bg-background/90 shadow-2xs ring-1 ring-border/70 hover:bg-background",
                  )}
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
                  className={cn(
                    "flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
                    isActive
                      ? "hover:bg-foreground/[0.08]"
                      : "bg-background/90 shadow-2xs ring-1 ring-border/70 hover:bg-background",
                  )}
                />
              }
              label={gt`Wake`}
              side="bottom"
            >
              <AlarmClockOffIcon className="size-3" />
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
                  className={cn(
                    "flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
                    isActive
                      ? "hover:bg-foreground/[0.08]"
                      : "bg-background/90 shadow-2xs ring-1 ring-border/70 hover:bg-background",
                  )}
                />
              }
              label={gt`Settle`}
              side="bottom"
            >
              <CheckIcon className="size-3" />
            </SharedTooltipTrigger>
          )}
        </span>
      ) : null}
    </div>
  );
});
