/**
 * [INPUT]: Thread and provider summaries, Git state, the grouped sidebar preference, and interaction handlers.
 * [OUTPUT]: SortableThreadRow, SidebarSearchResultRow, row types, and shared status and timestamp presentation.
 * [POS]: Owns the sidebar's thread rows, agent icons, status indicators, and actions.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Gate inline host pressure warning icon via BOTTEGA_HIDDEN_FEATURES.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useSharedThreadPullRequestBadge } from "~/state/pullRequests";
import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { ThreadHoverCard, ThreadHoverCardPopup } from "../ThreadHoverCard";
import { ThreadTerminalStatusButton } from "../ThreadStatusIndicators";
// bottega: Show running simulators on the sidebar row metadata lane and native hover card.
import {
  SidebarThreadDeviceStatusButton,
  SidebarThreadHoverDevicesSection,
  useThreadRunningDevices,
  type SidebarRunningDevice,
} from "~/bottega/device/BottegaSidebarDevices";
import { formatWorktreePathForDisplay } from "../../worktreeCleanup";
import { projectIconTintClassName } from "../../projectIconColors";
import { contextMenuPositionOf, contextMenuSourceOf } from "../../contextMenuSource";
// bottega: One picker for notes and plain snoozes.
import { SnoozeMenuItems } from "~/bottega/snooze/SnoozeMenuItems";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import { useSupportsMultiplePullRequests } from "~/hooks/useSupportsMultiplePullRequests";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useClientSettings } from "../../hooks/useSettings";
// bottega: Project folders and inbox cards keep their own templates.
import { readSidebarRows } from "@t3tools/client-runtime/bottega/sidebar-templates";
import { sidebarRowItemFlexClassName, type SidebarRowLayout } from "./sidebarRowLayout";
import { SnoozeStatusIcon } from "~/bottega/notices/SnoozeStatusIcon";
import {
  laneRowTitleFlexClassName,
  renderLaneRowLines,
  LANE_LINE_CLASS_NAME,
} from "~/bottega/sidebar/rows/LaneRowContent";
// bottega: Center the status text and elapsed time together beside the icon.
import { SidebarStatusText } from "~/bottega/sidebar/rows/SidebarStatusText";
// bottega: Hover-revealed unpin icon button placed left of Snooze.
import { SidebarThreadUnpinButton } from "~/bottega/sidebar/rows/SidebarThreadUnpinButton";
// bottega: Dismiss Woke in one click with a neutral outline icon so hovering does not jump the blue alarm.
import {
  canOpenSidebarSnoozeMenu,
  SidebarThreadSnoozeActionSlot,
} from "~/bottega/sidebar/rows/SidebarThreadDismissWokeButton";
// bottega: Project icon wrapper that overlays a bare corner pin badge on pinned card rows.
import { SidebarThreadProjectIcon } from "~/bottega/sidebar/rows/SidebarPinnedProjectIcon";
// bottega: Warm remote origins and prefetch cached HTML renders when hovering sidebar threads.
import { useSidebarThreadHtmlRenderPrefetch } from "~/bottega/htmlRender/htmlRenderPrefetch";
import type { LaneRowItemNodes } from "~/bottega/sidebar/rows/laneRowModel";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import { useDraggable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  canSnooze,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
} from "@t3tools/client-runtime/state/thread-settled";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import {
  resolveSettledThreadTimestamp,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { type EnvironmentThreadSearchMatch } from "@t3tools/client-runtime/state/thread-search";
import {
  formatWorkingDurationLabel,
  resolveThreadProviderStack,
  resolveThreadWorkingStartedAt,
  workingDurationShownMs,
} from "@t3tools/client-runtime/state/models";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import type { ProjectIconColor } from "@t3tools/contracts/project";

import type { TimestampFormat } from "@t3tools/contracts/settings";
import { CircleAlertIcon, CircleDashedIcon, CircleDotDashedIcon } from "lucide-react";
// bottega: Use the sidebar icon set.
import {
  WakeIcon as AlarmClockOffIcon,
  ArrowRightLeftIcon,
  CircleCheckIcon,
  ClockIcon,
  EllipsisIcon,
  BotIcon,
  FolderGitIcon as FolderGit2Icon,
  GitBranchIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  TerminalIcon,
  Undo2Icon,
  UnplugIcon,
} from "~/bottega/icons";
import {
  memo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { msg, T, useGT, useMessages, Var, plural, part } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

import { useRightPanelStore } from "../../rightPanelStore";
import { useOpenPrLink } from "../../lib/openPullRequestLink";
import { useUiStateStore } from "../../uiStateStore";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { useNowMinute } from "../../hooks/useNowMinute";
import { vcsEnvironment, vcsBranchRevalidation } from "../../state/vcs";
import { useEnvironmentQuery } from "../../state/query";
import { threadEnvironment } from "../../state/threads";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentScopeDenied,
} from "../../state/session";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { parseTimestampDate } from "../../timestampFormat";
import type { SidebarThreadSummary } from "../../types";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import {
  AlarmClockFilledIcon,
  CircleAlertFilledIcon,
  CircleCheckFilledIcon,
  CircleHelpFilledIcon,
  ShieldAlertFilledIcon,
  UserAlertFilledIcon,
  UserFilledIcon,
} from "../Icons";
// bottega: Surface connecting, reconnecting, and offline computer badges in sidebar rows and hover cards.
import {
  isRemoteControlCarriedAvailability,
  normalizeConnectionRowStatus,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";
import {
  environmentAvailabilityLabel,
  resolveSidebarConnectionTopStatus,
  suppressRemoteControlRowLiveStatus,
  SidebarEnvironmentCompactLane,
  SidebarEnvironmentMetaSlot,
  SidebarEnvironmentSingleLineIndicator,
  SidebarEnvironmentStatusBadge,
  SidebarEnvironmentStatusDot,
  SidebarEnvironmentWideLane,
  useSidebarRowEnvironmentAvailability,
} from "~/bottega/sidebar/SidebarEnvironmentStatusBadge";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  shouldRecedeThreadListRow,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  animateSidebarLayoutChanges,
  resolveSidebarRowAccessibility,
  type SidebarDropVerb,
  type SidebarSection,
  resolveThreadLastVisitedAt,
  useRetainedValue,
  withoutRemovedCheckout,
  useSidebarRowSubscriptionLease,
  setFileDragActive,
} from "../Sidebar.logic";
import { resolveLocalCheckoutBranchMismatch } from "../BranchToolbar.logic";
import {
  ThreadLinkedIssueBadgeControl,
  ThreadPullRequestBadgeControl,
  ThreadWorktreeIndicator,
  ThreadPullRequestsMiniList,
  prStatusIndicator,
  terminalStatusFromRunningIds,
  type TerminalStatusIndicator,
  useLinkedThreadPullRequestWithSupport,
  ThreadSearchPullRequestNumber,
} from "../ThreadStatusIndicators";
// bottega: The shared rows resolve selections from these displayed times.
import { resolveSnoozePresets, snoozeWakeLabel } from "../Sidebar.snooze";
import { useQuietThreadShell } from "../../state/entities";
import { ProjectFavicon, type ProjectFaviconProject } from "../ProjectFavicon";
import { ThreadSearchMatchExcerpt } from "../ThreadSearchMatch";
import { makeWorkspaceFileDropHandlers } from "../chat/workspaceFileDrop";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { shouldShowInstanceBadge, type ProviderInstanceEntry } from "../../providerInstances";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import { Button, InlineButton } from "../ui/button";
import { Kbd } from "../ui/kbd";
// bottega: The row component owns time details and letter buttons.
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  SidebarThreadHostPressureIcon,
  SidebarThreadHostPressureLine,
} from "./SidebarThreadHostPressure";
import { MiddleTruncate } from "../ui/middle-truncate";
import { ActivityShimmerOverlay } from "../chat/TimelineRowParts";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { visibleClock } from "~/lib/visibleClock";
import { useThreadHasUnsentDraft } from "../../composerDraftStore";

// The fields thread rows show. Provider status pushes refresh `checkedAt`,
// status and auth on every provider; leaving those out keeps each
// environment's map, and every memoized row, stable across them.
export type SidebarProviderEntry = Pick<
  ProviderInstanceEntry,
  | "instanceId"
  | "driverKind"
  | "enabled"
  | "displayName"
  | "accentColor"
  | "acpRegistryAgentId"
  | "acpRegistryIconUrl"
  | "models"
>;
function PendingSyncLabel() {
  return (
    <Tooltip>
      <TooltipTrigger render={<span />}>
        <T>Pending</T>
      </TooltipTrigger>
      <TooltipPopup side="top">
        <T>Waiting to sync with its environment</T>
      </TooltipPopup>
    </Tooltip>
  );
}

// Subscribes to the minute tick itself, so only the label re-renders each
// minute. The minute is passed as the clock so it is the formatter's input.
export function RelativeTimeLabel(props: { timestamp: string | null }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  return props.timestamp === null
    ? null
    : formatCompactRelativeTime(props.timestamp, m, Date.parse(`${nowMinute}:00.000Z`));
}

export function SnoozeWakeLabel(props: { snoozedUntil: string }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  return snoozeWakeLabel(props.snoozedUntil, { now: `${nowMinute}:00.000Z` }, m);
}

function JumpHintBadge(props: { label: string }) {
  return (
    <Kbd aria-hidden data-jump-hint>
      {props.label}
    </Kbd>
  );
}

// The hint stacks over the slot's hidden contents, so the slot keeps their width and the row
// does not shift under the pointer when the hint is narrower (⌘N on macOS).
const JUMP_HINT_SLOT_CLASS_NAME =
  "grid justify-items-end [&>*]:col-start-1 [&>*]:row-start-1 [&>:not([data-jump-hint])]:invisible";

function ElapsedDuration(props: { environmentId: EnvironmentId; startedAt: string | null }) {
  const startedMs = props.startedAt !== null ? Date.parse(props.startedAt) : Number.NaN;
  if (Number.isNaN(startedMs)) return null;
  return <ElapsedDurationLabel environmentId={props.environmentId} startedMs={startedMs} />;
}

// Self-ticking on the shared clock, keeping the snapshot stable until the displayed duration changes.
function ElapsedDurationLabel(props: { environmentId: EnvironmentId; startedMs: number }) {
  const readShownMs = () =>
    workingDurationShownMs(
      toServerClock(props.environmentId, secondTick.getSnapshot()) - props.startedMs,
    );
  const clock = visibleClock(secondTick, useOwnerWindow());
  const shownMs = useSyncExternalStore(clock.subscribe, readShownMs, readShownMs);
  const messages = useMessages();
  return <span className="tabular-nums">{formatWorkingDurationLabel(shownMs, messages)}</span>;
}

function terminalProcessLabel(count: number, resolve: MessageResolver): string {
  return resolve(
    msg`${plural({ count }, { one: part`${{ count }} terminal process running`, other: part`${{ count }} terminal processes running` })}`,
  );
}

const DIMMED_PROJECT_ICON_CLASS_NAME =
  "opacity-40 grayscale group-focus-within/sidebar-row:opacity-100 group-focus-within/sidebar-row:grayscale-0 group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0";

export function SidebarProviderStack(props: {
  thread: SidebarThreadSummary;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
}) {
  const stack = resolveThreadProviderStack(props.thread);
  const currentInstanceId = stack[stack.length - 1]!;
  const currentEntry = props.providerEntryByInstanceId.get(currentInstanceId) ?? null;
  if (currentEntry === null) return null;
  const showInstanceBadge = shouldShowInstanceBadge(
    currentEntry,
    props.providerEntryByInstanceId.values(),
  );
  const current = (
    <ProviderInstanceIcon
      driverKind={currentEntry.driverKind}
      displayName={currentEntry.displayName}
      accentColor={currentEntry.accentColor}
      acpRegistryAgentId={currentEntry.acpRegistryAgentId}
      acpRegistryIconUrl={currentEntry.acpRegistryIconUrl}
      showBadge={showInstanceBadge}
      size="compact"
      // bottega: Count the compact badge's overhang in the visible width of the icon stack.
      className="has-data-instance-badge:mr-0.75"
      iconClassName="opacity-60"
    />
  );
  if (stack.length === 1) {
    return <span className="inline-flex shrink-0 items-center">{current}</span>;
  }
  return (
    <span className="inline-flex shrink-0 items-center">
      {stack.slice(0, -1).map((instanceId) => {
        const entry = props.providerEntryByInstanceId.get(instanceId);
        if (entry === undefined) return null;
        return (
          <ProviderInstanceIcon
            key={instanceId}
            // The next icon overlaps this one. The mask cuts a circle around that icon's whole box
            // out of it, in rem so the cut follows the interface font size.
            className="-mr-1.5 [mask-image:radial-gradient(circle_at_0.78125rem_50%,transparent_0.5625rem,black_0.59375rem)]"
            driverKind={entry.driverKind}
            displayName={entry.displayName}
            acpRegistryAgentId={entry.acpRegistryAgentId}
            acpRegistryIconUrl={entry.acpRegistryIconUrl}
            iconClassName="size-3 opacity-35 grayscale"
          />
        );
      })}
      {current}
    </span>
  );
}

// bottega: Export the sidebar hover card with configurable placement so TopTabBar shares the exact same preview.
export function SidebarThreadTooltip({
  thread,
  project,
  projectIconFallbacks,
  projectDisplayName,
  environmentLabel,
  environmentMachine,
  // bottega: Show connecting/reconnecting/offline computer status inside the thread hover card.
  environmentAvailability,
  providerEntry,
  providerEntryByInstanceId,
  showInstanceBadge,
  modelInstanceId,
  modelLabel,
  branchMismatch,
  terminalStatus,
  terminalProcessCount,
  // bottega: Running simulators attached to this thread for quick-stop inside the hover card.
  runningDevices = [],
  side = "right",
  sideOffset = 4,
}: {
  thread: SidebarThreadSummary;
  project: ProjectFaviconProject | null;
  projectIconFallbacks: ReadonlyArray<ProjectFaviconProject>;
  projectDisplayName: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  // bottega: Pass host availability to render status badges inside the hover card.
  environmentAvailability?: EnvironmentListIssue | undefined;
  providerEntry: SidebarProviderEntry | null;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  showInstanceBadge: boolean;
  modelInstanceId: string;
  modelLabel: string;
  branchMismatch: {
    threadBranch: string;
    currentBranch: string;
  } | null;
  terminalStatus: TerminalStatusIndicator | null;
  terminalProcessCount: number;
  runningDevices?: ReadonlyArray<SidebarRunningDevice>;
  side?: "right" | "bottom";
  sideOffset?: number;
}) {
  const driverKind = providerEntry?.driverKind ?? null;
  const worktreePath = thread.worktreePath?.trim();
  const previousProviderNames = thread.providerInstanceHistory
    .filter((instanceId) => instanceId !== modelInstanceId)
    .map((instanceId) => providerEntryByInstanceId.get(instanceId)?.displayName ?? instanceId);
  const supportsMultiplePullRequests = useSupportsMultiplePullRequests(thread.environmentId);
  const gt = useGT();
  const m = useMessages();
  return (
    // bottega: Sidebar thread previews use a flat surface and accept pointer clicks when simulator stop controls are shown.
    <ThreadHoverCardPopup
      side={side}
      align="start"
      sideOffset={sideOffset}
      variant="glass-flat"
      className={runningDevices.length > 0 ? "pointer-events-auto" : undefined}
    >
      <ThreadHoverCard
        title={thread.title}
        footer={
          supportsMultiplePullRequests &&
          thread.pullRequests.some((link) => link.source !== "stack-dismissed") ? (
            <div className="border-t border-border/60 pt-2 pl-0.5 text-xs text-muted-foreground">
              <ThreadPullRequestsMiniList
                environmentId={thread.environmentId}
                projectId={thread.projectId}
                pullRequests={thread.pullRequests}
              />
            </div>
          ) : null
        }
      >
        {projectDisplayName ? (
          <div className="flex min-w-0 items-center gap-2">
            {project ? (
              <ProjectFavicon
                project={project}
                fallbackProjects={projectIconFallbacks}
                className="size-3 shrink-0"
              />
            ) : null}
            <div
              className="min-w-0 truncate text-foreground/75"
              dir={textDirection(projectDisplayName)}
            >
              {projectDisplayName}
            </div>
          </div>
        ) : null}
        {environmentLabel ? (
          <div className="flex min-w-0 items-center gap-2">
            <EnvironmentMachineIcon
              kind={environmentMachine}
              className="size-3 shrink-0 stroke-muted-foreground"
            />
            <div
              className="min-w-0 truncate text-foreground/75"
              dir={textDirection(environmentLabel)}
            >
              {environmentLabel}
            </div>
            {/* bottega: Mark connecting or offline computers inside the thread hover card. */}
            {environmentAvailability ? (
              <SidebarEnvironmentStatusBadge availability={environmentAvailability} />
            ) : null}
          </div>
        ) : null}
        {thread.branch ? (
          <div className="flex min-w-0 items-center gap-2">
            <GitBranchIcon className="size-3 shrink-0 stroke-muted-foreground" />
            <MiddleTruncate value={thread.branch} className="flex" />
          </div>
        ) : null}
        <SidebarThreadHostPressureLine environmentId={thread.environmentId} threadId={thread.id} />
        {worktreePath ? (
          <div className="flex min-w-0 items-center gap-2">
            <FolderGit2Icon className="size-3 shrink-0 stroke-muted-foreground" />
            <MiddleTruncate value={formatWorktreePathForDisplay(worktreePath)} className="flex" />
          </div>
        ) : null}
        {branchMismatch ? (
          <div className="flex min-w-0 items-start gap-2 text-warning">
            <CircleAlertIcon aria-hidden className="mt-0.5 size-3 shrink-0 stroke-current" />
            <div className="min-w-0 flex-1 wrap-break-word">
              <T>You're currently checked out on another branch.</T>
            </div>
          </div>
        ) : null}
        {driverKind ? (
          <div className="flex min-w-0 items-center gap-2">
            <ProviderInstanceIcon
              driverKind={driverKind}
              displayName={
                providerEntry?.displayName ?? thread.runtime?.providerName ?? modelInstanceId
              }
              accentColor={providerEntry?.accentColor}
              acpRegistryAgentId={providerEntry?.acpRegistryAgentId}
              acpRegistryIconUrl={providerEntry?.acpRegistryIconUrl}
              showBadge={showInstanceBadge && providerEntry?.accentColor !== undefined}
              badgeContent="none"
              badgeClassName="h-2 min-w-2 px-0"
              iconClassName="size-3 shrink-0 opacity-60"
            />
            <div className="min-w-0 truncate text-foreground/75">
              {showInstanceBadge && providerEntry
                ? `${modelLabel} · ${providerEntry.displayName}`
                : modelLabel}
            </div>
          </div>
        ) : null}
        {previousProviderNames.length > 0 ? (
          <div className="flex min-w-0 items-center gap-2">
            <ArrowRightLeftIcon className="size-3 shrink-0 stroke-muted-foreground" />
            <div className="min-w-0 truncate text-foreground/75">
              <T>
                Handed off from <Var>{previousProviderNames.join(", ")}</Var>
              </T>
            </div>
          </div>
        ) : null}
        {terminalStatus ? (
          <div className="flex min-w-0 items-center gap-2">
            <TerminalIcon
              aria-hidden
              className={cn("size-3 shrink-0", terminalStatus.colorClass)}
            />
            <div className="min-w-0 truncate text-foreground/75">
              {terminalProcessLabel(terminalProcessCount, m)}
            </div>
          </div>
        ) : null}
        {/* bottega: Running simulators quick-stop list inside the native thread hover card. */}
        <SidebarThreadHoverDevicesSection
          environmentId={thread.environmentId}
          threadId={thread.id}
          devices={runningDevices}
        />
        {thread.runtime?.lastError ? (
          <div
            className={cn(
              "flex min-w-0 items-center gap-2",
              thread.runtime.lastErrorClass === "usage_limit" ? "text-warning" : "text-error",
            )}
          >
            <CircleAlertIcon className="size-3 shrink-0 stroke-current" />
            <div className="min-w-0 truncate">
              {thread.runtime.lastErrorClass === "usage_limit"
                ? gt`Usage limit reached`
                : gt`Error occurred`}
            </div>
          </div>
        ) : null}
      </ThreadHoverCard>
    </ThreadHoverCardPopup>
  );
}

