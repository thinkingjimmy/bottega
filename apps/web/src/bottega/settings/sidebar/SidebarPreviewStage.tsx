/**
 * [INPUT]: createOnboardingSky, ProviderInstanceIcon, sidebar wordmark, FLIP layout measurement, and live sidebar settings.
 * [OUTPUT]: SidebarPreviewStage rendering the drifting dot-matrix sky and bottom-bleed Bottega sidebar with FLIP reorganization.
 * [POS]: Right-hand live preview pane inside apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarProjectSortOrder } from "@t3tools/contracts";
import { createOnboardingSky, type OnboardingSky } from "@t3tools/shared/bottega/onboardingSky";
import { useGT, useMessages } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  ListFilterIcon,
  MessageCircleQuestionMarkIcon,
  SearchIcon,
  SquarePenIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { useTheme } from "~/hooks/useTheme";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import wordmarkUrl from "~/bottega/sidebar/wordmark.png";
import {
  resolvePreviewFolderDot,
  SIDEBAR_PREVIEW_PROJECTS,
  SIDEBAR_PREVIEW_THREADS,
  sortPreviewProjects,
  type PreviewProjectColor,
  type PreviewThreadStatus,
  type SidebarPreviewProject,
  type SidebarPreviewThread,
} from "./sidebarPreviewData";

const TRAFFIC_LIGHTS = ["#ff5f57", "#febc2e", "#28c840"] as const;

const PROJECT_BADGE_CLASS: Record<PreviewProjectColor, string> = {
  green: "bg-success/14 text-success",
  blue: "bg-info/14 text-info",
  amber: "bg-warning/14 text-warning",
};

const FOLDER_DOT_CLASS: Record<PreviewThreadStatus, string> = {
  attention: "bg-warning",
  working: "bg-info",
  done: "bg-success",
};

const STATUS_CLASS: Record<PreviewThreadStatus, string> = {
  attention: "text-warning-foreground",
  working: "text-info-foreground",
  done: "text-success-foreground",
};

const INBOX_STATUS_RANK: Record<PreviewThreadStatus, number> = {
  attention: 0,
  done: 1,
  working: 2,
};

const SKY_VEIL =
  "linear-gradient(to bottom, color-mix(in srgb, var(--muted) 62%, transparent) 0%, color-mix(in srgb, var(--muted) 14%, transparent) 30%, transparent 62%, color-mix(in srgb, var(--muted) 46%, transparent) 100%)";

export interface SidebarPreviewStageProps {
  readonly boringSidebarEnabled: boolean;
  readonly boringSidebarMultilineRows: boolean;
  readonly workingShelfEnabled: boolean;
  readonly projectGroupingEnabled: boolean;
  readonly projectSortOrder: SidebarProjectSortOrder;
}

export function SidebarPreviewStage({
  boringSidebarEnabled,
  boringSidebarMultilineRows,
  workingShelfEnabled,
  projectGroupingEnabled,
  projectSortOrder,
}: SidebarPreviewStageProps) {
  const gt = useGT();
  const m = useMessages();
  const { resolvedTheme } = useTheme();

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<OnboardingSky | null>(null);
  const [skyPainted, setSkyPainted] = useState(false);

  const flipHostRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef(new Map<string, { left: number; top: number }>());
  const prevFlipKeyRef = useRef<string | null>(null);

  const [selectedId, setSelectedId] = useState("preview-pairing");
  const [workingCollapsed, setWorkingCollapsed] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Readonly<Record<string, boolean>>>({
    "bottega-mobile": true,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the WebGL dot-matrix sky canvas and visibility observers outside React
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    if (stage === null || canvas === null || grid === null) return;
    const sky = createOnboardingSky(canvas, grid, setSkyPainted);
    skyRef.current = sky;
    const stopResize = observeResize(stage, sky.resize);
    const intersection =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(([entry]) => sky.setAnimating(entry?.isIntersecting ?? false))
        : null;
    intersection?.observe(stage);
    return () => {
      stopResize();
      intersection?.disconnect();
      sky.dispose();
      skyRef.current = null;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the WebGL sky palette with resolved light/dark theme
  useEffect(() => {
    skyRef.current?.setAppearance(resolvedTheme);
  }, [resolvedTheme]);

  const flipKey = [
    boringSidebarEnabled,
    boringSidebarMultilineRows,
    workingShelfEnabled,
    projectGroupingEnabled,
    projectSortOrder,
    workingCollapsed,
    JSON.stringify(collapsedFolders),
  ].join("|");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs FLIP Web Animations API transitions on DOM rects after layout switches
  useLayoutEffect(() => {
    const host = flipHostRef.current;
    if (host === null || prevFlipKeyRef.current === flipKey) return;
    const hadPrevious = prevFlipKeyRef.current !== null;
    prevFlipKeyRef.current = flipKey;
    const nodes = Array.from(host.querySelectorAll<HTMLElement>("[data-flip-id]"));
    const hostRect = host.getBoundingClientRect();
    const nextRects = new Map<string, { left: number; top: number }>();

    for (const node of nodes) {
      const id = node.dataset.flipId;
      if (!id) continue;
      const rect = node.getBoundingClientRect();
      nextRects.set(id, {
        left: rect.left - hostRect.left,
        top: rect.top - hostRect.top,
      });
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (hadPrevious && !reducedMotion && typeof Element.prototype.animate === "function") {
      const prevRects = prevRectsRef.current;
      let enteringIndex = 0;
      for (const node of nodes) {
        const id = node.dataset.flipId;
        if (!id) continue;
        const next = nextRects.get(id);
        if (!next) continue;
        const prev = prevRects.get(id);
        if (prev) {
          const dx = prev.left - next.left;
          const dy = prev.top - next.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            node.animate(
              [
                { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                { transform: "translate3d(0, 0, 0)" },
              ],
              { duration: 380, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
            );
          }
        } else {
          const delay = Math.min(enteringIndex * 28, 120);
          enteringIndex += 1;
          node.animate(
            [
              { opacity: 0, transform: "translate3d(0, -6px, 0)" },
              { opacity: 1, transform: "translate3d(0, 0, 0)" },
            ],
            {
              duration: 260,
              delay,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "backwards",
            },
          );
        }
      }
    }

    prevRectsRef.current = nextRects;
  }, [flipKey]);

  const projectById = new Map<string, SidebarPreviewProject>(
    SIDEBAR_PREVIEW_PROJECTS.map((project) => [project.id, project]),
  );

  const inboxMainThreads = [...SIDEBAR_PREVIEW_THREADS]
    .filter((thread) => (workingShelfEnabled ? thread.status !== "working" : true))
    .sort((a, b) => INBOX_STATUS_RANK[a.status] - INBOX_STATUS_RANK[b.status]);

  const workingThreads = workingShelfEnabled
    ? SIDEBAR_PREVIEW_THREADS.filter((thread) => thread.status === "working")
    : [];

  const orderedProjects = sortPreviewProjects(SIDEBAR_PREVIEW_PROJECTS, projectSortOrder);
  const folderGroups = orderedProjects.flatMap((project) => {
    const projectThreads = SIDEBAR_PREVIEW_THREADS.filter(
      (thread) => thread.projectId === project.id,
    );
    if (projectGroupingEnabled || project.machines === 1) {
      return [
        {
          key: project.id,
          project,
          label: project.name,
          machineHint: projectGroupingEnabled && project.machines > 1 ? gt("2 machines") : null,
          threads: projectThreads,
        },
      ];
    }
    return project.machineNames.map((machineName) => ({
      key: `${project.id}::${machineName}`,
      project,
      label: `${project.name} · ${machineName}`,
      machineHint: null,
      threads: projectThreads.filter((thread) => thread.machine === machineName),
    }));
  });

  const toggleFolder = (key: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderStatusBadge = (status: PreviewThreadStatus) => {
    if (status === "attention") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 text-2xs font-medium",
            STATUS_CLASS[status],
          )}
        >
          <MessageCircleQuestionMarkIcon className="size-3" />
          <span>{gt("Needs you")}</span>
        </span>
      );
    }
    if (status === "working") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 text-2xs font-medium",
            STATUS_CLASS[status],
          )}
        >
          <CircleDashedIcon className="size-3" />
          <span>{gt("Working")}</span>
        </span>
      );
    }
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 text-2xs font-medium",
          STATUS_CLASS[status],
        )}
      >
        <CircleCheckIcon className="size-3" />
        <span>{gt("Done")}</span>
      </span>
    );
  };

  const renderInboxCard = (thread: SidebarPreviewThread) => {
    const project = projectById.get(thread.projectId);
    if (!project) return null;
    const selected = selectedId === thread.id;
    return (
      <button
        key={thread.id}
        type="button"
        data-flip-id={`thread:${thread.id}`}
        onClick={() => setSelectedId(thread.id)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-1.5 text-left transition-colors",
          selected
            ? "bg-sidebar-row-selected ring-1 ring-inset ring-border dark:ring-0"
            : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="flex min-h-4.5 items-center justify-between gap-1.5 text-2xs text-sidebar-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "grid size-3.5 shrink-0 place-items-center rounded-sm text-5xs font-bold tracking-tight",
                PROJECT_BADGE_CLASS[project.color],
              )}
            >
              {project.initials}
            </span>
            <span className="truncate">{project.name}</span>
            {projectGroupingEnabled && project.machines > 1 ? (
              <span className="shrink-0 rounded bg-muted px-1 text-3xs text-sidebar-muted-foreground">
                {gt("2 machines")}
              </span>
            ) : !projectGroupingEnabled && project.machines > 1 ? (
              <span className="shrink-0 rounded bg-muted px-1 text-3xs text-sidebar-muted-foreground">
                {thread.machine}
              </span>
            ) : null}
          </span>
          {renderStatusBadge(thread.status)}
        </span>
        <span className="flex min-h-5 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs font-medium text-sidebar-foreground">
            {m(thread.title)}
          </span>
          <span className="inline-flex shrink-0 items-center">
            <ProviderInstanceIcon
              driverKind={thread.driverKind}
              displayName={thread.agentLabel}
              size="compact"
            />
          </span>
        </span>
      </button>
    );
  };

  const renderFolderRow = (thread: SidebarPreviewThread) => {
    const selected = selectedId === thread.id;
    return (
      <button
        key={thread.id}
        type="button"
        data-flip-id={`thread:${thread.id}`}
        onClick={() => setSelectedId(thread.id)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-1 text-left transition-colors",
          selected ? "bg-sidebar-row-selected" : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="flex min-h-5 items-center gap-2">
          <span className="inline-flex size-4 shrink-0 items-center justify-center">
            <ProviderInstanceIcon
              driverKind={thread.driverKind}
              displayName={thread.agentLabel}
              size="compact"
              iconClassName="opacity-70"
            />
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-sidebar-foreground">
            {m(thread.title)}
          </span>
          {thread.status === "attention" ? (
            <MessageCircleQuestionMarkIcon className="size-3 shrink-0 text-warning-foreground" />
          ) : thread.status === "working" ? (
            <CircleDashedIcon className="size-3 shrink-0 text-info-foreground" />
          ) : (
            <span className="shrink-0 text-2xs tabular-nums text-sidebar-muted-foreground">
              {thread.age}
            </span>
          )}
        </span>
        {boringSidebarMultilineRows ? (
          <span className="flex items-center gap-1.5 pl-6 text-2xs text-sidebar-muted-foreground">
            <span className="min-w-0 flex-1 truncate font-mono text-3xs">{thread.branch}</span>
            {thread.pr ? (
              <span className="shrink-0 rounded bg-muted px-1 font-mono text-3xs text-sidebar-foreground">
                {thread.pr}
              </span>
            ) : null}
            <span className="shrink-0">{thread.agentLabel}</span>
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div
      ref={stageRef}
      data-testid="sidebar-appearance-preview"
      className="relative isolate flex min-h-[456px] items-start justify-center overflow-hidden border-t border-border/60 bg-muted/40 px-4 pt-4.5 @min-[44rem]/sidebar-card:border-t-0 @min-[44rem]/sidebar-card:border-l"
    >
      {/* Shared Website Hero / Onboarding WebGL dot-matrix drifting sky */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <canvas
          ref={canvasRef}
          data-painted={skyPainted || undefined}
          className="absolute top-0 left-0 bg-muted [image-rendering:pixelated] opacity-0 data-painted:opacity-100 motion-safe:transition-opacity motion-safe:duration-500"
        />
        <div ref={gridRef} className="absolute inset-0" />
        <div className="absolute inset-0" style={{ backgroundImage: SKY_VEIL }} />
      </div>

      {/* Bottom-bleed real Bottega Sidebar window (no inner scroll) */}
      <div className="absolute top-4.5 bottom-0 left-1/2 flex w-[min(268px,calc(100%-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-t-xl bg-sidebar text-sidebar-foreground shadow-2xl ring-1 ring-foreground/10">
        {/* macOS window traffic lights */}
        <div aria-hidden className="flex h-7 shrink-0 items-center gap-1.75 px-3">
          {TRAFFIC_LIGHTS.map((color) => (
            <span key={color} className="size-2.5 rounded-full" style={{ background: color }} />
          ))}
        </div>

        {/* Authentic Bottega script wordmark + 3 header action icons */}
        <div className="mb-0.5 flex h-8 shrink-0 items-center px-3.5 pr-2">
          <span
            aria-hidden
            className="mr-auto block h-[24px] w-[66px] translate-y-0.5 bg-current forced-color-adjust-none"
            style={{ mask: `url("${wordmarkUrl}") left center / contain no-repeat` }}
          />
          <span aria-hidden className="flex items-center text-sidebar-muted-foreground">
            <span className="flex size-7 items-center justify-center">
              <ListFilterIcon className="size-3.5" />
            </span>
            <span className="flex size-7 items-center justify-center">
              <FolderPlusIcon className="size-3.5" />
            </span>
            <span className="flex size-7 items-center justify-center">
              <SearchIcon className="size-3.5" />
            </span>
          </span>
        </div>

        {/* Authentic vertical navigation rows */}
        <div className="flex shrink-0 flex-col gap-0.5 px-2 pb-1.5 text-xs text-sidebar-muted-foreground">
          <div className="flex h-6.5 items-center gap-2 rounded-md px-2.5">
            <SquarePenIcon className="size-3.5 shrink-0" />
            <span className="truncate">{gt("New thread")}</span>
          </div>
          <div className="flex h-6.5 items-center gap-2 rounded-md px-2.5">
            <LayoutGridIcon className="size-3.5 shrink-0" />
            <span className="truncate">{gt("Apps")}</span>
          </div>
        </div>

        {/* Live FLIP-animated thread list */}
        <div ref={flipHostRef} className="flex flex-col gap-0.5 px-2 pb-9">
          {boringSidebarEnabled ? (
            <div className="flex flex-col gap-1">
              {folderGroups.map((group) => {
                const isCollapsed = Boolean(collapsedFolders[group.key]);
                const dot = resolvePreviewFolderDot(group.threads);
                return (
                  <div key={group.key} className="flex flex-col">
                    <button
                      type="button"
                      data-flip-id={`folder:${group.key}`}
                      aria-expanded={!isCollapsed}
                      onClick={() => toggleFolder(group.key)}
                      className="flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left transition-colors hover:bg-sidebar-row-hover"
                    >
                      <span
                        className={cn(
                          "grid size-4 shrink-0 place-items-center rounded-sm text-4xs font-bold tracking-tight",
                          PROJECT_BADGE_CLASS[group.project.color],
                        )}
                      >
                        {group.project.initials}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-sidebar-foreground">
                        {group.label}
                      </span>
                      {group.machineHint ? (
                        <span className="shrink-0 rounded bg-muted px-1 text-3xs text-sidebar-muted-foreground">
                          {group.machineHint}
                        </span>
                      ) : null}
                      {isCollapsed && group.threads.length > 0 ? (
                        <span className="flex shrink-0 items-center gap-1.5">
                          {dot ? (
                            <span className={cn("size-1.5 rounded-full", FOLDER_DOT_CLASS[dot])} />
                          ) : null}
                          <span className="text-2xs tabular-nums text-sidebar-muted-foreground">
                            {group.threads.length}
                          </span>
                        </span>
                      ) : null}
                    </button>
                    {!isCollapsed ? (
                      <div className="flex flex-col gap-0.5 pl-2">
                        {group.threads.map((thread) => renderFolderRow(thread))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {inboxMainThreads.map((thread) => renderInboxCard(thread))}
              {workingShelfEnabled && workingThreads.length > 0 ? (
                <div data-flip-id="working-shelf" className="mt-1 flex flex-col">
                  <button
                    type="button"
                    aria-expanded={!workingCollapsed}
                    onClick={() => setWorkingCollapsed((value) => !value)}
                    className="flex h-6.5 w-full cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <span className="mr-auto">{gt("Working")}</span>
                    <span className="font-mono text-2xs tabular-nums">{workingThreads.length}</span>
                    {workingCollapsed ? (
                      <ChevronRightIcon className="size-3" />
                    ) : (
                      <ChevronDownIcon className="size-3" />
                    )}
                  </button>
                  {!workingCollapsed ? (
                    <div className="flex flex-col gap-0.5 pt-0.5">
                      {workingThreads.map((thread) => (
                        <button
                          key={thread.id}
                          type="button"
                          data-flip-id={`thread:${thread.id}`}
                          onClick={() => setSelectedId(thread.id)}
                          className={cn(
                            "flex h-6.5 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-xs transition-colors",
                            selectedId === thread.id
                              ? "bg-sidebar-row-selected"
                              : "hover:bg-sidebar-row-hover",
                          )}
                        >
                          <ProviderInstanceIcon
                            driverKind={thread.driverKind}
                            displayName={thread.agentLabel}
                            size="compact"
                            iconClassName="opacity-70"
                          />
                          <span className="min-w-0 flex-1 truncate text-sidebar-foreground">
                            {m(thread.title)}
                          </span>
                          <span className="shrink-0 text-2xs tabular-nums text-sidebar-muted-foreground">
                            {thread.age}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
