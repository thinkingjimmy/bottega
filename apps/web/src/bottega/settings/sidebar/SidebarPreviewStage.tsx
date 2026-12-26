/**
 * [INPUT]: laneRowTitleFlexClassName, renderLaneRowLines, SidebarPinnedProjectIcon, SidebarStatusText, TopStatusIcon, ProviderInstanceIcon, SidebarAgentRingGlyph, PullRequest/Issue glyphs, visible preview rows, and live sidebar settings.
 * [OUTPUT]: SidebarPreviewStage — lane-faithful Bottega sidebar preview with live footer usage display, FLIP reorganization.
 * [POS]: Right-hand live preview pane inside apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { SidebarProjectSortOrder, SidebarUsageStyle } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import {
  BotIcon,
  GaugeIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderPlusIcon,
  GitBranchIcon,
  LaptopIcon,
  ProjectFilterIcon,
  SearchIcon,
  SettingsIcon,
  SmartphoneIcon,
  TerminalIcon,
} from "~/bottega/icons";
import { useLayoutEffect, useRef, useState } from "react";

import {
  laneRowTitleFlexClassName,
  renderLaneRowLines,
} from "~/bottega/sidebar/rows/LaneRowContent";
import { SidebarPinnedProjectIcon } from "~/bottega/sidebar/rows/SidebarPinnedProjectIcon";
import { SidebarStatusText } from "~/bottega/sidebar/rows/SidebarStatusText";
import type { LaneRowItemNodes } from "~/bottega/sidebar/rows/laneRowModel";
import wordmarkUrl from "~/bottega/sidebar/wordmark.png";
import { SidebarAgentRingGlyph } from "~/bottega/usage/SidebarUsageEntry";
import { TopStatusIcon } from "~/components/sidebar/SidebarThreadRow";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { IssueGlyph } from "~/components/issue/issuePresentation";
import { PULL_REQUEST_STATE_PRESENTATION } from "~/components/pullRequest/pullRequestIcons";
import type { SidebarRowLayout } from "~/components/sidebar/sidebarRowLayout";
import { cn } from "~/lib/utils";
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

const PREVIEW_FOOTER_RINGS = [
  {
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    remainingPercent: 66,
    tone: null,
  },
  {
    driver: ProviderDriverKind.make("antigravity"),
    displayName: "Antigravity",
    remainingPercent: 23,
    tone: null,
  },
  {
    driver: ProviderDriverKind.make("codex"),
    displayName: "Codex",
    remainingPercent: 13,
    tone: "warning" as const,
  },
] as const;

const PROJECT_BADGE_CLASS: Record<PreviewProjectColor, string> = {
  green: "bg-success/14 text-success",
  blue: "bg-info/14 text-info",
  amber: "bg-warning/14 text-warning",
};

const FOLDER_DOT_CLASS: Record<Exclude<PreviewThreadStatus, "idle">, string> = {
  attention: "bg-warning",
  working: "bg-info",
  done: "bg-success",
};

const STATUS_CLASS: Record<Exclude<PreviewThreadStatus, "idle">, string> = {
  attention: "text-warning-foreground",
  working: "text-info-foreground",
  done: "text-success-foreground",
};

const INBOX_STATUS_RANK: Record<PreviewThreadStatus, number> = {
  attention: 0,
  done: 1,
  working: 2,
  idle: 3,
};

export interface SidebarPreviewStageProps {
  readonly boringSidebarEnabled: boolean;
  readonly workingShelfEnabled: boolean;
  readonly projectGroupingEnabled: boolean;
  readonly projectSortOrder: SidebarProjectSortOrder;
  readonly sidebarUsageStyle: SidebarUsageStyle;
  readonly rowLayout: SidebarRowLayout;
}

export function SidebarPreviewStage({
  boringSidebarEnabled,
  workingShelfEnabled,
  projectGroupingEnabled,
  projectSortOrder,
  sidebarUsageStyle,
  rowLayout,
}: SidebarPreviewStageProps) {
  const gt = useGT();
  const m = useMessages();

  const flipHostRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef(new Map<string, { left: number; top: number }>());
  const prevFlipKeyRef = useRef<string | null>(null);

  const [selectedId, setSelectedId] = useState("preview-pairing");
  const [workingCollapsed, setWorkingCollapsed] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Readonly<Record<string, boolean>>>({});

  const flipKey = [
    boringSidebarEnabled,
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

  const pinnedThreads = SIDEBAR_PREVIEW_THREADS.filter((thread) => thread.pinned);
  const unpinnedThreads = SIDEBAR_PREVIEW_THREADS.filter((thread) => !thread.pinned);

  const inboxMainThreads = [...unpinnedThreads]
    .filter((thread) => (workingShelfEnabled ? thread.status !== "working" : true))
    .toSorted((a, b) => INBOX_STATUS_RANK[a.status] - INBOX_STATUS_RANK[b.status]);

  const workingThreads = workingShelfEnabled
    ? unpinnedThreads.filter((thread) => thread.status === "working")
    : [];

  const orderedProjects = sortPreviewProjects(SIDEBAR_PREVIEW_PROJECTS, projectSortOrder);
  const folderGroups = orderedProjects.flatMap((project) => {
    const projectThreads = unpinnedThreads.filter((thread) => thread.projectId === project.id);
    if (projectGroupingEnabled || project.machines === 1) {
      return [
        {
          key: project.id,
          project,
          label: project.name,
          machineHint: projectGroupingEnabled && project.machines > 1 ? gt`2 machines` : null,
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

  const visibleThreads = boringSidebarEnabled
    ? folderGroups.flatMap((group) => (collapsedFolders[group.key] ? [] : group.threads))
    : [...inboxMainThreads, ...(workingCollapsed ? [] : workingThreads)];
  const rows = [...pinnedThreads, ...visibleThreads];
  const activeThreadId = rows.some((row) => row.id === selectedId) ? selectedId : rows[0]?.id;

  const toggleFolder = (key: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderStatusTime = (thread: SidebarPreviewThread) => {
    if (thread.status === "attention") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-(--sidebar-control-gap) text-2xs font-medium",
            STATUS_CLASS.attention,
          )}
        >
          <TopStatusIcon icon="action" className="size-3" />
          <SidebarStatusText>{gt`Needs you`}</SidebarStatusText>
        </span>
      );
    }
    if (thread.status === "working") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-(--sidebar-control-gap) text-2xs font-medium",
            STATUS_CLASS.working,
          )}
        >
          <TopStatusIcon icon="working" className="size-3" />
          <SidebarStatusText>{gt`Working`}</SidebarStatusText>
        </span>
      );
    }
    if (thread.status === "done") {
      return (
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-(--sidebar-control-gap) text-2xs font-medium",
            STATUS_CLASS.done,
          )}
        >
          <TopStatusIcon icon="done" className="size-3" />
          <SidebarStatusText>{gt`Done`}</SidebarStatusText>
        </span>
      );
    }
    return (
      <span className="shrink-0 text-2xs tabular-nums text-sidebar-muted-foreground">
        {thread.age}
      </span>
    );
  };

  const titleToken = rowLayout.middle
    .concat(rowLayout.top, rowLayout.bottom)
    .find((token) => token.id === "title");
  const titleWraps = titleToken?.form === "wrap";

  const buildLaneItems = (
    thread: SidebarPreviewThread,
    project: SidebarPreviewProject,
  ): LaneRowItemNodes => {
    const prPresentation = thread.pr
      ? PULL_REQUEST_STATE_PRESENTATION[thread.prState ?? "open"]
      : null;
    const PrIcon = prPresentation?.Icon;
    const IssueIcon = IssueGlyph.issue;

    return {
      projectIcon: (
        <SidebarPinnedProjectIcon pinned={Boolean(thread.pinned)} size="sm">
          <span
            className={cn(
              "grid size-3.5 shrink-0 place-items-center rounded-sm text-5xs font-bold tracking-tight",
              PROJECT_BADGE_CLASS[project.color],
            )}
          >
            {project.initials}
          </span>
        </SidebarPinnedProjectIcon>
      ),
      projectName: (
        <span className="min-w-0 truncate text-2xs text-sidebar-muted-foreground">
          {project.name}
        </span>
      ),
      environmentWide: (
        <span className="inline-flex min-w-0 items-center gap-(--sidebar-control-gap) text-2xs text-sidebar-muted-foreground">
          <LaptopIcon aria-hidden className="size-3 shrink-0" />
          <span className="min-w-0 truncate">{thread.machine}</span>
        </span>
      ),
      environmentCompact: (
        <span
          role="img"
          aria-label={thread.machine}
          className="inline-flex shrink-0 items-center text-sidebar-muted-foreground"
        >
          <LaptopIcon aria-hidden className="size-3" />
        </span>
      ),
      branchWide: thread.branch ? (
        <span className="inline-flex min-w-0 items-center gap-(--sidebar-control-gap) font-mono text-3xs text-sidebar-muted-foreground">
          <GitBranchIcon aria-hidden className="size-2.5 shrink-0" />
          <span className="min-w-0 truncate">{thread.branch}</span>
        </span>
      ) : null,
      branchCompact: thread.branch ? (
        <span
          role="img"
          aria-label={thread.branch}
          className="inline-flex shrink-0 items-center text-sidebar-muted-foreground"
        >
          <GitBranchIcon aria-hidden className="size-3" />
        </span>
      ) : null,
      terminals:
        thread.terminals > 0 ? (
          <span className="inline-flex shrink-0 items-center text-sidebar-muted-foreground">
            <TerminalIcon aria-hidden className="size-3" />
          </span>
        ) : null,
      devices:
        thread.terminals > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-success-foreground">
            <SmartphoneIcon aria-hidden className="size-3" />
          </span>
        ) : null,
      subagents:
        thread.subagents > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-2xs tabular-nums text-sidebar-muted-foreground">
            <BotIcon aria-hidden className="size-3" />
            <span>{thread.subagents}</span>
          </span>
        ) : null,
      pullRequest:
        thread.pr && prPresentation && PrIcon ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 font-mono text-3xs font-medium",
              prPresentation.toneClassName,
            )}
          >
            <PrIcon aria-hidden className="size-3 shrink-0" />
            <span>{thread.pr}</span>
          </span>
        ) : null,
      issues:
        thread.issues > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-2xs tabular-nums text-sidebar-muted-foreground">
            <IssueIcon aria-hidden className="size-3 shrink-0" />
            <span>{thread.issues === 1 ? "41" : `+${thread.issues}`}</span>
          </span>
        ) : null,
      agents: (
        <span className="inline-flex shrink-0 items-center">
          <ProviderInstanceIcon
            driverKind={thread.driverKind}
            displayName={thread.agentLabel}
            size="compact"
          />
        </span>
      ),
      time: renderStatusTime(thread),
      title: (
        <span
          className={cn(
            "min-w-0 flex-1 text-xs font-medium leading-snug text-sidebar-foreground",
            titleWraps ? "line-clamp-2" : "truncate",
          )}
        >
          {m(thread.title)}
        </span>
      ),
    };
  };

  const renderInboxCard = (thread: SidebarPreviewThread) => {
    const project = projectById.get(thread.projectId);
    if (!project) return null;
    const selected = activeThreadId === thread.id;
    const lane = renderLaneRowLines({
      layout: rowLayout,
      variant: "card",
      items: buildLaneItems(thread, project),
      hasStatus: thread.status !== "idle",
    });

    return (
      <button
        key={thread.id}
        type="button"
        data-flip-id={`thread:${thread.id}`}
        data-preview-thread={thread.id}
        aria-pressed={selected}
        onClick={() => setSelectedId(thread.id)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors",
          selected
            ? "bg-sidebar-row-selected ring-1 ring-inset ring-border dark:ring-border/60"
            : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="flex min-h-4 min-w-0 items-center gap-(--sidebar-control-gap)">
          {boringSidebarEnabled && thread.pinned
            ? buildLaneItems(thread, project).projectIcon
            : null}
          {lane.topItems}
          {lane.slotContent !== null ? (
            <span className="ms-auto inline-flex shrink-0 items-center">{lane.slotContent}</span>
          ) : null}
        </span>

        {!lane.middleFolds ? (
          <span className="flex min-h-4.5 min-w-0 items-center gap-(--sidebar-control-gap)">
            {lane.middleItems}
          </span>
        ) : null}

        {!lane.bottomFolds ? (
          <span className="flex min-h-4 min-w-0 items-center gap-(--sidebar-control-gap)">
            {lane.bottomItems}
          </span>
        ) : null}
      </button>
    );
  };

  const renderFolderRow = (thread: SidebarPreviewThread) => {
    const project = projectById.get(thread.projectId);
    if (!project) return null;
    const selected = activeThreadId === thread.id;

    const lane = renderLaneRowLines({
      layout: rowLayout,
      variant: "folder-multiline",
      items: buildLaneItems(thread, project),
      hasStatus: thread.status !== "idle",
    });

    return (
      <button
        key={thread.id}
        type="button"
        data-flip-id={`thread:${thread.id}`}
        data-preview-thread={thread.id}
        aria-pressed={selected}
        onClick={() => setSelectedId(thread.id)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1 text-left transition-colors",
          selected
            ? "bg-sidebar-row-selected ring-1 ring-inset ring-border dark:ring-border/60"
            : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="flex min-h-5 min-w-0 items-center gap-(--sidebar-control-gap)">
          <span
            className={cn(
              "min-w-0 text-xs font-medium leading-snug text-sidebar-foreground",
              laneRowTitleFlexClassName({
                variant: "folder-multiline",
                hasLaneLayout: true,
                titleWraps,
              }),
              titleWraps ? "line-clamp-2" : "truncate",
            )}
          >
            {m(thread.title)}
          </span>
          {lane.middleItems}
          <span className="ms-auto inline-flex shrink-0 items-center">
            {renderStatusTime(thread)}
          </span>
        </span>
        {!lane.bottomFolds ? (
          <span className="flex min-h-4 min-w-0 items-center gap-(--sidebar-control-gap)">
            {lane.bottomItems}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div
      data-testid="sidebar-appearance-preview"
      className="relative hidden overflow-hidden bg-muted @min-[48rem]/sidebar-card:block"
    >
      <div className="absolute inset-x-4 inset-y-3 flex justify-center">
        <div
          data-testid="sidebar-preview-window"
          className="relative flex w-full max-w-[344px] flex-col overflow-hidden rounded-xl bg-sidebar text-sidebar-foreground shadow-sm ring-1 ring-foreground/10"
        >
          {/* macOS window traffic lights */}
          <div aria-hidden className="flex h-6.5 shrink-0 items-center gap-1.75 px-3">
            {TRAFFIC_LIGHTS.map((color) => (
              <span key={color} className="size-2.5 rounded-full" style={{ background: color }} />
            ))}
          </div>

          {/* Match the horizontal wordmark in the sidebar. */}
          <div className="mb-0.5 flex h-7.5 shrink-0 items-center px-3.5 pr-2">
            <span
              aria-hidden
              className="mr-auto block h-[22px] w-[64px] -translate-y-[1.5px] bg-current forced-color-adjust-none"
              style={{ mask: `url("${wordmarkUrl}") left center / contain no-repeat` }}
            />
            <span aria-hidden className="flex items-center text-sidebar-muted-foreground">
              <span className="flex size-6.5 items-center justify-center">
                <ProjectFilterIcon className="size-3.5" />
              </span>
              <span className="flex size-6.5 items-center justify-center">
                <FolderPlusIcon className="size-3.5" />
              </span>
              <span className="flex size-6.5 items-center justify-center">
                <SearchIcon className="size-3.5" />
              </span>
            </span>
          </div>

          <div className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-2 [scrollbar-width:none]">
            <div ref={flipHostRef} className="flex flex-col gap-0.5">
              {pinnedThreads.length > 0 ? (
                <div className="flex flex-col gap-0.5">
                  {pinnedThreads.map((thread) => renderInboxCard(thread))}
                </div>
              ) : null}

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
                          className="flex h-7 w-full cursor-pointer items-center gap-(--sidebar-control-gap) rounded-md px-2 text-left transition-colors hover:bg-sidebar-row-hover"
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
                                <span
                                  className={cn("size-1.5 rounded-full", FOLDER_DOT_CLASS[dot])}
                                />
                              ) : null}
                              <span className="text-2xs tabular-nums text-sidebar-muted-foreground">
                                {group.threads.length}
                              </span>
                            </span>
                          ) : null}
                        </button>
                        {!isCollapsed ? (
                          <div className="flex flex-col gap-0.5 ps-(--sidebar-row-indent)">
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
                        className="flex h-6.5 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                      >
                        <span className="mr-auto">{gt`Working`}</span>
                        <span className="font-mono text-2xs tabular-nums">
                          {workingThreads.length}
                        </span>
                        {workingCollapsed ? (
                          <ChevronRightIcon className="size-3" />
                        ) : (
                          <ChevronDownIcon className="size-3" />
                        )}
                      </button>
                      {!workingCollapsed ? (
                        <div className="flex flex-col gap-0.5 pt-0.5">
                          {workingThreads.map(renderInboxCard)}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {/* Authentic live sidebar footer switching between icon button and agent logo rings */}
          <div
            aria-hidden
            data-testid="sidebar-preview-footer"
            className="flex h-9 shrink-0 items-center gap-1 bg-sidebar px-2.5 text-sidebar-muted-foreground"
          >
            <span className="flex size-6.5 shrink-0 items-center justify-center rounded-md">
              <SettingsIcon className="size-3.5" />
            </span>
            {sidebarUsageStyle === "rings" ? (
              <span className="flex items-center gap-0.75">
                {PREVIEW_FOOTER_RINGS.map((ring) => (
                  <span
                    key={ring.driver}
                    className="flex size-6 items-center justify-center rounded-full"
                  >
                    <SidebarAgentRingGlyph
                      driver={ring.driver}
                      displayName={ring.displayName}
                      remainingPercent={ring.remainingPercent}
                      tone={ring.tone}
                      size="preview"
                    />
                  </span>
                ))}
              </span>
            ) : (
              <span
                data-preview-usage-button="true"
                className="flex size-6.5 shrink-0 items-center justify-center rounded-md"
              >
                <GaugeIcon className="size-3.5" />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