function SnoozeMenuButton(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // bottega: A user can attach a letter to the selected time.
  onSnooze: (preset: SnoozeChoice) => void;
  timestampFormat: TimestampFormat;
  environmentId: EnvironmentId;
  /** Set while the thread shows Woke: the button turns into the Woke alarm and the menu leads with Dismiss. */
  onDismissWoke: (() => void) | null;
}) {
  const { open, onOpenChange, onSnooze, timestampFormat, environmentId, onDismissWoke } = props;
  const gt = useGT();
  const messages = useMessages();
  const presets = open
    ? // oxlint-disable-next-line react/purity -- Presets are resolved only while the menu is open, so each opening reads a fresh time.
      resolveSnoozePresets(new Date(), timestampFormat, environmentId, messages)
    : [];
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={onDismissWoke ? gt`Woke from snooze` : gt`Snooze thread`}
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                />
              }
            />
          }
        >
          {onDismissWoke ? (
            <AlarmClockFilledIcon aria-hidden className="text-info-foreground" />
          ) : (
            <ClockIcon aria-hidden />
          )}
        </TooltipTrigger>
        <TooltipPopup>{onDismissWoke ? gt`Woke from snooze` : <T>Snooze thread</T>}</TooltipPopup>
      </Tooltip>
      {/* bottega: Align the picker below the button's start edge. */}
      <MenuPopup side="bottom" align="start">
        {onDismissWoke ? (
          <>
            <MenuItem
              onClick={(event) => {
                event.stopPropagation();
                onDismissWoke();
              }}
            >
              <T>Dismiss Woke notification</T>
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        {/* bottega: Keep the letter button separate from immediate snooze. */}
        <SnoozeMenuItems
          presets={presets}
          timestampFormat={timestampFormat}
          environmentId={environmentId}
          onSnooze={onSnooze}
        />
      </MenuPopup>
    </Menu>
  );
}

type SortableThreadRowBag = Pick<
  ReturnType<typeof useSortable>,
  "listeners" | "setNodeRef" | "transform" | "transition" | "isDragging"
>;

// useSortable memoizes on its `disabled` object, so a fresh one per render
// re-renders every row and marker on each sidebar update.
/**
 * The offset of the group heading being dragged, set on each of its member rows. The heading
 * writes it in the commit that moves it, so the group moves in one frame. On the list, each move
 * would restyle every row.
 */
export const SIDEBAR_GROUP_DRAG_OFFSET = "--sidebar-group-drag-y";
export const SIDEBAR_SORTABLE_DRAG_DISABLED = { draggable: true } as const;
export const SIDEBAR_SORTABLE_DRAG_ENABLED = { draggable: false } as const;

