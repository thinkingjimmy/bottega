/**
 * [INPUT]: Settled and snoozed thread lists, project lookup maps, pagination controls, and thread actions.
 * [OUTPUT]: TopTabSettledMenu fixed right-hand drawer button and single-line popover list.
 * [POS]: Houses settled (and snoozed) threads at the far right end of TopTabBar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { resolveSettledThreadTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, CircleCheckIcon, ClockIcon, Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { snoozeWakeLabel } from "~/components/Sidebar.snooze";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { formatRelativeTime } from "~/timestampFormat";

function compactSettledTimeLabel(
  timestamp: string | null,
  nowMs: number,
  resolve: MessageResolver,
): string | null {
  if (timestamp === null || !Number.isFinite(nowMs)) return null;
  const parts = formatRelativeTime(timestamp, nowMs, resolve);
  if (parts === null) return null;
  return parts.suffix === null ? resolve(msg({ context: "relative time" })`now`) : parts.value;
}

function TopTabSettledRow({
  thread,
  project,
  projectIconFallbacks,
  projectName,
  timeLabel,
  isActive,
  actionLabel,
  actionAriaLabel,
  actionIcon,
  onSelect,
  onAction,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly project: EnvironmentProject | null;
  readonly projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  readonly projectName: string | null;
  readonly timeLabel: string | null;
  readonly isActive: boolean;
  readonly actionLabel: string;
  readonly actionAriaLabel: string;
  readonly actionIcon: ReactNode;
  readonly onSelect: () => void;
  readonly onAction: () => void;
}) {
  const rowAriaLabel = [thread.title, projectName, timeLabel].filter(Boolean).join(", ");
  return (
    <li
      className={cn(
        "group/parked relative flex items-center rounded-md text-xs transition-colors hover:bg-accent/70",
        isActive && "bg-accent text-accent-foreground",
      )}
    >
      <button
        type="button"
        aria-label={rowAriaLabel}
        onClick={onSelect}
        className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-start focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {project ? (
          <span
            data-top-tab-settled-icon=""
            className={cn(
              "flex shrink-0 items-center transition-opacity",
              isActive ? "opacity-100" : "opacity-75 group-hover/parked:opacity-100",
            )}
          >
            <ProjectFavicon
              project={project}
              {...(projectIconFallbacks ? { fallbackProjects: projectIconFallbacks } : {})}
              className="size-3.5 shrink-0"
            />
          </span>
        ) : null}
        <span
          className="min-w-0 flex-1 truncate font-medium text-foreground"
          dir={textDirection(thread.title)}
        >
          {thread.title}
        </span>
        {timeLabel ? (
          <span
            data-top-tab-settled-time=""
            className="min-w-5 shrink-0 whitespace-nowrap text-end text-2xs tabular-nums text-muted-foreground transition-opacity [@media(hover:hover)_and_(pointer:fine)]:group-hover/parked:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-has-[[data-top-tab-settled-action]:focus-visible]/parked:opacity-0"
          >
            {timeLabel}
          </span>
        ) : null}
      </button>
      <span className="pointer-events-none absolute inset-y-0 end-1 flex items-center opacity-0 transition-opacity has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 group-hover/parked:pointer-events-auto group-hover/parked:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:static pointer-coarse:me-1 pointer-coarse:shrink-0 pointer-coarse:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:static [@media(hover:none)]:me-1 [@media(hover:none)]:shrink-0 [@media(hover:none)]:opacity-100">
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              data-top-tab-settled-action=""
              aria-label={actionAriaLabel}
              onClick={onAction}
            />
          }
          label={actionLabel}
          side="left"
        >
          {actionIcon}
        </SharedTooltipTrigger>
      </span>
    </li>
  );
}

export function TopTabSettledMenu({
  open,
  onOpenChange,
  settledThreads,
  settledCount,
  hiddenSettledCount,
  isLoadingMoreSettled,
  snoozedThreads,
  nowIso,
  routeRowThreadKey,
  projectByKey,
  projectIconFallbacksByKey,
  projectDisplayNameByKey,
  onSelectThread,
  onUnsettleThread,
  onUnsnoozeThread,
  onShowMoreSettled,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly settledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly settledCount: number;
  readonly hiddenSettledCount: number;
  readonly isLoadingMoreSettled: boolean;
  readonly snoozedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly nowIso: string;
  readonly routeRowThreadKey: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectIconFallbacksByKey: ReadonlyMap<string, ReadonlyArray<EnvironmentProject>>;
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly onSelectThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsettleThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsnoozeThread: (threadRef: ScopedThreadRef) => void;
  readonly onShowMoreSettled: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const nowMs = Date.parse(nowIso);
  const totalCount = settledCount + snoozedThreads.length;
  const routeIsParked =
    routeRowThreadKey !== null &&
    (settledThreads.some(
      (thread) =>
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) === routeRowThreadKey,
    ) ||
      snoozedThreads.some(
        (thread) =>
          scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)) === routeRowThreadKey,
      ));

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={gt`Settled threads`}
                data-top-tab-settled-trigger=""
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors [-webkit-app-region:no-drag] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  open || routeIsParked
                    ? "border-border/80 bg-background text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                )}
              />
            }
          >
            <CircleCheckIcon className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">
              <T>Settled</T>
            </span>
            {totalCount > 0 ? (
              <span className="rounded-full bg-foreground/[0.08] px-1.5 text-3xs leading-4 font-medium tabular-nums text-muted-foreground">
                {totalCount}
              </span>
            ) : null}
          </PopoverTrigger>
        }
        label={gt`Settled`}
        side="bottom"
      />
      <PopoverPopup
        align="end"
        side="bottom"
        sideOffset={6}
        padding="none"
        className="w-80 overflow-hidden"
      >
        <ScrollArea
          className="max-h-[min(28rem,calc(100dvh-5rem))]"
          observeContent
          scrollFade
          focusRing={false}
        >
          <div className="flex flex-col px-3 py-2.5" data-top-tab-settled-list="">
            {snoozedThreads.length > 0 ? (
              <div className="mb-1.5">
                <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                  <ClockIcon className="size-3" />
                  <span>
                    <T>Snoozed</T>
                  </span>
                  <span className="ms-auto tabular-nums">{snoozedThreads.length}</span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {snoozedThreads.map((thread) => {
                    const ref = scopeThreadRef(thread.environmentId, thread.id);
                    const key = scopedThreadKey(ref);
                    const projectKey = `${thread.environmentId}:${thread.projectId}`;
                    const project = projectByKey.get(projectKey) ?? null;
                    const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                    const projectName = projectDisplayNameByKey.get(projectKey) ?? null;
                    const wakeLabel =
                      thread.snoozedUntil != null
                        ? snoozeWakeLabel(thread.snoozedUntil, { now: nowIso }, messages)
                        : null;
                    return (
                      <TopTabSettledRow
                        key={key}
                        thread={thread}
                        project={project}
                        projectIconFallbacks={projectIconFallbacks}
                        projectName={projectName}
                        timeLabel={wakeLabel}
                        isActive={routeRowThreadKey === key}
                        actionLabel={gt`Wake`}
                        actionAriaLabel={gt`Wake ${{ title: thread.title }}`}
                        actionIcon={<AlarmClockOffIcon className="size-3.5" />}
                        onSelect={() => {
                          onSelectThread(ref);
                          onOpenChange(false);
                        }}
                        onAction={() => onUnsnoozeThread(ref)}
                      />
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <div>
              <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                <CircleCheckIcon className="size-3" />
                <span>
                  <T>Settled</T>
                </span>
                {settledCount > 0 ? (
                  <span className="ms-auto tabular-nums">{settledCount}</span>
                ) : null}
              </div>
              {settledThreads.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  <T>No settled threads</T>
                </p>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {settledThreads.map((thread) => {
                    const ref = scopeThreadRef(thread.environmentId, thread.id);
                    const key = scopedThreadKey(ref);
                    const projectKey = `${thread.environmentId}:${thread.projectId}`;
                    const project = projectByKey.get(projectKey) ?? null;
                    const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                    const projectName = projectDisplayNameByKey.get(projectKey) ?? null;
                    const timeLabel = compactSettledTimeLabel(
                      resolveSettledThreadTimestamp(thread),
                      nowMs,
                      messages,
                    );
                    return (
                      <TopTabSettledRow
                        key={key}
                        thread={thread}
                        project={project}
                        projectIconFallbacks={projectIconFallbacks}
                        projectName={projectName}
                        timeLabel={timeLabel}
                        isActive={routeRowThreadKey === key}
                        actionLabel={gt`Move back to active`}
                        actionAriaLabel={gt`Move ${{ title: thread.title }} back to active`}
                        actionIcon={<Undo2Icon className="size-3.5" />}
                        onSelect={() => {
                          onSelectThread(ref);
                          onOpenChange(false);
                        }}
                        onAction={() => onUnsettleThread(ref)}
                      />
                    );
                  })}
                </ul>
              )}
              {hiddenSettledCount > 0 ? (
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
                  disabled={isLoadingMoreSettled}
                  onClick={onShowMoreSettled}
                  className="mt-1 w-full"
                >
                  {isLoadingMoreSettled ? <T>Loading…</T> : <T>Show more</T>}
                </Button>
              ) : null}
            </div>
          </div>
        </ScrollArea>
      </PopoverPopup>
    </Popover>
  );
}
