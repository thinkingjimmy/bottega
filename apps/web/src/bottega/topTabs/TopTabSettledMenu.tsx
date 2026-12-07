/**
 * [INPUT]: Settled and snoozed thread lists, project lookup maps, pagination controls, and thread actions.
 * [OUTPUT]: TopTabSettledMenu fixed right-hand drawer button and popover list.
 * [POS]: Houses settled (and snoozed) threads at the far right end of TopTabBar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, CircleCheckIcon, ClockIcon, Undo2Icon } from "lucide-react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { snoozeWakeLabel } from "~/components/Sidebar.snooze";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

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
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly onSelectThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsettleThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsnoozeThread: (threadRef: ScopedThreadRef) => void;
  readonly onShowMoreSettled: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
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
                    const project =
                      projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null;
                    const projectName =
                      projectDisplayNameByKey.get(`${thread.environmentId}:${thread.projectId}`) ??
                      null;
                    const wakeLabel =
                      thread.snoozedUntil != null
                        ? snoozeWakeLabel(thread.snoozedUntil, { now: nowIso }, messages)
                        : null;
                    return (
                      <li
                        key={key}
                        className={cn(
                          "group/parked flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent/70",
                          routeRowThreadKey === key && "bg-accent text-accent-foreground",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectThread(ref);
                            onOpenChange(false);
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          {project ? (
                            <ProjectFavicon
                              project={project}
                              className="size-3.5 shrink-0 opacity-75"
                            />
                          ) : null}
                          <span className="min-w-0 flex-1">
                            <span
                              className="block truncate font-medium text-foreground"
                              dir={textDirection(thread.title)}
                            >
                              {thread.title}
                            </span>
                            {projectName || wakeLabel ? (
                              <span className="block truncate text-2xs text-muted-foreground">
                                {[projectName, wakeLabel].filter(Boolean).join(" · ")}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <span className="shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/parked:opacity-100">
                          <SharedTooltipTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={gt`Wake ${{ title: thread.title }}`}
                                onClick={() => onUnsnoozeThread(ref)}
                              />
                            }
                            label={gt`Wake`}
                            side="left"
                          >
                            <AlarmClockOffIcon className="size-3.5" />
                          </SharedTooltipTrigger>
                        </span>
                      </li>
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
                    const project =
                      projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null;
                    const projectName =
                      projectDisplayNameByKey.get(`${thread.environmentId}:${thread.projectId}`) ??
                      null;
                    return (
                      <li
                        key={key}
                        className={cn(
                          "group/parked flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-accent/70",
                          routeRowThreadKey === key && "bg-accent text-accent-foreground",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectThread(ref);
                            onOpenChange(false);
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          {project ? (
                            <ProjectFavicon
                              project={project}
                              className="size-3.5 shrink-0 opacity-75"
                            />
                          ) : null}
                          <span className="min-w-0 flex-1">
                            <span
                              className="block truncate font-medium text-foreground"
                              dir={textDirection(thread.title)}
                            >
                              {thread.title}
                            </span>
                            {projectName ? (
                              <span className="block truncate text-2xs text-muted-foreground">
                                {projectName}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <span className="shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/parked:opacity-100">
                          <SharedTooltipTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={gt`Move ${{ title: thread.title }} back to active`}
                                onClick={() => onUnsettleThread(ref)}
                              />
                            }
                            label={gt`Move back to active`}
                            side="left"
                          >
                            <Undo2Icon className="size-3.5" />
                          </SharedTooltipTrigger>
                        </span>
                      </li>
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