// Takes the row's props rather than a render function: a closure from the
// sidebar body is new on every sidebar render, which rebuilt the bag and
// re-rendered every memoized row with it.
export function SortableThreadRow(
  props: Omit<SidebarThreadRowProps, "sortable"> & {
    sortableId: string;
    sortableDisabled: boolean;
    contextDrag: boolean;
  },
) {
  const { sortableId, sortableDisabled, contextDrag, ...rowProps } = props;
  const canOperateThread = useEnvironmentScope(
    rowProps.thread.environmentId,
    AuthOrchestrationOperateScope,
  );
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sortableId,
    disabled:
      sortableDisabled || !canOperateThread
        ? SIDEBAR_SORTABLE_DRAG_DISABLED
        : SIDEBAR_SORTABLE_DRAG_ENABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // dnd-kit memoizes each field but not the bag, so the memoized row would
  // rerender on every shell update without this.
  const bag = {
    listeners,
    setNodeRef,
    // A drag gives every row a zero offset when it finds its first target. Null keeps the rows
    // that stay in place from rendering again.
    transform: contextDrag || (transform?.y === 0 && transform.scaleY === 1) ? null : transform,
    transition: contextDrag && isDragging ? "transform 150ms ease-out" : transition,
    isDragging: isDragging && !contextDrag,
  };
  // Quiet shells skip opens increments and running streaming-tick count/preview churn.
  const liveThread = useQuietThreadShell(
    scopeThreadRef(rowProps.thread.environmentId, rowProps.thread.id),
  );
  // A runtime on the arranged copy but not the run-less live shell is the list's launch overlay.
  const thread =
    liveThread === null
      ? rowProps.thread
      : rowProps.thread.runtime !== null
        ? asLaunchingThread(liveThread)
        : liveThread;
  // Keyed by variant so a card/slim switch remounts the row.
  return <SidebarThreadRow key={rowProps.variant} {...rowProps} thread={thread} sortable={bag} />;
}
export type SidebarSweepAction = "settle" | "unsettle" | "unsnooze";
const dropVerbBadge: Record<SidebarDropVerb, ReactNode> = {
  pin: (
    <>
      <PinIcon aria-hidden className="size-3" />
      <T>Pin</T>
    </>
  ),
  unpin: (
    <>
      <PinOffIcon aria-hidden className="size-3" />
      <T>Unpin</T>
    </>
  ),
  settle: (
    <>
      <CircleCheckIcon aria-hidden className="size-3" />
      <T>Settle</T>
    </>
  ),
  unsettle: (
    <>
      <Undo2Icon aria-hidden className="size-3" />
      <T>Un-settle</T>
    </>
  ),
  wake: (
    <>
      <AlarmClockOffIcon aria-hidden className="size-3" />
      <T>Wake</T>
    </>
  ),
};

const TOP_STATUS_ICONS = {
  connection: UnplugIcon,
  working: CircleDashedIcon,
  waiting: CircleDotDashedIcon,
  input: CircleHelpFilledIcon,
  action: UserAlertFilledIcon,
  request: UserFilledIcon,
  approval: ShieldAlertFilledIcon,
  failed: CircleAlertFilledIcon,
  done: CircleCheckFilledIcon,
  draft: SquarePenIcon,
  // bottega: Keep the filled Woke alarm icon across sidebar layouts.
  woke: AlarmClockFilledIcon,
} as const;

export function TopStatusIcon(props: {
  icon: keyof typeof TOP_STATUS_ICONS;
  className: string;
  // bottega: Quiet dot for connecting, reconnecting, and offline top statuses.
  connectionAvailability?: EnvironmentListIssue | undefined;
}) {
  // bottega: Replace the amber unplug icon with the neutral Bottega host availability dot.
  if (props.icon === "connection" && props.connectionAvailability) {
    return <SidebarEnvironmentStatusDot availability={props.connectionAvailability} />;
  }
  const Icon = TOP_STATUS_ICONS[props.icon];
  // Icons center on the line box; Inter's caps sit half a pixel above its middle.
  return <Icon aria-hidden className={cn("shrink-0 -translate-y-[0.5px]", props.className)} />;
}

// bottega: Drafts use the same icon and text layout as other thread statuses.
export const SIDEBAR_DRAFT_STATUS = {
  label: msg("Draft"),
  icon: "draft",
  className: "text-warning-foreground",
} as const;

export function SidebarStatusLabel(props: {
  icon: keyof typeof TOP_STATUS_ICONS;
  className: string;
  // bottega: Forward host availability so card rows share the quiet connection dot.
  connectionAvailability?: EnvironmentListIssue | undefined;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-(--sidebar-control-gap) text-xs font-medium",
        props.className,
      )}
    >
      <TopStatusIcon
        icon={props.icon}
        className="size-3.5"
        connectionAvailability={props.connectionAvailability}
      />
      <SidebarStatusText>{props.children}</SidebarStatusText>
    </span>
  );
}

export function SidebarDraftTimestamp({ timestamp }: { timestamp: string | null }) {
  return (
    <span className="invisible ms-auto shrink-0 text-xs tabular-nums text-secondary-label group-any-hover/sidebar-row:visible group-has-[:focus-visible]/sidebar-row:visible group-focus-visible/sidebar-row:visible pointer-coarse:visible">
      <RelativeTimeLabel timestamp={timestamp} />
    </span>
  );
}

/** A thread's status as rows show it: label, icon and color. Null when there is nothing to show. */
export function resolveThreadStatusPresentation(
  gt: ReturnType<typeof useGT>,
  input: {
    readonly status: ThreadListStatus;
    /** The thread works on an active goal. */
    readonly goal: boolean;
    readonly woke: boolean;
    readonly unread: boolean;
  },
) {
  return input.status === "preparing" || input.status === "working"
    ? {
        label:
          input.status === "preparing"
            ? gt`Setting up`
            : input.goal
              ? gt({ context: "thread status: working on a goal" })`Goal`
              : gt({ context: "thread status" })`Working`,
        icon: "working" as const,
        className: "text-info-foreground",
      }
    : input.status === "waiting"
      ? {
          label: gt({ context: "thread status" })`Waiting`,
          icon: "waiting" as const,
          className: "text-muted-foreground",
        }
      : input.status === "approval"
        ? {
            label: gt({ context: "thread status: needs approval" })`Approval`,
            icon: "approval" as const,
            className: "text-warning-foreground",
          }
        : input.status === "input"
          ? {
              label: gt({ context: "thread status: needs user input" })`Input`,
              icon: "input" as const,
              className: "text-indigo-600 dark:text-indigo-300",
            }
          : input.status === "action"
            ? {
                label: gt({
                  context:
                    "thread status: the agent waits until the user does something outside the thread",
                })`Needs you`,
                icon: "action" as const,
                className: "text-indigo-600 dark:text-indigo-300",
              }
            : input.status === "request"
              ? {
                  label: gt({ context: "thread status: guest request" })`Request`,
                  icon: "request" as const,
                  className: "text-guest-foreground",
                }
              : input.status === "limited"
                ? {
                    label: gt({ context: "thread status: usage limited" })`Limited`,
                    icon: "failed" as const,
                    className: "text-warning-foreground",
                  }
                : input.status === "failed"
                  ? {
                      label: gt({ context: "thread status" })`Failed`,
                      icon: "failed" as const,
                      className: "text-error-foreground",
                    }
                  : input.woke
                    ? {
                        label: gt({ context: "thread status: woke from snooze" })`Woke`,
                        icon: "woke" as const,
                        className: "text-info-foreground",
                      }
                    : input.unread
                      ? {
                          label: gt({ context: "thread status" })`Done`,
                          icon: "done" as const,
                          className: "text-success-foreground",
                        }
                      : null;
}

/** Resolves a thread row's status and top-right badge; null `topStatus` leaves the slot to time. */
export function resolveSidebarThreadStatus(
  thread: SidebarThreadSummary,
  lastVisitedAt: string | undefined,
  wokeAt: string | null,
  gt: ReturnType<typeof useGT>,
  // bottega: Accept normalized host availability so RecentThreadSwitcher matches SidebarThreadRow.
  environmentAvailability?: EnvironmentListIssue,
) {
  const isUnread = hasUnseenCompletion({ ...thread, lastVisitedAt });
  // bottega: Align active-row connection status with offline backoff availability.
  const status = normalizeConnectionRowStatus(
    resolveThreadListRowStatus({ ...thread, lastVisitedAt }),
    environmentAvailability,
  );
  const wokeAtDate = wokeAt === null ? null : parseTimestampDate(wokeAt);
  const lastVisitedDate = lastVisitedAt === undefined ? null : parseTimestampDate(lastVisitedAt);
  // bottega: A pending postcard survives ordinary read markers.
  const isWoke =
    wokeAtDate !== null &&
    (thread.snoozeLetter != null ||
      ((lastVisitedDate === null || lastVisitedDate < wokeAtDate) &&
        thread.settledOverride !== "settled"));
  // bottega: Share Bottega's quiet connection status presentation with RecentThreadSwitcher.
  const topStatus =
    resolveSidebarConnectionTopStatus(status, gt, environmentAvailability) ??
    resolveThreadStatusPresentation(gt, {
      status,
      goal: thread.goal?.status === "active",
      woke: isWoke,
      unread: isUnread,
    });
  return { status, topStatus, isWoke, isUnread };
}

export function ThreadTopStatusLabel(props: {
  topStatus: NonNullable<ReturnType<typeof resolveSidebarThreadStatus>["topStatus"]>;
  status: ThreadListStatus;
  thread: Pick<SidebarThreadSummary, "environmentId" | "latestRun" | "runtime">;
}) {
  const { topStatus, status, thread } = props;
  const durationStart =
    status === "preparing" || status === "working"
      ? resolveThreadWorkingStartedAt(thread)
      : status === "waiting"
        ? (thread.latestRun?.completedAt ?? null)
        : null;
  return (
    <span className={cn("inline-flex items-center gap-1 font-medium", topStatus.className)}>
      {/* bottega: Pass host availability so RecentThreadSwitcher shares Bottega's quiet connection dot. */}
      <TopStatusIcon
        icon={topStatus.icon}
        className="size-3.5"
        connectionAvailability={
          topStatus.icon === "connection" ? topStatus.availability : undefined
        }
      />
      {/* Not a live region: a collapsed sidebar is inert, so
          BackgroundThreadAnnouncer and the open thread's
          timeline speak status changes instead. */}
      {topStatus.label}
      {durationStart !== null ? (
        <span aria-hidden>
          <ElapsedDuration environmentId={thread.environmentId} startedAt={durationStart} />
        </span>
      ) : null}
    </span>
  );
}

