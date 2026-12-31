/**
 * [INPUT]: Active threadRef, optional groupContext, closed view & terminal stores, right-panel state, preview snapshots and artifact metadata from the source thread.
 * [OUTPUT]: MultiColumnClosedMenu rendering the top-right `[Closed N]` trigger beside `+ Add` with separate Threads (closed active + settled) and Non-threads (tools & outputs) reopen sections.
 * [POS]: Placed via MultiColumnHeaderLeadingControls before Thread details (when shown in idle single-column mode) and MultiColumnAddMenu for both single-thread and grouped multi-column workspaces.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  scopeProjectRef,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { resolveSettledThreadTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { T, useGT, useMessages } from "gt-react";
import {
  AppWindow,
  ArchiveIcon,
  Bot,
  BoxesIcon,
  CircleCheckIcon,
  CircleDotIcon,
  FileDiff,
  Files,
  Globe2,
  MessageCircle,
  MessageSquareIcon,
  Smartphone,
  TerminalSquare,
  Undo2Icon,
} from "lucide-react";
import { useState } from "react";

import { artifactTypeIcons } from "~/bottega/artifacts/artifactTypeIcons";
import { openArtifactPreview } from "~/bottega/artifacts/openArtifactPreview";
import { useClosedViewStore } from "~/closedViewStore";
import { useComposerDraftStore } from "~/composerDraftStore";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { linkedThreadTitle } from "~/linkedThreadSurface";
import { useActivePreviewSessions } from "~/previewStateStore";
import { reopenClosedView } from "~/reopenClosedView";
import { useRightPanelStore } from "~/rightPanelStore";
import { readProject, readThreadShell, useQuietThreadShell } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "~/uiStateStore";

import {
  closedArtifactEntryIdsInScope,
  closedArtifactIdentityKey,
  deriveMultiColumnClosedNonThreadItems,
  useMultiColumnClosedTerminalStore,
  type MultiColumnClosedNonThreadCategory,
  type MultiColumnClosedNonThreadItem,
  type MultiColumnClosedStatusKind,
} from "./multiColumnClosed.logic";
import { deriveMultiColumnClosedGroupThreads } from "./multiColumnGroupChips.logic";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import { useSnapshotArtifactInfo, type MultiColumnArtifactInfo } from "./multiColumnSurfaceMeta";

function fileBasename(relativePath: string): string {
  const slashIndex = Math.max(relativePath.lastIndexOf("/"), relativePath.lastIndexOf("\\"));
  return slashIndex >= 0 ? relativePath.slice(slashIndex + 1) : relativePath;
}

function ClosedCategoryIcon({
  category,
  artifact,
}: {
  readonly category: MultiColumnClosedNonThreadCategory;
  readonly artifact: MultiColumnArtifactInfo | null;
}) {
  const className = "size-3.5 shrink-0 text-muted-foreground";
  switch (category) {
    case "artifact": {
      const Icon = artifact?.openArtifactType
        ? artifactTypeIcons[artifact.openArtifactType]
        : BoxesIcon;
      return <Icon aria-hidden className={className} />;
    }
    case "browser":
      return <Globe2 aria-hidden className={className} />;
    case "terminal":
      return <TerminalSquare aria-hidden className={className} />;
    case "device":
      return <Smartphone aria-hidden className={className} />;
    case "app":
      return <AppWindow aria-hidden className={className} />;
    case "files":
      return <Files aria-hidden className={className} />;
    case "diff":
      return <FileDiff aria-hidden className={className} />;
    case "pull-requests":
      return <PullRequestGlyph.pullRequest aria-hidden className={className} />;
    case "issues":
      return <CircleDotIcon aria-hidden className={className} />;
    case "subagents":
      return <Bot aria-hidden className={className} />;
    case "chat":
      return <MessageCircle aria-hidden className={className} />;
  }
}

function closedItemTitle(
  item: MultiColumnClosedNonThreadItem,
  gt: ReturnType<typeof useGT>,
): string {
  if (item.source === "closed-terminal") {
    return item.entry.label || gt`Terminal`;
  }
  const { entry } = item;
  if (entry.kind === "browser") {
    const nav = entry.snapshot.navStatus;
    if ("title" in nav && nav.title.trim()) return nav.title.trim();
    if (entry.snapshot.artifactItemId !== undefined) return gt`Artifact`;
    return item.hostLabel ?? gt`Browser`;
  }

  const { surface } = entry;
  switch (surface.kind) {
    case "files":
      return gt`Files`;
    case "file":
      return fileBasename(surface.relativePath);
    case "diff":
      return gt`Diff`;
    case "app":
      return surface.name;
    case "device":
      return surface.title?.trim() || surface.target?.name || gt`Device`;
    case "pull-requests":
      return gt`Linked items`;
    case "pull-request":
      return `#${surface.number}`;
    case "issue":
      return surface.key;
    case "subagents":
      return gt`Subagents`;
    case "thread": {
      const ref = scopeThreadRef(
        surface.environmentId ?? entry.threadRef.environmentId,
        surface.threadId,
      );
      return readThreadShell(ref)?.title.trim() || gt`Side chat`;
    }
    case "linked-thread":
      return linkedThreadTitle(surface, gt`Chat`);
    case "preview":
      return gt`Browser`;
    case "workflow-run":
      return surface.title;
  }
}

function closedStatusLabel(
  statusKind: MultiColumnClosedStatusKind,
  hostLabel: string | null,
  gt: ReturnType<typeof useGT>,
): string | null {
  switch (statusKind) {
    case "artifact-closed":
      return gt`Preview closed`;
    case "browser-closed":
      return hostLabel ? hostLabel : gt`Browser closed`;
    case "terminal-closed":
      return gt`Terminal closed`;
    case "device-stopped":
      return gt`Device closed`;
    case "closed":
      return null;
  }
}

function ClosedToolLabel({ item }: { readonly item: MultiColumnClosedNonThreadItem }) {
  const gt = useGT();
  const messages = useMessages();
  const { entry } = item;
  const artifact = useSnapshotArtifactInfo(
    entry.threadRef.environmentId,
    entry.kind === "browser" ? entry.snapshot : undefined,
    messages,
  );
  const title = artifact?.title ?? closedItemTitle(item, gt);
  const subtitle = closedStatusLabel(item.statusKind, item.hostLabel, gt);
  return (
    <>
      <ClosedCategoryIcon category={item.category} artifact={artifact} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="min-w-0 truncate font-medium text-foreground" dir={textDirection(title)}>
          {title}
        </span>
        {subtitle ? (
          <span className="min-w-0 truncate text-2xs text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
    </>
  );
}

export function MultiColumnClosedMenu({
  threadRef,
  groupContext,
  closedMainThread,
  previewSessions,
  onBeforeReopen,
  onReopenTerminal,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly groupContext?: MultiColumnGroupContext | undefined;
  readonly closedMainThread?:
    | {
        readonly threadRef: ScopedThreadRef;
        readonly onReopen: () => void;
      }
    | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly onBeforeReopen?: (() => void) | undefined;
  readonly onReopenTerminal?: ((targetThreadRef: ScopedThreadRef) => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [open, setOpen] = useState(false);
  const [openedAtMs, setOpenedAtMs] = useState(0);
  const closedViews = useClosedViewStore((state) => state.entries);
  const closedTerminals = useMultiColumnClosedTerminalStore((state) => state.terminals);
  const panelsByThreadKey = useRightPanelStore((state) => state.byThreadKey);
  const activePreviewSessionsByThreadKey = useActivePreviewSessions();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const closedMainThreadShell = useQuietThreadShell(
    closedMainThread && !groupContext ? closedMainThread.threadRef : null,
  );
  const openPreview = useAtomCommand(previewEnvironment.open);

  const scopeThreadKeys = new Set<string>();
  const groupMemberThreadKeys = groupContext ? new Set<string>() : undefined;
  if (groupContext) {
    for (const member of groupContext.members) {
      const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
      scopeThreadKeys.add(key);
      groupMemberThreadKeys?.add(key);
    }
  }
  scopeThreadKeys.add(scopedThreadKey(threadRef));

  const openArtifactKeys = new Set<string>();
  for (const snapshot of Object.values(previewSessions ?? {})) {
    if (snapshot.artifactItemId !== undefined && "url" in snapshot.navStatus) {
      openArtifactKeys.add(
        closedArtifactIdentityKey(threadRef.environmentId, snapshot.navStatus.url),
      );
    }
  }
  for (const scopeKey of scopeThreadKeys) {
    const panel = panelsByThreadKey[scopeKey];
    if (!panel) continue;
    const ownerEnvId =
      groupContext?.members.find(
        (member) => scopedThreadKey(scopeThreadRef(member.environmentId, member.id)) === scopeKey,
      )?.environmentId ?? threadRef.environmentId;
    for (const surface of panel.surfaces) {
      if (surface.kind !== "preview" || !surface.resourceId) continue;
      const previewOwnerRef = surface.targetThreadRef;
      const previewOwnerKey = previewOwnerRef ? scopedThreadKey(previewOwnerRef) : scopeKey;
      const previewEnvId = previewOwnerRef?.environmentId ?? ownerEnvId;
      const snapshot =
        activePreviewSessionsByThreadKey[previewOwnerKey]?.sessions[surface.resourceId] ??
        previewSessions?.[surface.resourceId];
      if (snapshot?.artifactItemId !== undefined && "url" in snapshot.navStatus) {
        openArtifactKeys.add(closedArtifactIdentityKey(previewEnvId, snapshot.navStatus.url));
      }
    }
  }

  const groupThreads = groupContext
    ? deriveMultiColumnClosedGroupThreads({
        members: groupContext.members,
        visibleThreadKeys: groupContext.visibleThreadKeys,
        closedMemberKeys: groupContext.closedMemberKeys ?? [],
        localLastVisitedAtById,
      })
    : { closedActiveThreads: [], settledThreads: [] };

  const closedNonThreads = deriveMultiColumnClosedNonThreadItems({
    closedViews,
    closedTerminals,
    scopeThreadKeys,
    groupMemberThreadKeys,
    panelsByThreadKey,
    openArtifactKeys,
  });

  const closedMainThreadCount = closedMainThread && !groupContext ? 1 : 0;
  const threadCount =
    closedMainThreadCount +
    groupThreads.closedActiveThreads.length +
    groupThreads.settledThreads.length;
  const totalCount = threadCount + closedNonThreads.length;

  if (totalCount === 0 && !open) return null;

  const reopenNonThread = async (item: MultiColumnClosedNonThreadItem) => {
    onBeforeReopen?.();
    setOpen(false);
    if (item.source === "closed-terminal") {
      if (!onReopenTerminal) {
        toastManager.add({
          type: "error",
          title: gt`Could not reopen card`,
        });
        return;
      }
      const targetKey = scopedThreadKey(item.threadRef);
      const beforeRevision =
        useRightPanelStore.getState().userActionRevisionByThreadKey[targetKey] ?? 0;
      onReopenTerminal(item.threadRef);
      const afterState = useRightPanelStore.getState();
      const afterRevision = afterState.userActionRevisionByThreadKey[targetKey] ?? 0;
      const hasOpenTerminal =
        afterState.byThreadKey[targetKey]?.surfaces.some(
          (surface) => surface.kind === "terminal",
        ) ?? false;
      if (afterRevision > beforeRevision && hasOpenTerminal) {
        useMultiColumnClosedTerminalStore.getState().removeTerminal(item.entry.id);
      } else {
        toastManager.add({
          type: "error",
          title: gt`Could not reopen card`,
        });
      }
      return;
    }

    const { entry } = item;
    if (entry.kind === "browser" && entry.snapshot.artifactItemId !== undefined) {
      const sourceRef = entry.snapshot.artifactThreadId
        ? scopeThreadRef(entry.threadRef.environmentId, entry.snapshot.artifactThreadId)
        : entry.threadRef;
      const hostRef = entry.panelHostThreadRef ?? entry.threadRef;
      const result = await openArtifactPreview(
        sourceRef,
        entry.snapshot.artifactItemId,
        hostRef,
        entry.threadRef,
      );
      if (result._tag === "Success") {
        const closedStore = useClosedViewStore.getState();
        for (const id of closedArtifactEntryIdsInScope({
          closedViews: closedStore.entries,
          scopeThreadKeys,
          entry,
        })) {
          closedStore.remove(id);
        }
      } else {
        toastManager.add({
          type: "error",
          title: gt`Could not reopen card`,
        });
      }
      return;
    }

    const owner =
      readThreadShell(entry.threadRef) ??
      useComposerDraftStore.getState().getDraftThreadByRef(entry.threadRef);
    const project = owner
      ? readProject(scopeProjectRef(entry.threadRef.environmentId, owner.projectId))
      : null;
    const reopened = await reopenClosedView(entry, {
      openPreview,
      workspaceAvailable: project !== null,
    });
    if (reopened) {
      useClosedViewStore.getState().remove(entry.id);
    } else {
      toastManager.add({
        type: "error",
        title: gt`Could not reopen card`,
      });
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOpenedAtMs(Date.now());
    }
    setOpen(nextOpen);
  };

  const hasThreadsSection =
    closedMainThreadCount > 0 ||
    groupThreads.closedActiveThreads.length > 0 ||
    groupThreads.settledThreads.length > 0;
  const hasToolsSection = closedNonThreads.length > 0;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={gt`Closed cards (${{ count: totalCount }})`}
                data-multi-column-closed-trigger=""
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden",
                  open
                    ? "border-border/80 bg-background text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                )}
              />
            }
          >
            <ArchiveIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">
              <T>Closed</T>
            </span>
            {totalCount > 0 ? (
              <span
                data-multi-column-closed-count=""
                className="rounded-full bg-foreground/[0.08] px-1.5 text-3xs leading-4 font-medium tabular-nums text-muted-foreground"
              >
                {totalCount}
              </span>
            ) : null}
          </PopoverTrigger>
        }
        label={gt`Closed`}
        side="bottom"
      />
      <PopoverPopup
        align="end"
        side="bottom"
        sideOffset={6}
        padding="none"
        className="w-80 overflow-hidden"
        data-multi-column-closed-popover=""
      >
        <ScrollArea
          className="max-h-[min(28rem,calc(100dvh-5rem))]"
          observeContent
          scrollFade
          focusRing={false}
        >
          <div className="flex flex-col gap-1.5 px-2.5 py-2.5">
            {totalCount === 0 ? (
              <p className="px-2 py-5 text-center text-xs text-muted-foreground">
                <T>No closed cards</T>
              </p>
            ) : null}

            {closedMainThread && !groupContext ? (
              <div data-multi-column-closed-section="threads">
                <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                  <MessageSquareIcon aria-hidden className="size-3" />
                  <span>
                    <T>Threads</T>
                  </span>
                  <span className="ms-auto tabular-nums">1</span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  <li
                    data-multi-column-closed-thread={closedMainThread.threadRef.threadId}
                    className="group/closed-row relative flex items-center rounded-md text-xs transition-colors hover:bg-accent/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onBeforeReopen?.();
                        closedMainThread.onReopen();
                        setOpen(false);
                      }}
                      className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-start focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden"
                    >
                      <MessageSquareIcon
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span
                        className="min-w-0 flex-1 truncate font-medium text-foreground"
                        dir={textDirection(closedMainThreadShell?.title.trim() || gt`New thread`)}
                      >
                        {closedMainThreadShell?.title.trim() || gt`New thread`}
                      </span>
                      <Undo2Icon
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/closed-row:opacity-100"
                      />
                    </button>
                  </li>
                </ul>
              </div>
            ) : null}

            {groupThreads.closedActiveThreads.length > 0 && groupContext ? (
              <div data-multi-column-closed-section="threads">
                <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                  <MessageSquareIcon aria-hidden className="size-3" />
                  <span>
                    <T>Threads</T>
                  </span>
                  <span className="ms-auto tabular-nums">
                    {groupThreads.closedActiveThreads.length}
                  </span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {groupThreads.closedActiveThreads.map((thread) => {
                    const displayTitle = thread.title.trim() || gt`New thread`;
                    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
                    return (
                      <li
                        key={key}
                        data-multi-column-closed-thread={thread.id}
                        className="group/closed-row relative flex items-center rounded-md text-xs transition-colors hover:bg-accent/70"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onBeforeReopen?.();
                            groupContext.onOpenGroupThread(thread);
                            setOpen(false);
                          }}
                          className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-start focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden"
                        >
                          <MessageSquareIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span
                            className="min-w-0 flex-1 truncate font-medium text-foreground"
                            dir={textDirection(displayTitle)}
                          >
                            {displayTitle}
                          </span>
                          <Undo2Icon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/closed-row:opacity-100"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {groupThreads.settledThreads.length > 0 && groupContext ? (
              <div data-multi-column-closed-section="settled">
                <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                  <CircleCheckIcon aria-hidden className="size-3" />
                  <span>
                    <T>Settled threads</T>
                  </span>
                  <span className="ms-auto tabular-nums">{groupThreads.settledThreads.length}</span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {groupThreads.settledThreads.map(({ thread, threadKey, isVisible }) => {
                    const displayTitle = thread.title.trim() || gt`New thread`;
                    const timestamp = resolveSettledThreadTimestamp(thread);
                    const timeLabel =
                      timestamp !== null && openedAtMs > 0
                        ? formatCompactRelativeTime(timestamp, messages, openedAtMs) || null
                        : null;
                    return (
                      <li
                        key={threadKey}
                        data-multi-column-closed-settled-thread={thread.id}
                        className={cn(
                          "group/settled-row flex items-center gap-1 rounded-md pr-1 text-xs transition-colors hover:bg-accent/70",
                          isVisible && "bg-accent/60",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onBeforeReopen?.();
                            groupContext.onOpenGroupThread(thread);
                            setOpen(false);
                          }}
                          className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-start focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden"
                        >
                          <CircleCheckIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span
                            className="min-w-0 flex-1 truncate font-medium text-muted-foreground group-hover/settled-row:text-foreground"
                            dir={textDirection(displayTitle)}
                          >
                            {displayTitle}
                          </span>
                          {timeLabel ? (
                            <span className="min-w-5 shrink-0 whitespace-nowrap text-end text-2xs tabular-nums text-muted-foreground">
                              {timeLabel}
                            </span>
                          ) : null}
                        </button>
                        {groupContext.canSettle ? (
                          <span className="shrink-0 opacity-65 transition-opacity hover:opacity-100 group-hover/settled-row:opacity-100 focus-within:opacity-100">
                            <SharedTooltipTrigger
                              render={
                                <Button
                                  type="button"
                                  variant="ghost-muted"
                                  size="icon-xs"
                                  aria-label={gt`Reopen ${{ title: displayTitle }}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    groupContext.onReopenGroupThread(thread);
                                  }}
                                />
                              }
                              label={gt`Move back to active`}
                              side="left"
                            >
                              <Undo2Icon className="size-3.5" />
                            </SharedTooltipTrigger>
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {hasThreadsSection && hasToolsSection ? (
              <div role="separator" className="mx-1 my-0.5 h-px bg-border/75" />
            ) : null}

            {hasToolsSection ? (
              <div data-multi-column-closed-section="tools">
                <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-medium text-muted-foreground">
                  <BoxesIcon aria-hidden className="size-3" />
                  <span>
                    <T>Tools &amp; outputs</T>
                  </span>
                  <span className="ms-auto tabular-nums">{closedNonThreads.length}</span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {closedNonThreads.map((item) => (
                    <li
                      key={item.id}
                      data-multi-column-closed-tool={item.id}
                      data-multi-column-closed-category={item.category}
                      className="group/closed-tool flex items-center rounded-md text-xs transition-colors hover:bg-accent/70"
                    >
                      <button
                        type="button"
                        onClick={() => void reopenNonThread(item)}
                        className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-hidden"
                      >
                        <ClosedToolLabel item={item} />
                        <Undo2Icon
                          aria-hidden
                          className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/closed-tool:opacity-100"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </ScrollArea>
      </PopoverPopup>
    </Popover>
  );
}