type SidebarThreadRowProps = {
  thread: SidebarThreadSummary;
  // bottega: Lanes for a customized row layout land in the next commit; the settings
  // dialog already passes both.
  preview?: boolean | undefined;
  layout?: import("./sidebarRowLayout").SidebarRowLayout | undefined;
  // "folder" is a one-line row inside a boring sidebar project folder;
  // "folder-multiline" adds the card's environment and PR line under it.
  // "outline" is a row under a thread group.
  variant: "card" | "slim" | "folder" | "folder-multiline" | "outline";
  boringSidebarEnabled: boolean;
  /** Outline rows: the last row ends the group's connector line. */
  lastInGroup?: boolean | undefined;
  /** The heading of this row's group is being dragged, and the row moves with it. */
  followsGroupDrag?: boolean | undefined;
  /** While this row is dragged: whether the drop puts it in a group. Null when it is not dragged. */
  dragInGroup?: boolean | null | undefined;
  /** Outline rows: the open thread is in this group. */
  activeGroup?: boolean | undefined;
  /** Outline rows: the group's color, drawn behind the row. */
  groupTint?: ProjectIconColor | undefined;
  navigationParent?: string | undefined;
  /** Read by the list motion, which fades a row that moves into or out of Working. */
  section?: SidebarSection | undefined;
  variantAction: SidebarSweepAction;
  settlementSupported: boolean;
  snoozeSupported: boolean;
  pinningSupported: boolean;
  multiplePullRequestsSupported: boolean;
  isPinned: boolean;
  sortable?: SortableThreadRowBag | undefined;
  dropVerb: SidebarDropVerb | null;
  dragOverPinned: boolean;
  sweepAction: SidebarSweepAction | null;
  snoozedUntil: string | null;
  wokeAt: string | null;
  isActive: boolean;
  // Set on the active row only; scrolls it into view when a reveal is owed.
  revealRef?: ((row: HTMLElement, threadKey: string) => (() => void) | undefined) | undefined;
  // Unlike isActive, never true for the ancestor standing in for an open
  // subagent: drafts and PR clicks care about which composer is on screen.
  isRouteThread: boolean;
  // Read at click time; a prop would re-render every row on entering or leaving a thread route.
  readOpensPullRequestsInRightPanel: () => boolean;
  jumpLabel: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  // bottega: Surface connecting/reconnecting/offline computer status on sidebar thread rows.
  environmentAvailability?: EnvironmentListIssue | undefined;
  project: EnvironmentProject | null;
  /** Projects whose icons the row tries, in order, when its own checkout has none. */
  projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  timestampFormat: TimestampFormat;
  onThreadClick: (event: ReactMouseEvent, threadRef: ScopedThreadRef) => void;
  onThreadActivate: (threadRef: ScopedThreadRef) => void;
  onStartRename: (threadRef: ScopedThreadRef, title: string) => void;
  onRenameTitleChange: (title: string) => void;
  onCommitRename: (threadRef: ScopedThreadRef, title: string) => void;
  onCancelRename: () => void;
  isRenaming: boolean;
  renamingTitle: string;
  onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onSettle: (threadRef: ScopedThreadRef) => void;
  onActionSweepStart: (
    threadRef: ScopedThreadRef,
    action: SidebarSweepAction,
    event: PointerEvent,
  ) => void;
  onUnsettle: (threadRef: ScopedThreadRef) => void;
  // bottega: Keep the note paired with its target thread.
  onSnooze: (threadRef: ScopedThreadRef, preset: SnoozeChoice) => void;
  onUnsnooze: (threadRef: ScopedThreadRef) => void;
  onUnpin: (threadRef: ScopedThreadRef) => void;
  onAcknowledgeWoke?: ((threadRef: ScopedThreadRef, wokeAt: string) => void) | undefined;
  onFileDropThreads?: ((threadRef: ScopedThreadRef, files: File[]) => void) | undefined;
};

// Mounted only while renaming, so each rename starts uncommitted.
function ThreadRenameInput(props: {
  title: string;
  onTitleChange: (title: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  className?: string | undefined;
}) {
  // Enter and Escape blur the input as it unmounts; that blur must not commit again.
  const settledRef = useRef(false);
  const gt = useGT();
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      settledRef.current = true;
      props.onCommit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      settledRef.current = true;
      props.onCancel();
    }
  };
  return (
    <input
      autoFocus
      value={props.title}
      dir="auto"
      aria-label={gt`Thread title`}
      onChange={(event) => props.onTitleChange(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        if (!settledRef.current) props.onCommit();
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "min-w-0 flex-1 rounded-sm bg-card px-1 text-sm font-medium text-card-foreground outline-none ring-1 ring-inset ring-input focus:ring-foreground",
        props.className,
      )}
    />
  );
}

export const SidebarThreadRow = memo(function SidebarThreadRow(props: SidebarThreadRowProps) {
  const gt = useGT();
  const messages = useMessages();
  const {
    isRenaming,
    onCancelRename,
    onCommitRename,
    onContextMenu,
    onFileDropThreads,
    onRenameTitleChange,
    onSettle,
    onActionSweepStart,
    onSnooze,
    onStartRename,
    onThreadActivate,
    onThreadClick,
    onUnsettle,
    onUnsnooze,
    onUnpin,
    onAcknowledgeWoke,
    readOpensPullRequestsInRightPanel,
    renamingTitle,
    thread,
    variant,
    variantAction,
  } = props;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const threadKey = scopedThreadKey(threadRef);
  const canOperateThread = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const canTriageThread = !useEnvironmentScopeDenied(
    thread.environmentId,
    AuthOrchestrationOperateScope,
  );
  const pendingSync = useAtomValue(
    threadEnvironment.pendingSyncAtom(thread.environmentId),
    (threads) => threads.has(thread.id),
  );
  const { leaseLiveStatus, rowRef: leaseRowRef } = useSidebarRowSubscriptionLease(props.isActive);
  const { revealRef } = props;
  const rowRef = (row: HTMLElement | null) => {
    const stopReveal = row === null ? undefined : revealRef?.(row, threadKey);
    const releaseLease = leaseRowRef(row);
    if (!stopReveal) return releaseLease;
    return () => {
      stopReveal();
      releaseLease?.();
    };
  };
  const isRegeneratingTitle = thread.titleRegeneration != null;
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[threadKey]);
  const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt);
  const isSelected = useThreadSelectionStore((state) => state.selectedThreadKeys.has(threadKey));
  const openPrLink = useOpenPrLink();
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const terminalStatus = terminalStatusFromRunningIds(runningTerminalIds, messages);
  const terminalProcessCount = runningTerminalIds.length;
  const hasUnsentDraft = useThreadHasUnsentDraft(props.isRouteThread ? null : threadRef);

  const gitCwd = thread.worktreePath ?? props.project?.workspaceRoot ?? null;
  const linkedPullRequestStatus = useLinkedThreadPullRequestWithSupport(
    thread.environmentId,
    thread.linkedPullRequest,
    leaseLiveStatus,
    thread.pullRequests,
    thread.branchPullRequest,
    thread.projectId,
    props.multiplePullRequestsSupported,
  );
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
  const checkoutThread = withoutRemovedCheckout(thread, visibleGitStatus, props.project);
  const pr = linkedPullRequestStatus?.pr ?? null;
  const supportsMultiplePullRequests = props.multiplePullRequestsSupported;
  const currentLinkedPr = supportsMultiplePullRequests
    ? resolveThreadCurrentPullRequestLink(thread.pullRequests)
    : null;

  const isUnread = hasUnseenCompletion({ ...thread, lastVisitedAt });
  // bottega: Align active-row connection status with offline backoff availability.
  const status = normalizeConnectionRowStatus(
    resolveThreadListRowStatus({ ...thread, lastVisitedAt }),
    props.environmentAvailability,
  );
  const lastVisitedDate = lastVisitedAt === undefined ? null : parseTimestampDate(lastVisitedAt);
  const wokeAtDate = props.wokeAt === null ? null : parseTimestampDate(props.wokeAt);
  // bottega: A pending postcard survives ordinary read markers.
  const isWoke =
    wokeAtDate !== null &&
    (thread.snoozeLetter != null ||
      ((lastVisitedDate === null || lastVisitedDate < wokeAtDate) &&
        thread.settledOverride !== "settled"));
  const wokeAt = isWoke ? props.wokeAt : null;
  // bottega: A letter can only be dismissed where the user can read it.
  const handleDismissWoke =
    wokeAt === null || thread.snoozeLetter || !onAcknowledgeWoke
      ? null
      : () => onAcknowledgeWoke(threadRef, wokeAt);
  const shouldRecede = shouldRecedeThreadListRow({
    status,
    isUnread,
    isWoke,
    isActive: props.isActive,
    isSelected,
  });
  const runStatus =
    resolveThreadStatusPresentation(gt, {
      status,
      goal: thread.goal?.status === "active",
      woke: isWoke,
      unread: hasUnsentDraft ? false : isUnread,
    }) ??
    (hasUnsentDraft
      ? { ...SIDEBAR_DRAFT_STATUS, label: messages(SIDEBAR_DRAFT_STATUS.label) }
      : null);
  // bottega: Delegate quiet connecting, reconnecting, and offline top statuses to the Bottega sidebar module.
  const connectionTopStatus = resolveSidebarConnectionTopStatus(
    status,
    gt,
    props.environmentAvailability,
  );
  // bottega: The live run states that cannot be true on an off or paused computer hide; the row shows its time.
  const topStatus = suppressRemoteControlRowLiveStatus(
    connectionTopStatus ?? runStatus,
    props.environmentAvailability,
  );
  const isDraftStatus = topStatus?.icon === "draft";
  const showWorkingSpinner = props.boringSidebarEnabled && topStatus?.icon === "working";
  // bottega: Grouped rows carry the completion label in the accessible row name.
  const visibleStatusLabel =
    props.boringSidebarEnabled && topStatus?.icon === "done" ? null : topStatus?.label;

  const branchMismatch = resolveLocalCheckoutBranchMismatch({
    effectiveEnvMode: thread.worktreePath === null ? "local" : "worktree",
    activeWorktreePath: thread.worktreePath,
    activeThreadBranch: thread.branch,
    currentGitBranch: visibleGitStatus?.refName ?? null,
  });
  const prStatus = prStatusIndicator(pr, linkedPullRequestStatus?.sourceControlProvider, messages);

  const modelInstanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const providerEntry = props.providerEntryByInstanceId.get(modelInstanceId) ?? null;
  const showInstanceBadge =
    providerEntry !== null &&
    shouldShowInstanceBadge(providerEntry, props.providerEntryByInstanceId.values());
  const selectedModel = providerEntry?.models.find(
    (model) => model.slug === thread.modelSelection.model,
  );
  const modelLabel = selectedModel
    ? getTriggerDisplayModelName(selectedModel, providerEntry?.driverKind)
    : formatModelSlugName(thread.modelSelection.model);

  // bottega: Read running simulators on this thread for the row badge and hover quick-stop list.
  const runningDevices = useThreadRunningDevices(thread.environmentId, thread.id);
  const projectIconFallbacks = props.projectIconFallbacks ?? [];
  const detailsTooltip = (
    <SidebarThreadTooltip
      thread={checkoutThread}
      project={props.project}
      projectIconFallbacks={projectIconFallbacks}
      projectDisplayName={props.projectDisplayName}
      environmentLabel={props.environmentLabel}
      environmentMachine={props.environmentMachine}
      // bottega: Forward host availability into the row hover card.
      environmentAvailability={props.environmentAvailability}
      providerEntry={providerEntry}
      providerEntryByInstanceId={props.providerEntryByInstanceId}
      showInstanceBadge={showInstanceBadge}
      modelInstanceId={modelInstanceId}
      modelLabel={modelLabel}
      branchMismatch={branchMismatch}
      terminalStatus={terminalStatus}
      terminalProcessCount={terminalProcessCount}
      runningDevices={runningDevices}
    />
  );

  const handleClick = (event: ReactMouseEvent) => {
    onThreadClick(event, threadRef);
  };
  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    onContextMenu(threadRef, contextMenuPositionOf(event), contextMenuSourceOf(event));
  };
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }
    if (
      event.key === "F2" &&
      !isRenaming &&
      readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)
    ) {
      event.preventDefault();
      onStartRename(threadRef, thread.title);
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onThreadActivate(threadRef);
  };
  const handleDoubleClick = (event: ReactMouseEvent) => {
    if (
      !readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope) ||
      isRenaming ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    event.preventDefault();
    onStartRename(threadRef, thread.title);
  };
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const fileDropHandlers = onFileDropThreads
    ? makeWorkspaceFileDropHandlers({
        setDragActive: (active) => setFileDragActive(setIsFileDragOver, active),
        addFiles: (files) => {
          onFileDropThreads(threadRef, files);
        },
        addFolders: () => {},
      })
    : null;
  const handleSettleClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onSettle(threadRef);
  };
  const handleActionPointerDown = (event: ReactPointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.stopPropagation();
    onActionSweepStart(threadRef, variantAction, event.nativeEvent);
  };
  const handleUnsettleClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnsettle(threadRef);
  };
  const handleUnsnoozeClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnsnooze(threadRef);
  };
  const handleUnpinClick = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onUnpin(threadRef);
  };
  // bottega: Handle a confirmed postcard like a direct snooze.
  const handleSnoozePreset = (preset: SnoozeChoice) => {
    onSnooze(threadRef, preset);
  };
  const [snoozeMenuOpenRaw, setSnoozeMenuOpen] = useState(false);
  // If the turn isn't queued even at zero message age, no clock reading
  // could make it queued. Skip the clock reset and its extra render as the
  // thread streams. Otherwise keep the clock in state so the compiler can't freeze it.
  const snoozeGateKey = hasQueuedTurnStart(thread, { now: thread.latestUserMessageAt ?? "" })
    ? thread
    : null;
  const [snoozeGateClock, setSnoozeGateClock] = useState(() => ({
    key: snoozeGateKey,
    now: new Date().toISOString(),
  }));
  if (snoozeGateClock.key !== snoozeGateKey) {
    // oxlint-disable-next-line react/purity -- Reseeds the snooze gate clock only in the render-phase adjustment that runs when the thread changes.
    setSnoozeGateClock({ key: snoozeGateKey, now: new Date().toISOString() });
  }
  const snoozeGateNow = snoozeGateClock.now;
  const snoozeGateExpiryMs = hasQueuedTurnStart(thread, { now: snoozeGateNow })
    ? Date.parse(thread.latestUserMessageAt ?? "") + QUEUED_TURN_START_GRACE_MS
    : Number.NaN;
  // A gate still closed past its expiry is held by runtime status, not time,
  // so no clock tick can open it.
  const snoozeGateOpensAt =
    Number.isFinite(snoozeGateExpiryMs) && snoozeGateExpiryMs > Date.parse(snoozeGateNow)
      ? snoozeGateExpiryMs + 50
      : null;
  const snoozeGateOpened = useDeadlinePassed(snoozeGateOpensAt);
  if (snoozeGateOpened && snoozeGateOpensAt !== null) {
    setSnoozeGateClock({ key: snoozeGateKey, now: new Date(snoozeGateOpensAt).toISOString() });
  }
  const showSnoozeButton =
    canTriageThread && props.snoozeSupported && canSnooze(thread, { now: snoozeGateNow });
  // bottega: Close the Snooze menu while the one-click Woke dismiss button occupies its slot.
  const canOpenSnoozeMenu = canOpenSidebarSnoozeMenu({
    showSnoozeButton,
    topStatusIcon: topStatus?.icon,
    onDismissWoke: handleDismissWoke,
  });
  // Closing here, not just masking, keeps the menu from reopening when the button returns.
  if (snoozeMenuOpenRaw && !canOpenSnoozeMenu) setSnoozeMenuOpen(false);
  const snoozeMenuOpen = snoozeMenuOpenRaw && canOpenSnoozeMenu;
  const jumpHintLabel = snoozeMenuOpen ? null : props.jumpLabel;
  const handlePrClick = (event: ReactMouseEvent<HTMLElement>, targetUrl?: string) => {
    const url = targetUrl ?? pr?.url ?? currentLinkedPr?.url;
    if (!url) return;
    const showInRightPanel = targetUrl !== undefined || readOpensPullRequestsInRightPanel();
    const openedInRightPanel = openPrLink(event, url, showInRightPanel ? threadRef : undefined);
    if (openedInRightPanel && showInRightPanel && !props.isRouteThread) {
      onThreadActivate(threadRef);
    }
  };

  const rowSurfaceClassName = cn(
    "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    variantAction === "unsettle" &&
      !props.isActive &&
      "[&:not(:hover):not(:focus-within)_*:not(.live-activity-focus_*)]:text-secondary-label",
    props.isActive
      ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
      : isSelected || props.sweepAction !== null
        ? "bg-sidebar-row-selected text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
        : shouldRecede && !hasUnsentDraft
          ? "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
          : "bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover",
    shouldRecede &&
      (status === "preparing" || status === "working") &&
      "opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none",
    isFileDragOver && "ring-1 ring-inset ring-primary/70",
    isFileDragOver && !props.isActive && !isSelected && "bg-sidebar-row-hover",
    props.sortable?.isDragging &&
      "bg-sidebar bg-linear-to-b from-sidebar-row-active to-sidebar-row-active text-sidebar-foreground opacity-100 shadow-lg",
  );
  const sortable = props.sortable;
  const sortableRootProps = sortable
    ? {
        ref: sortable.setNodeRef,
        style: {
          transform: props.followsGroupDrag
            ? `translate3d(0, var(${SIDEBAR_GROUP_DRAG_OFFSET}, 0px), 0)`
            : CSS.Translate.toString(sortable.transform),
          transition: props.followsGroupDrag ? "none" : sortable.transition,
          // A zero-height boundary also makes dnd-kit scale the source to
          // zero. Only projected peers use scaleY as a visibility sentinel.
          visibility:
            !sortable.isDragging && !props.followsGroupDrag && sortable.transform?.scaleY === 0
              ? ("hidden" as const)
              : undefined,
        },
        ...sortable.listeners,
      }
    : {};
  const destinationVerb = sortable?.isDragging
    ? props.dropVerb
    : props.sweepAction === "unsnooze"
      ? "wake"
      : props.sweepAction;
  const dragDestination =
    destinationVerb !== null ? (
      <span
        role="status"
        className="pointer-events-none ml-auto inline-flex h-5 shrink-0 items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-1.5 text-2xs font-medium text-primary"
      >
        {dropVerbBadge[destinationVerb]}
      </span>
    ) : null;

  // bottega: A thread whose computer has its remote control off or paused is dimmed — title
  // and time, also selected and unread; the reason stays in the tooltip and the row's name.
  const remoteControlRowDimmed = isRemoteControlCarriedAvailability(props.environmentAvailability);
  // bottega: Resolve visual host badge and accessible status text in the Bottega sidebar module.
  const { badge: environmentBadge, accessibilityStatusLabel } =
    useSidebarRowEnvironmentAvailability({
      variant,
      variantAction,
      snoozeWakeLabelText: props.snoozedUntil,
      pendingSync,
      isDraftStatus,
      topStatusIcon: topStatus?.icon ?? null,
      topStatusLabel: topStatus?.label ?? null,
      environmentAvailability: props.environmentAvailability,
    });
  const accessibility = resolveSidebarRowAccessibility({
    title: thread.title,
    statusLabel: accessibilityStatusLabel,
    projectDisplayName: props.projectDisplayName,
    isActive: props.isActive,
  });
  // bottega: Debounced hover prefetch for remote thread HTML renders.
  const htmlRenderHoverPrefetch = useSidebarThreadHtmlRenderPrefetch(
    thread.environmentId,
    thread.id,
    !props.isActive && !isRenaming,
  );

  // bottega: The timeline owns wake dismissal, so all sidebar statuses share the same label.
  const statusTimeContent = pendingSync ? (
    <PendingSyncLabel />
  ) : showWorkingSpinner ? (
    <Spinner aria-hidden size="md" />
  ) : topStatus ? (
    // bottega: Pass host availability so card rows render the quiet connection dot.
    <SidebarStatusLabel
      icon={topStatus.icon}
      className={topStatus.className}
      connectionAvailability={connectionTopStatus?.availability}
    >
      {/* Not a live region: a collapsed sidebar is inert, so
        BackgroundThreadAnnouncer and the open thread's
        timeline speak status changes instead. */}
      {visibleStatusLabel}
      {status === "waiting" ? (
        <span aria-hidden className="ms-(--sidebar-control-gap) empty:hidden">
          <ElapsedDuration
            environmentId={thread.environmentId}
            startedAt={thread.latestRun?.completedAt ?? null}
          />
        </span>
      ) : null}
    </SidebarStatusLabel>
  ) : (
    <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
  );

  // bottega: Pinned cards follow the active organization too.
  const stored = useClientSettings((settings) => settings.sidebarRowLayout);
  const profiles = useClientSettings((settings) => settings.sidebarRowProfiles);
  const folders = useClientSettings((settings) => settings.boringSidebarEnabled);
  const laneLayout: SidebarRowLayout =
    props.layout ?? readSidebarRows({ stored, profiles, folders });
  const laneTitleToken = laneLayout?.middle
    .concat(laneLayout.top, laneLayout.bottom)
    .find((token) => token.id === "title");
  const laneTitleWraps = laneLayout !== null && laneTitleToken?.form === "wrap";
  const titleTruncationClass = laneTitleWraps ? "line-clamp-2" : "truncate";

  const title = isRenaming ? (
    <ThreadRenameInput
      title={renamingTitle}
      onTitleChange={onRenameTitleChange}
      onCommit={() => onCommitRename(threadRef, renamingTitle)}
      onCancel={onCancelRename}
      // Card lines clip their overflow, so only padded slim and folder rows can let the frame bleed.
      // Stretched, so a spacer on the title's line cannot take half the field.
      className={cn(
        sidebarRowItemFlexClassName({ id: "title", form: null, key: "title" }, true),
        variant !== "card" && "-mx-1",
      )}
    />
  ) : (
    <span
      ref={isRegeneratingTitle ? observeVisibleAnimation : undefined}
      className={cn(
        "min-w-0 text-start text-sm transition-opacity motion-reduce:transition-none",
        remoteControlRowDimmed && "opacity-60",
        // bottega: Share lane flex priority on outline/folder rows while keeping min-w-0.
        laneRowTitleFlexClassName({
          variant,
          hasLaneLayout: laneLayout !== null,
          titleWraps: laneTitleWraps,
        }),
        shouldRecede ? "font-normal" : "font-medium",
        isRegeneratingTitle
          ? "relative truncate text-muted-foreground"
          : variant !== "slim"
            ? cn(
                titleTruncationClass,
                shouldRecede
                  ? "text-sidebar-foreground/75 group-hover/sidebar-row:text-sidebar-foreground group-focus-visible/sidebar-row:text-sidebar-foreground"
                  : status === "failed" && !isUnread && !isWoke
                    ? "text-sidebar-foreground/95"
                    : "text-sidebar-foreground",
              )
            : cn(
                `${titleTruncationClass} group-focus-within/sidebar-row:text-foreground group-hover/sidebar-row:text-foreground`,
                shouldRecede
                  ? "text-secondary-label"
                  : props.isActive ||
                      isWoke ||
                      status === "input" ||
                      status === "action" ||
                      status === "request"
                    ? "text-foreground"
                    : isUnread
                      ? "text-muted-foreground"
                      : "text-secondary-label/70",
              ),
      )}
      dir={textDirection(thread.title)}
    >
      {thread.title}
      {isRegeneratingTitle ? (
        <ActivityShimmerOverlay className="truncate">{thread.title}</ActivityShimmerOverlay>
      ) : null}
    </span>
  );

  const prBadgeShape = useSharedThreadPullRequestBadge(
    thread.environmentId,
    thread.projectId,
    supportsMultiplePullRequests ? thread.pullRequests : undefined,
  );
  const openLinkedItems = () => {
    useRightPanelStore.getState().open(threadRef, "pull-requests");
    if (!props.isRouteThread) onThreadActivate(threadRef);
  };
  const prBadge =
    prBadgeShape?.kind === "stack" || pr || currentLinkedPr ? (
      <ThreadPullRequestBadgeControl
        render={<InlineButton />}
        badge={prBadgeShape}
        environmentId={thread.environmentId}
        projectId={thread.projectId}
        pullRequests={thread.pullRequests}
        number={pr?.number ?? currentLinkedPr?.number}
        url={pr?.url ?? currentLinkedPr?.url}
        status={prStatus}
        onOpenList={openLinkedItems}
        onOpenPullRequest={handlePrClick}
        side="right"
      />
    ) : null;
  // The line folds on rows with no issues, so the badge must stay null outside the component.
  const issueBadge =
    (thread.issues?.length ?? 0) > 0 ? (
      <ThreadLinkedIssueBadgeControl
        render={
          <InlineButton
            // Starts from the old capped width (icon and 4rem of key) and grows only into room the
            // line's text (grow-[100]) leaves over, so a long key never squeezes a label.
            className="min-w-0 max-w-max shrink basis-[4.875rem] grow"
          />
        }
        environmentId={thread.environmentId}
        threadRef={threadRef}
        issues={thread.issues ?? []}
        liveStatus={leaseLiveStatus}
        onOpenList={openLinkedItems}
        side="right"
        onActivate={() => {
          if (!props.isRouteThread) onThreadActivate(threadRef);
        }}
      />
    ) : null;
  const terminalStatusIcon = (
    <ThreadTerminalStatusButton
      threadRef={threadRef}
      terminalIds={runningTerminalIds}
      onThreadActivate={onThreadActivate}
    />
  );
  // bottega: Compact running-simulator badge beside the terminal status indicator.
  const deviceStatusIcon = (
    <SidebarThreadDeviceStatusButton
      threadRef={threadRef}
      devices={runningDevices}
      onThreadActivate={onThreadActivate}
    />
  );
  // bottega: Hide inline host pressure warning icon in sidebar rows; HostPressureToastCoordinator and hover tooltips surface pressure.
  const hostPressureIcon = isHidden("sidebar-host-pressure") ? null : (
    <SidebarThreadHostPressureIcon environmentId={thread.environmentId} threadId={thread.id} />
  );

  // bottega: Show an unpin button beside Snooze on hover instead of a persistent left pin icon.
  const unpinButton =
    props.isPinned && props.pinningSupported && canOperateThread && !sortable?.isDragging ? (
      <SidebarThreadUnpinButton onClick={handleUnpinClick} />
    ) : null;
  // bottega: Reuse one pinned-aware project icon element across default and lane-customized cards.
  const cardProjectIcon = props.project ? (
    <SidebarThreadProjectIcon
      project={props.project}
      fallbackProjects={projectIconFallbacks}
      isPinned={props.isPinned}
      isDragging={Boolean(sortable?.isDragging)}
      dragOverPinned={props.dragOverPinned}
      dropVerb={props.dropVerb}
    />
  ) : null;

  const diff = latestRunDiff(thread);
  // bottega: Reserve card space for task branches and worktree indicators.
  const isCard = variant === "card";
  const showsWorktree = Boolean(checkoutThread.branch && checkoutThread.worktreePath?.trim());
  const identityIcons = (
    <span aria-hidden className="pointer-events-none inline-flex shrink-0 items-center gap-1">
      <SidebarProviderStack
        thread={thread}
        providerEntryByInstanceId={props.providerEntryByInstanceId}
      />
    </span>
  );
  // bottega: Draft status occupies the time slot so the metadata icons stay aligned.
  const metaLineEmpty =
    props.environmentLabel === null &&
    environmentBadge === null &&
    prBadge === null &&
    issueBadge === null &&
    diff === null &&
    runningTerminalIds.length === 0 &&
    runningDevices.length === 0;
  const metaLine = metaLineEmpty ? null : (
    <div
      className={cn(
        "mt-0.5 flex min-w-0 items-center gap-(--sidebar-control-gap) text-secondary-label text-xs",
        remoteControlRowDimmed && "opacity-60",
      )}
    >
      {/* bottega: Delegate host label and availability rendering to a single Bottega slot component. */}
      <SidebarEnvironmentMetaSlot
        label={props.environmentLabel}
        machine={props.environmentMachine}
        badge={environmentBadge}
      />
      {terminalStatusIcon}
      {/* bottega: Show running simulators in the bottom metadata lane beside terminals. */}
      {deviceStatusIcon}
      {prBadge}
      {issueBadge}
      {diff ? (
        <span className="shrink-0 font-mono">
          <span className="text-diff-addition-foreground">+{formatDiffCount(diff.insertions)}</span>{" "}
          <span className="text-diff-deletion-foreground">−{formatDiffCount(diff.deletions)}</span>
        </span>
      ) : null}
      {isCard ? null : identityIcons}
    </div>
  );

  // bottega: Keep a tap target for the context menu on touch screens.
  const touchMenuButton =
    isCard || props.boringSidebarEnabled ? (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              className="hidden self-center pointer-coarse:inline-flex"
              aria-label={gt`More actions for ${{ label: thread.title }}`}
              aria-haspopup="menu"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                handleContextMenu(event);
              }}
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </TooltipTrigger>
        <TooltipPopup side="top">
          <T>More</T>
        </TooltipPopup>
      </Tooltip>
    ) : null;
  const touchMenuVisibility = touchMenuButton
    ? "pointer-coarse:pointer-events-auto pointer-coarse:static pointer-coarse:opacity-100"
    : null;

  // bottega: Share the Woke dismiss / Snooze slot between compact and card sidebar rows.
  const snoozeActionButton = (
    <SidebarThreadSnoozeActionSlot
      topStatusIcon={topStatus?.icon}
      onDismissWoke={handleDismissWoke}
    >
      <SnoozeMenuButton
        open={snoozeMenuOpen}
        onOpenChange={setSnoozeMenuOpen}
        onSnooze={handleSnoozePreset}
        timestampFormat={props.timestampFormat}
        environmentId={thread.environmentId}
        onDismissWoke={handleDismissWoke}
      />
    </SidebarThreadSnoozeActionSlot>
  );

  // bottega: Use the same settlement control on card and compact rows.
  const isUnsettleAction = variantAction === "unsettle";
  const settlementButton = props.settlementSupported ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={isUnsettleAction ? gt`Un-settle thread` : gt`Settle thread`}
            onClick={isUnsettleAction ? handleUnsettleClick : handleSettleClick}
            onPointerDown={handleActionPointerDown}
          />
        }
      >
        {/* bottega: Match the settle and reopen controls in the thread menu. */}
        {isUnsettleAction ? <Undo2Icon aria-hidden /> : <CircleCheckIcon aria-hidden />}
      </TooltipTrigger>
      {/* bottega: Match the adjacent Snooze button's tooltip placement. */}
      <TooltipPopup>
        {isUnsettleAction ? <T>Un-settle thread</T> : <T>Settle thread</T>}
      </TooltipPopup>
    </Tooltip>
  ) : null;

  const runningSubagents = thread.runningSubagentCount ?? 0;
  const subagentsLabel = gt`${plural({ count: runningSubagents }, { one: part`${{ count: runningSubagents }} subagent running`, other: part`${{ count: runningSubagents }} subagents running` })}`;
  // bottega: The lane renderer arranges the same items the fixed design draws; Bottega-only
  // parts (pin, machine load, hover controls, sweep) are not layout items.
  const laneItems: LaneRowItemNodes | null =
    laneLayout === null
      ? null
      : {
          // bottega: Reuse the pinned-aware card project icon when lane layout includes projectIcon.
          projectIcon: cardProjectIcon,
          projectName: props.projectDisplayName ? (
            <span
              className="min-w-0 truncate font-normal text-secondary-label text-xs"
              dir={textDirection(props.projectDisplayName)}
            >
              {props.projectDisplayName}
            </span>
          ) : null,
          // bottega: Delegate customizable environment lanes with host availability to Bottega components.
          environmentWide:
            props.environmentLabel === null ? null : (
              <SidebarEnvironmentWideLane
                label={props.environmentLabel}
                machine={props.environmentMachine}
                badge={environmentBadge}
              />
            ),
          environmentCompact:
            props.environmentLabel === null ? null : (
              <SidebarEnvironmentCompactLane
                label={props.environmentLabel}
                machine={props.environmentMachine}
                availability={props.environmentAvailability}
                badge={environmentBadge}
              />
            ),
          branchWide: checkoutThread.branch ? (
            <span className="flex min-w-0 items-center gap-(--sidebar-control-gap) text-secondary-label text-xs">
              {showsWorktree ? <ThreadWorktreeIndicator thread={checkoutThread} /> : null}
              <span className="flex min-w-0">
                <MiddleTruncate value={checkoutThread.branch} showTitle={false} />
              </span>
            </span>
          ) : null,
          branchCompact: checkoutThread.worktreePath?.trim() ? (
            <ThreadWorktreeIndicator thread={checkoutThread} />
          ) : checkoutThread.branch ? (
            <SharedTooltipTrigger
              render={
                <span
                  role="img"
                  aria-label={checkoutThread.branch}
                  className="inline-flex shrink-0 items-center"
                />
              }
              side="top"
              label={<bdi dir="ltr">{checkoutThread.branch}</bdi>}
            >
              <GitBranchIcon aria-hidden className="size-3 shrink-0 text-icon-muted" />
            </SharedTooltipTrigger>
          ) : null,
          terminals: runningTerminalIds.length > 0 ? terminalStatusIcon : null,
          // bottega: Customizable running-simulator token on the lane row.
          devices: runningDevices.length > 0 ? deviceStatusIcon : null,
          subagents:
            runningSubagents > 0 ? (
              <SharedTooltipTrigger
                render={
                  <span
                    role="img"
                    aria-label={subagentsLabel}
                    className="inline-flex shrink-0 items-center gap-1 text-secondary-label text-xs"
                  />
                }
                side="top"
                label={subagentsLabel}
              >
                <BotIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
                {runningSubagents}
              </SharedTooltipTrigger>
            ) : null,
          pullRequest: prBadge,
          issues: issueBadge,
          // bottega: Pass null when the current provider entry is missing so lane spacers do not treat it as visible.
          agents: providerEntry === null ? null : identityIcons,
          time: (
            <span
              className={cn(
                "min-w-0 shrink-[0.01] truncate text-secondary-label text-xs tabular-nums [&_svg]:size-3.5",
                remoteControlRowDimmed && "opacity-60",
              )}
            >
              {statusTimeContent}
            </span>
          ),
          title: (
            <>
              {title}
              {isRegeneratingTitle ? (
                <span role="status" className="sr-only">
                  <T>Regenerating title</T>
                </span>
              ) : null}
            </>
          ),
        };
  const laneContent =
    laneLayout !== null && laneItems !== null
      ? renderLaneRowLines({
          layout: laneLayout,
          variant: variant === "outline" ? "folder-multiline" : variant,
          items: laneItems,
          // bottega: Hiding the idle time must not hide a live status.
          hasStatus: pendingSync || topStatus != null,
          titleStretches: isRenaming,
        })
      : null;
  const laneShows = (id: string) =>
    laneLayout === null || !laneLayout.hidden.some((token) => token.id === id);

  if (!isCard) {
    const outline = variant === "outline";
    const multiline = variant === "folder-multiline" || outline;
    const inFolder = variant === "folder" || multiline;
    // content-visibility clips a box's contents to that box, and an outline row's connector crosses
    // the 1px gap above the row. So an outline row skips its surface, not the whole item. The hint
    // sizes the content box, so the surface's hint leaves out its own block padding.
    const skipOffscreenClassName = cn(
      "[content-visibility:auto]",
      metaLine !== null && multiline
        ? outline
          ? "[contain-intrinsic-size:auto_--spacing(10.5)]"
          : "[contain-intrinsic-size:auto_--spacing(13.5)]"
        : outline
          ? "[contain-intrinsic-size:auto_--spacing(6)]"
          : "[contain-intrinsic-size:auto_--spacing(9)]",
    );
    const showFolderSnoozeButton = variantAction === "settle" && showSnoozeButton;
    const primaryAction =
      variantAction === "unsnooze"
        ? props.snoozeSupported && (
            <Button
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Wake thread now`}
              onClick={handleUnsnoozeClick}
              onPointerDown={handleActionPointerDown}
            >
              <AlarmClockOffIcon aria-hidden />
            </Button>
          )
        : settlementButton;
    // bottega: Count the hover unpin action and expand the action slot on pinned rows so controls never overlap the title.
    const hasRowActions = unpinButton !== null || showFolderSnoozeButton || Boolean(primaryAction);
    const expandHoverActions = props.boringSidebarEnabled || unpinButton !== null;
    return (
      <li
        data-thread-item={threadKey}
        data-sidebar-section={props.section}
        {...sortableRootProps}
        {...(fileDropHandlers ?? {})}
        className={cn(
          "list-none",
          !outline && skipOffscreenClassName,
          sortable?.isDragging && "relative z-20",
          props.followsGroupDrag && "z-20 bg-sidebar",
          // A dragged row sits at the depth the drop gives it.
          (props.dragInGroup ?? outline) && "ps-5",
          outline && "relative",
          // A thread dragged on its own can land in another group, so it drops its tint.
          outline &&
            props.groupTint &&
            props.dragInGroup == null &&
            cn(
              "isolate before:absolute before:inset-x-0 before:-top-px before:bottom-0 before:-z-10",
              props.lastInGroup && "before:rounded-b-md",
              projectIconTintClassName(props.groupTint),
            ),
        )}
      >
        {outline && props.dragInGroup !== false ? (
          // One opacity group: the rail and the branch share pixels where they meet, and two
          // translucent lines add up there. It ends at the row surface.
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute start-3 -top-px bottom-0 w-2",
              "text-sidebar-foreground",
              props.activeGroup ? "opacity-40" : "opacity-20",
            )}
          >
            {props.lastInGroup ? null : (
              <span className="absolute inset-y-0 start-0 border-s border-current" />
            )}
            {/* Meets the middle of the title line at any interface font size. */}
            <span className="absolute start-0 top-0 h-[calc(--spacing(4.5)+1px)] w-full rounded-es border-s border-b border-current" />
          </span>
        ) : null}
        <Tooltip disabled={isRenaming || snoozeMenuOpen || sortable?.isDragging}>
          <TooltipTrigger
            render={
              <div
                ref={rowRef}
                role="button"
                tabIndex={0}
                data-sidebar-row={threadKey}
                data-sidebar-parent={props.navigationParent}
                aria-label={accessibility.label}
                aria-current={accessibility.current}
                data-testid={
                  outline
                    ? "sidebar-row-outline"
                    : inFolder
                      ? "sidebar-row-folder"
                      : "sidebar-row-slim"
                }
                aria-busy={isRegeneratingTitle || undefined}
                className={cn(
                  rowSurfaceClassName,
                  outline && skipOffscreenClassName,
                  multiline
                    ? "flex flex-col justify-center px-(--sidebar-row-content-inset) py-1.5"
                    : "flex h-9 items-center gap-(--sidebar-control-gap) px-(--sidebar-row-content-inset)",
                  // bottega: A child starts under its parent label, including after interface zoom.
                  outline ? "ps-3" : inFolder && "ps-(--sidebar-child-content-inset)",
                )}
                onClick={handleClick}
                onDoubleClick={handleDoubleClick}
                onKeyDown={handleKeyDown}
                onContextMenu={handleContextMenu}
                // bottega: Prefetch locally known HTML renders on row hover.
                {...htmlRenderHoverPrefetch}
              />
            }
          >
            {/* `contents` keeps one-line rows a single flex row. */}
            <div
              className={
                // bottega: Allow a wrapped title to push details down instead of covering them.
                multiline
                  ? "flex min-h-6 min-w-0 items-center gap-(--sidebar-control-gap)"
                  : "contents"
              }
            >
              {inFolder || !laneShows("projectIcon") ? null : (
                <span
                  className={cn(
                    "flex shrink-0 items-center transition-opacity",
                    (!props.isActive || variantAction === "unsettle") &&
                      DIMMED_PROJECT_ICON_CLASS_NAME,
                  )}
                >
                  {props.project ? (
                    <ProjectFavicon
                      project={props.project}
                      fallbackProjects={projectIconFallbacks}
                      className="size-4"
                    />
                  ) : null}
                </span>
              )}
              {/* bottega: Anchor the visible edge next to the title. Earlier agent icons stack into the indent. */}
              {variant === "folder" ? (
                <span
                  aria-hidden
                  className="pointer-events-none flex size-4 shrink-0 items-center justify-end"
                >
                  <SidebarProviderStack
                    thread={thread}
                    providerEntryByInstanceId={props.providerEntryByInstanceId}
                  />
                </span>
              ) : null}
              {title}
              {multiline && metaLineEmpty && laneContent === null ? identityIcons : null}
              {multiline && laneContent !== null ? laneContent.middleItems : null}
              {hostPressureIcon}
              {multiline || !laneShows("terminals") ? null : terminalStatusIcon}
              {/* bottega: Running simulator and compact host availability indicators on single-line rows. */}
              {multiline || !laneShows("devices") ? null : deviceStatusIcon}
              {multiline ? null : (
                <SidebarEnvironmentSingleLineIndicator
                  label={props.environmentLabel}
                  badge={environmentBadge}
                />
              )}
              {multiline || !laneShows("issues") ? null : issueBadge}
              {isRegeneratingTitle ? (
                <span role="status" className="sr-only">
                  <T>Regenerating title</T>
                </span>
              ) : null}
              {sortable?.isDragging ? (
                dragDestination
              ) : (
                <span
                  className={cn(
                    "group/sidebar-status-slot relative ml-auto flex h-6 min-w-8 shrink-0 items-center justify-end",
                    props.sweepAction !== null && "hidden",
                    jumpHintLabel && JUMP_HINT_SLOT_CLASS_NAME,
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex justify-end tabular-nums text-secondary-label transition-opacity",
                      remoteControlRowDimmed && "opacity-60",
                      hasRowActions &&
                        (expandHoverActions
                          ? "group-any-hover/sidebar-row:pointer-events-none group-any-hover/sidebar-row:sr-only group-has-[:focus-visible]/sidebar-status-slot:pointer-events-none group-has-[:focus-visible]/sidebar-status-slot:sr-only"
                          : "group-any-hover/sidebar-row:pointer-events-none group-any-hover/sidebar-row:opacity-0 group-has-[:focus-visible]/sidebar-status-slot:pointer-events-none group-has-[:focus-visible]/sidebar-status-slot:opacity-0"),
                      snoozeMenuOpen &&
                        (expandHoverActions
                          ? "pointer-events-none sr-only"
                          : "pointer-events-none opacity-0"),
                    )}
                  >
                    {pendingSync ? (
                      <span className="text-xs">
                        <PendingSyncLabel />
                      </span>
                    ) : variantAction === "unsnooze" && props.snoozedUntil !== null ? (
                      <span className="inline-flex items-center gap-(--sidebar-control-gap) text-xs text-info-foreground tabular-nums">
                        {/* The clock tells a wake time from an age at a glance. */}
                        <SnoozeStatusIcon />
                        <SnoozeWakeLabel snoozedUntil={props.snoozedUntil} />
                      </span>
                    ) : topStatus && (inFolder || isDraftStatus || topStatus.icon === "woke") ? (
                      // Folder rows have no status line, so the status takes the time slot.
                      <span
                        className={cn(
                          "inline-flex items-center gap-(--sidebar-control-gap) text-xs font-medium",
                          topStatus.className,
                        )}
                      >
                        {showWorkingSpinner ? (
                          <Spinner aria-hidden size="xs" />
                        ) : (
                          <>
                            {/* bottega: Pass host availability so compact rows render the quiet connection dot. */}
                            <TopStatusIcon
                              icon={topStatus.icon}
                              className="size-3"
                              connectionAvailability={connectionTopStatus?.availability}
                            />
                            <SidebarStatusText>{visibleStatusLabel}</SidebarStatusText>
                          </>
                        )}
                      </span>
                    ) : laneShows("time") ? (
                      // bottega: Grouped inbox rows also honor hidden idle timestamps.
                      <span className="text-xs">
                        <RelativeTimeLabel
                          timestamp={
                            variantAction === "unsettle"
                              ? resolveSettledThreadTimestamp(thread)
                              : resolveThreadActivityTimestamp(thread)
                          }
                        />
                      </span>
                    ) : null}
                  </span>
                  {touchMenuButton || hasRowActions ? (
                    <span
                      className={cn(
                        "pointer-events-none absolute inset-y-0 right-0 flex h-full items-center self-stretch opacity-0 transition-opacity has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100",
                        expandHoverActions &&
                          "has-[:focus-visible]:static group-any-hover/sidebar-row:static",
                        snoozeMenuOpen && "pointer-events-auto static opacity-100",
                        "gap-0.5 pointer-coarse:gap-6",
                        touchMenuVisibility,
                      )}
                    >
                      {/* bottega: Place the hover unpin action to the left of Snooze. */}
                      {unpinButton}
                      {/* bottega: Swap Woke rows to the one-click neutral dismiss button in the Snooze slot. */}
                      {showFolderSnoozeButton ? snoozeActionButton : null}
                      {primaryAction}
                      {touchMenuButton}
                    </span>
                  ) : null}
                  {jumpHintLabel ? <JumpHintBadge label={jumpHintLabel} /> : null}
                </span>
              )}
              {props.sweepAction !== null ? dragDestination : null}
            </div>
            {multiline ? (
              laneContent !== null ? (
                laneContent.bottomItems !== null ? (
                  <div className={LANE_LINE_CLASS_NAME}>{laneContent.bottomItems}</div>
                ) : null
              ) : (
                metaLine
              )
            ) : null}
          </TooltipTrigger>
          {detailsTooltip}
        </Tooltip>
      </li>
    );
  }

  // bottega: Include the hover unpin button so pinned cards reveal actions on hover.
  const hasCardHoverActions = unpinButton !== null || settlementButton !== null || showSnoozeButton;

  return (
    <li
      data-thread-item={threadKey}
      data-sidebar-section={props.section}
      {...sortableRootProps}
      {...(fileDropHandlers ?? {})}
      // The hints are the rendered heights inside py-0.5. Revealing the open thread measures rows
      // that have not rendered yet, so a hint off by a pixel lands it a pixel short per row above.
      className={cn(
        "list-none py-0.5 [content-visibility:auto] [contain-intrinsic-size:auto_78px]",
        metaLineEmpty && "[contain-intrinsic-size:auto_60px]",
        // bottega: Single-line cards (such as the default Minimal preset) use a tighter intrinsic height hint.
        laneContent !== null &&
          laneContent.middleFolds &&
          laneContent.bottomFolds &&
          "[contain-intrinsic-size:auto_36px]",
        sortable?.isDragging && "relative z-20",
        props.dragInGroup && "ps-5",
      )}
    >
      <Tooltip disabled={isRenaming || snoozeMenuOpen || sortable?.isDragging}>
        <TooltipTrigger
          render={
            <div
              ref={rowRef}
              role="button"
              tabIndex={0}
              data-sidebar-row={threadKey}
              data-sidebar-parent={props.navigationParent}
              aria-label={accessibility.label}
              aria-current={accessibility.current}
              data-testid="sidebar-row-card"
              aria-busy={isRegeneratingTitle || undefined}
              className={rowSurfaceClassName}
              onClick={handleClick}
              onDoubleClick={handleDoubleClick}
              onKeyDown={handleKeyDown}
              onContextMenu={handleContextMenu}
              // bottega: Prefetch locally known HTML renders on card hover.
              {...htmlRenderHoverPrefetch}
            />
          }
        >
          <div
            className={cn(
              "relative z-10 h-[4.875rem] px-(--sidebar-row-content-inset) py-(--sidebar-content-inset)",
              (metaLineEmpty || laneContent !== null) && "h-auto",
            )}
          >
            {/* bottega: Let the first visible line grow for wrapped titles. */}
            <div className="flex min-h-5 min-w-0 items-center gap-(--sidebar-control-gap)">
              {laneContent !== null ? (
                <>
                  {hostPressureIcon}
                  {/* bottega: Pinned cards sit outside folders and still need their project icon. */}
                  {folders && props.isPinned ? cardProjectIcon : null}
                  {laneContent.topItems}
                </>
              ) : (
                <>
                  {/* bottega: Mark pinned thread icons with a bottom-right corner pin badge. */}
                  {cardProjectIcon}
                  {hostPressureIcon}
                  {props.projectDisplayName ? (
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate font-normal text-secondary-label text-xs",
                      )}
                      dir={textDirection(props.projectDisplayName)}
                    >
                      {props.projectDisplayName}
                    </span>
                  ) : (
                    <span className="flex-1" />
                  )}
                </>
              )}
              {sortable?.isDragging ? (
                dragDestination
              ) : (
                <span
                  className={cn(
                    "group/sidebar-status-slot relative ml-auto flex h-5 shrink-0 items-stretch justify-end text-xs",
                    props.sweepAction !== null && "hidden",
                    jumpHintLabel && JUMP_HINT_SLOT_CLASS_NAME,
                  )}
                >
                  {laneContent !== null && laneContent.slotContent === null ? null : (
                    <span
                      className={cn(
                        hasCardHoverActions &&
                          "group-has-[:focus-visible]/sidebar-status-slot:absolute group-has-[:focus-visible]/sidebar-status-slot:right-0 group-has-[:focus-visible]/sidebar-status-slot:opacity-0 group-any-hover/sidebar-row:absolute group-any-hover/sidebar-row:right-0 group-any-hover/sidebar-row:opacity-0",
                        "pointer-events-none flex items-center self-center justify-self-end tabular-nums",
                        showWorkingSpinner ? topStatus.className : "text-secondary-label",
                        snoozeMenuOpen && "absolute right-0 opacity-0",
                        remoteControlRowDimmed && "opacity-60",
                      )}
                    >
                      {statusTimeContent}
                    </span>
                  )}
                  {hasCardHoverActions || touchMenuButton ? (
                    <span
                      className={cn(
                        // Mouse clicks leave Settle focused; focus-within would pin controls over
                        // the status label after the pointer leaves. Use focus-visible instead.
                        "pointer-events-none absolute inset-y-0 right-0 flex items-stretch gap-0.5 opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:static has-[:focus-visible]:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100 pointer-coarse:gap-6",
                        touchMenuVisibility,
                        snoozeMenuOpen && "pointer-events-auto static opacity-100",
                      )}
                    >
                      {/* bottega: Place the hover unpin action to the left of Snooze. */}
                      {unpinButton}
                      {/* bottega: Swap Woke rows to the one-click neutral dismiss button in the Snooze slot. */}
                      {showSnoozeButton ? snoozeActionButton : null}
                      {settlementButton}
                      {touchMenuButton}
                    </span>
                  ) : null}
                  {jumpHintLabel ? <JumpHintBadge label={jumpHintLabel} /> : null}
                </span>
              )}
              {props.sweepAction !== null ? dragDestination : null}
            </div>
            {laneContent !== null ? (
              <>
                {laneContent.middleItems !== null ? (
                  // bottega: Preserve a full line for missing data when the user keeps empty rows.
                  <div className="mt-1 flex min-h-4 min-w-0 items-center gap-(--sidebar-control-gap)">
                    {laneContent.middleItems}
                  </div>
                ) : null}
                {laneContent.bottomItems !== null ? (
                  <div className={LANE_LINE_CLASS_NAME}>{laneContent.bottomItems}</div>
                ) : null}
              </>
            ) : (
              <>
                <div className="mt-1 flex min-w-0 items-center gap-(--sidebar-control-gap)">
                  {title}
                  {isRegeneratingTitle ? (
                    <span role="status" className="sr-only">
                      <T>Regenerating title</T>
                    </span>
                  ) : null}
                  {/* bottega: Keep the agent icon aligned with the card's title. */}
                  {identityIcons}
                </div>
                {metaLine}
              </>
            )}
          </div>
        </TooltipTrigger>
        {detailsTooltip}
      </Tooltip>
    </li>
  );
});

function latestRunDiff(
  thread: SidebarThreadSummary,
): { insertions: number; deletions: number } | null {
  void thread;
  return null;
}
const scrollHighlightedResultIntoView = (node: HTMLLIElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

export const SidebarSearchResultRow = memo(function SidebarSearchResultRow(props: {
  isSettled: boolean;
  thread: SidebarThreadSummary;
  project: EnvironmentProject | null;
  projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  // bottega: Surface connecting/offline computer status inside search result hover cards.
  environmentAvailability?: EnvironmentListIssue | undefined;
  providerEntryByInstanceId: ReadonlyMap<string, SidebarProviderEntry>;
  isHighlighted: boolean;
  isKeyboardHighlighted?: boolean;
  scrollIntoView: boolean;
  isRouteActive: boolean;
  resultId: string;
  resultIndex: number;
  searchMatch: EnvironmentThreadSearchMatch | null;
  searchQuery: string;
  /** The query `searchMatch` was found for, which lags `searchQuery` while a search runs. */
  searchMatchQuery?: string;
  onHighlight: (resultIndex: number) => void;
  onSelect: (thread: SidebarThreadSummary) => void;
  onContextMenu: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  onFileDropThreads: (threadRef: ScopedThreadRef, files: File[]) => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const thread =
    useQuietThreadShell(scopeThreadRef(props.thread.environmentId, props.thread.id)) ??
    props.thread;
  // bottega: A search result on a computer whose remote control is off or paused dims and
  // stays silent like the sidebar row; the reason stays in the accessible name and tooltip.
  const searchResultCarried = isRemoteControlCarriedAvailability(props.environmentAvailability);
  const accessibility = resolveSidebarRowAccessibility({
    title: thread.title,
    statusLabel: isRemoteControlCarriedAvailability(props.environmentAvailability)
      ? environmentAvailabilityLabel(props.environmentAvailability, gt)
      : null,
    projectDisplayName: props.projectDisplayName,
    isActive: props.isRouteActive,
  });
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  // Results only drag out as chat context; the row keeps its own listbox attributes.
  const { listeners: dragListeners, setNodeRef: setDragNodeRef } = useDraggable({
    id: scopedThreadKey(threadRef),
  });
  const { leaseLiveStatus, rowRef: leaseRowRef } = useSidebarRowSubscriptionLease(
    props.isHighlighted || props.isRouteActive,
  );
  const isRegeneratingTitle = thread.titleRegeneration != null;
  const rowRef = (row: HTMLElement | null) => {
    setDragNodeRef(row);
    return leaseRowRef(row);
  };
  const gitCwd = thread.worktreePath ?? props.project?.workspaceRoot ?? null;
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
  const checkoutThread = withoutRemovedCheckout(thread, visibleGitStatus, props.project);
  const projectIconFallbacks = props.projectIconFallbacks ?? [];
  const branchMismatch = resolveLocalCheckoutBranchMismatch({
    effectiveEnvMode: thread.worktreePath === null ? "local" : "worktree",
    activeWorktreePath: thread.worktreePath,
    activeThreadBranch: thread.branch,
    currentGitBranch: visibleGitStatus?.refName ?? null,
  });
  const modelInstanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const providerEntry = props.providerEntryByInstanceId.get(modelInstanceId) ?? null;
  const showInstanceBadge =
    providerEntry !== null &&
    shouldShowInstanceBadge(providerEntry, props.providerEntryByInstanceId.values());
  const selectedModel = providerEntry?.models.find(
    (model) => model.slug === thread.modelSelection.model,
  );
  const modelLabel = selectedModel
    ? getTriggerDisplayModelName(selectedModel, providerEntry?.driverKind)
    : thread.modelSelection.model;
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const terminalStatus = terminalStatusFromRunningIds(runningTerminalIds, messages);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const onFileDropThreads = props.onFileDropThreads;
  const fileDropHandlers = makeWorkspaceFileDropHandlers({
    setDragActive: (active) => setFileDragActive(setIsFileDragOver, active),
    addFiles: (files) => {
      onFileDropThreads(threadRef, files);
    },
    addFolders: () => {},
  });
  return (
    <li
      ref={props.scrollIntoView ? scrollHighlightedResultIntoView : undefined}
      role="presentation"
      className="list-none"
      {...fileDropHandlers}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              ref={rowRef}
              id={props.resultId}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={props.isHighlighted}
              aria-current={accessibility.current}
              aria-describedby={`${props.resultId}-pr`}
              aria-label={accessibility.label}
              {...dragListeners}
              onMouseMove={() => props.onHighlight(props.resultIndex)}
              // Focus stays in the search box, as for Enter. A focused result would lose focus as
              // the results close, and its recovery scrolls the list away from the opened thread.
              // dnd-kit ignores a prevented press, so the drag listener runs first.
              onPointerDown={(event) => {
                dragListeners?.onPointerDown?.(event);
                event.preventDefault();
              }}
              onClick={() => props.onSelect(props.thread)}
              onContextMenu={(event) => {
                event.preventDefault();
                props.onContextMenu(
                  threadRef,
                  { x: event.clientX, y: event.clientY },
                  contextMenuSourceOf(event),
                );
              }}
              className={cn(
                "group/sidebar-row flex min-h-9 w-full cursor-pointer items-center gap-(--sidebar-control-gap) rounded-md px-(--sidebar-row-content-inset) py-1 text-left text-sm outline-none",
                props.isHighlighted || props.isRouteActive
                  ? "bg-sidebar-row-active text-sidebar-foreground"
                  : "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                // Show the focus ring only for keyboard navigation; keep the forced-colors outline for active selection.
                props.isKeyboardHighlighted && "ring-2 ring-inset ring-ring",
                props.isHighlighted &&
                  "forced-colors:outline-solid forced-colors:outline-2 forced-colors:-outline-offset-2",
                isFileDragOver && "ring-1 ring-inset ring-primary/70",
                isFileDragOver && !props.isRouteActive && "bg-sidebar-row-hover",
              )}
            />
          }
        >
          {props.project ? (
            <ProjectFavicon
              project={props.project}
              fallbackProjects={projectIconFallbacks}
              className={cn(
                "size-4 shrink-0 transition-opacity",
                props.isSettled &&
                  !props.isRouteActive &&
                  !props.isHighlighted &&
                  "opacity-40 grayscale group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
              )}
            />
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                ref={isRegeneratingTitle ? observeVisibleAnimation : undefined}
                className={cn(
                  "min-w-0 flex-1 truncate",
                  searchResultCarried && "opacity-60",
                  props.isSettled ? "font-normal" : "font-medium",
                  isRegeneratingTitle
                    ? "relative text-muted-foreground"
                    : props.isSettled && !props.isHighlighted && !props.isRouteActive
                      ? "text-secondary-label/70 group-hover/sidebar-row:text-foreground"
                      : "text-foreground",
                )}
                dir={textDirection(thread.title)}
              >
                {thread.title}
                {isRegeneratingTitle ? (
                  <ActivityShimmerOverlay className="truncate">
                    {thread.title}
                  </ActivityShimmerOverlay>
                ) : null}
              </span>
              <span id={`${props.resultId}-pr`} className="contents">
                <ThreadSearchPullRequestNumber
                  thread={thread}
                  query={props.searchQuery}
                  enabled={leaseLiveStatus}
                  settled={props.isSettled}
                />
              </span>
              <span
                className={cn(
                  "min-w-8 shrink-0 text-right text-xs text-muted-foreground/55 tabular-nums",
                  searchResultCarried && "opacity-60",
                )}
              >
                <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
              </span>
            </span>
            {props.searchMatch ? (
              <ThreadSearchMatchExcerpt
                match={{
                  source: props.searchMatch.source,
                  snippet: props.searchMatch.snippet,
                  query: props.searchMatchQuery ?? props.searchQuery,
                }}
              />
            ) : null}
          </span>
        </TooltipTrigger>
        <SidebarThreadTooltip
          thread={checkoutThread}
          project={props.project}
          projectIconFallbacks={projectIconFallbacks}
          projectDisplayName={props.projectDisplayName}
          environmentLabel={props.environmentLabel}
          environmentMachine={props.environmentMachine}
          // bottega: Forward host availability into the search result hover card.
          environmentAvailability={props.environmentAvailability}
          providerEntry={providerEntry}
          providerEntryByInstanceId={props.providerEntryByInstanceId}
          showInstanceBadge={showInstanceBadge}
          modelInstanceId={modelInstanceId}
          modelLabel={modelLabel}
          branchMismatch={branchMismatch}
          terminalStatus={terminalStatus}
          terminalProcessCount={runningTerminalIds.length}
        />
      </Tooltip>
    </li>
  );
});
