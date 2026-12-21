/**
 * [INPUT]: Projected MultiColumnSidebarGroup, live member shells, snooze presets, and whole-group action callbacks.
 * [OUTPUT]: SidebarMultiColumnGroupRow, SidebarMultiColumnGroupItem, and SidebarMultiColumnProjectFolders components.
 * [POS]: Renders integrated Multi-column × Thread groups rows inside Sidebar.tsx without tree sub-rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuSource,
  type EnvironmentId,
  type ProjectIconColor,
  type ScopedProjectRef,
  type ScopedThreadRef,
  type ThreadGroup,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  CheckIcon,
  CircleCheckIcon,
  ClockIcon,
  EllipsisIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  Undo2Icon,
  UngroupIcon,
} from "lucide-react";
import { useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";

import { requestCustomSnooze } from "~/components/customSnoozeDialogStore";
import { ThreadGroupIcon } from "~/components/ProjectFavicon";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  resolveThreadLastVisitedAt,
  threadGroupDestinations,
  type ThreadGroupDestination,
} from "~/components/Sidebar.logic";
import {
  pickSnoozePreset,
  resolveSnoozePresets,
  snoozeWakeLabel,
  type SnoozePreset,
} from "~/components/Sidebar.snooze";
import {
  SidebarProjectFolderHeader,
  sidebarFolderRowId,
} from "~/components/sidebar/SidebarProjectFolderHeader";
import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { openThreadGroupDialog } from "~/components/ThreadGroupDialog";
import { ThreadHoverCard, ThreadHoverCardPopup } from "~/components/ThreadHoverCard";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import type { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { groupIconColor, projectIconTintClassName } from "~/projectIconColors";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { readEnvironmentThreadGroupsEnabled, useThreadShell } from "~/state/entities";
import { readEnvironmentScope } from "~/state/session";
import { textDirection } from "~/textDirection";
import type { SidebarThreadSummary } from "~/types";
import { useUiStateStore } from "~/uiStateStore";

import {
  resolveMultiColumnGroupActionTargets,
  resolveMultiColumnGroupMemberState,
  type MultiColumnSidebarGroup,
  type MultiColumnSidebarProjection,
} from "./multiColumnSidebarGroups.logic";
import { SidebarDisclosureIcon } from "./SidebarRowIcons";

const MAX_HOVER_PREVIEW_MEMBERS = 12;

export interface SidebarMultiColumnGroupRowProps {
  readonly group: MultiColumnSidebarGroup;
  readonly variant?: "default" | "folder" | undefined;
  readonly navigationParent?: string | undefined;
  readonly routeThreadKey?: string | null | undefined;
  readonly jumpLabel?: string | null | undefined;
  readonly tint?: ProjectIconColor | undefined;
  readonly canEdit: boolean;
  readonly canSettle: boolean;
  readonly canPin: boolean;
  readonly canSnooze: boolean;
  readonly timestampFormat: TimestampFormat;
  readonly snoozeNow: string;
  readonly onOpenGroup: (anchorThread: EnvironmentThreadShell) => void;
  readonly onPin: () => void;
  readonly onSettle: () => void;
  readonly onSnooze: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  readonly onWake: () => void;
  readonly onEdit: (action: "rename" | "dissolve") => void;
  readonly newThreadDestinations: () => readonly ThreadGroupDestination[];
  readonly onNewThread: (projectRef: ScopedProjectRef) => void;
}

function MultiColumnGroupHoverMemberRow(props: {
  readonly member: EnvironmentThreadShell;
  readonly routeThreadKey: string | null;
  readonly snoozeNow: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const ref = scopeThreadRef(props.member.environmentId, props.member.id);
  const memberKey = scopedThreadKey(ref);
  const liveThread = useThreadShell(ref) ?? props.member;
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[memberKey]);
  const lastVisitedAt = resolveThreadLastVisitedAt(liveThread.lastVisitedAt, localLastVisitedAt);
  const state = resolveMultiColumnGroupMemberState(liveThread, props.snoozeNow);
  const isRouteMember = props.routeThreadKey === memberKey;

  const row = { ...liveThread, lastVisitedAt };
  const listStatus = resolveThreadListRowStatus(row);
  const unread = listStatus === "ready" && hasUnseenCompletion(row);
  const presentation =
    state === "active"
      ? resolveThreadStatusPresentation(gt, {
          status: listStatus,
          goal: liveThread.goal?.status === "active",
          woke: false,
          unread,
        })
      : null;
  const wakeLabel =
    state === "snoozed" && liveThread.snoozedUntil != null
      ? snoozeWakeLabel(liveThread.snoozedUntil, { now: props.snoozeNow }, m)
      : null;

  return (
    <div
      data-testid="sidebar-mc-group-hover-member"
      data-member-state={state}
      className="flex min-w-0 items-center gap-2"
    >
      {state === "settled" ? (
        <>
          <CircleCheckIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60" />
          <span className="sr-only">
            <T>Settled</T>
          </span>
        </>
      ) : state === "snoozed" ? (
        <>
          <ClockIcon aria-hidden className="size-3.5 shrink-0 text-info-foreground" />
          <span className="sr-only">
            <T>Snoozed</T>
          </span>
        </>
      ) : presentation ? (
        <>
          <TopStatusIcon
            icon={presentation.icon}
            className={cn(
              "size-3.5 shrink-0",
              presentation.icon === "waiting" ? "text-info-foreground" : presentation.className,
            )}
          />
          <span className="sr-only">{presentation.label}</span>
        </>
      ) : (
        <span aria-hidden className="flex size-3.5 shrink-0 items-center justify-center">
          <span className="size-1.5 rounded-full bg-muted-foreground/45" />
        </span>
      )}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          isRouteMember
            ? "font-medium text-foreground"
            : state === "settled"
              ? "text-muted-foreground/75"
              : "text-foreground/85",
        )}
        dir={textDirection(liveThread.title)}
      >
        {liveThread.title}
      </span>
      {wakeLabel ? (
        <span className="shrink-0 text-2xs tabular-nums text-info-foreground">{wakeLabel}</span>
      ) : presentation ? (
        <span className={cn("shrink-0 text-2xs font-medium", presentation.className)}>
          {presentation.label}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Quiet section heading rendered above Project folders when cross-project groups are
 * configured to appear in the top "Groups" section.
 */
function SidebarMultiColumnTopGroupsHeader(props: { readonly count: number }) {
  return (
    <li
      data-testid="sidebar-mc-top-groups-header"
      data-thread-selection-safe
      className="flex h-7 list-none items-center justify-between px-(--sidebar-row-content-inset) pt-1 text-xs font-medium text-sidebar-muted-foreground"
    >
      <span>
        <T>Groups</T>
      </span>
      <span className="font-normal tabular-nums">{props.count}</span>
    </li>
  );
}

export function SidebarMultiColumnGroupRow(props: SidebarMultiColumnGroupRowProps) {
  const gt = useGT();
  const m = useMessages();
  const { group: model } = props;
  const { group, members, section, id, isActive, pullRequestCount, wakeAt, headingStatus } = model;
  const pinned = section === "pinned";
  const snoozed = section === "snoozed";
  const settled = section === "settled";
  const pinnable = !settled && !snoozed;
  const environmentId = members[0]!.environmentId;

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [snoozeMenuOpen, setSnoozeMenuOpen] = useState(false);
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const [destinations, setDestinations] = useState<readonly ThreadGroupDestination[]>([]);

  const prepareMenu = () => {
    setDestinations(props.newThreadDestinations());
    if (!snoozed) {
      setPresets(resolveSnoozePresets(new Date(), props.timestampFormat, environmentId, m));
    }
  };
  const prepareSnoozeMenu = () => {
    setPresets(resolveSnoozePresets(new Date(), props.timestampFormat, environmentId, m));
  };

  const statusPresentation = headingStatus
    ? resolveThreadStatusPresentation(gt, { ...headingStatus, woke: false })
    : null;
  const wakeLabel = snoozed && wakeAt ? snoozeWakeLabel(wakeAt, { now: props.snoozeNow }, m) : null;

  const showUnpinQuick = pinned && props.canPin;
  const showSnoozeQuick = (pinned || section === "active") && props.canSnooze;
  const showWakeQuick = snoozed && props.canSettle;
  const showSettleQuick = props.canSettle;
  const quickActionCount =
    1 +
    (showUnpinQuick ? 1 : 0) +
    (showSnoozeQuick || showWakeQuick ? 1 : 0) +
    (showSettleQuick ? 1 : 0);

  const hoverPaddingClassName =
    quickActionCount >= 4
      ? "group-any-hover/mc-group-row:pe-24 group-has-[:focus-visible]/mc-group-row:pe-24"
      : quickActionCount === 3
        ? "group-any-hover/mc-group-row:pe-18 group-has-[:focus-visible]/mc-group-row:pe-18"
        : quickActionCount === 2
          ? "group-any-hover/mc-group-row:pe-13 group-has-[:focus-visible]/mc-group-row:pe-13"
          : "group-any-hover/mc-group-row:pe-8 group-has-[:focus-visible]/mc-group-row:pe-8";
  const openMenuPaddingClassName =
    quickActionCount >= 4
      ? "pe-24"
      : quickActionCount === 3
        ? "pe-18"
        : quickActionCount === 2
          ? "pe-13"
          : "pe-8";

  const anyMenuOpen = menuOpen || snoozeMenuOpen;
  const visiblePreviewMembers = members.slice(0, MAX_HOVER_PREVIEW_MEMBERS);
  const overflowMemberCount = Math.max(0, members.length - visiblePreviewMembers.length);

  const handleContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    if (!event.currentTarget.contains(event.target as Node)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setMenuPoint(
      event.clientX === 0 && event.clientY === 0
        ? { x: bounds.left, y: bounds.bottom }
        : { x: event.clientX, y: event.clientY },
    );
    prepareMenu();
    setMenuOpen(true);
  };

  return (
    <li
      data-multi-column-group={group.id}
      data-sidebar-section={section}
      data-testid="sidebar-mc-group-row"
      className={cn(
        "group/mc-group-row relative flex h-9 shrink-0 list-none items-center",
        props.tint &&
          cn(
            "isolate before:absolute before:inset-0 before:-z-10 before:rounded-md",
            projectIconTintClassName(props.tint),
          ),
      )}
      onContextMenu={handleContextMenu}
    >
      <Tooltip disabled={anyMenuOpen}>
        <TooltipTrigger
          render={
            <button
              type="button"
              data-sidebar-row={id}
              data-sidebar-parent={props.navigationParent}
              aria-current={isActive ? "page" : undefined}
              onClick={() => props.onOpenGroup(model.anchorThread)}
              className={cn(
                "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-(--sidebar-control-gap) rounded-md px-(--sidebar-row-content-inset) text-left text-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                props.variant === "folder" && "ps-(--sidebar-child-content-inset)",
                hoverPaddingClassName,
                anyMenuOpen && openMenuPaddingClassName,
                isActive
                  ? "bg-sidebar-row-active font-medium text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
                  : settled
                    ? "font-normal text-secondary-label group-any-hover/mc-group-row:bg-sidebar-row-hover group-any-hover/mc-group-row:text-sidebar-foreground"
                    : "font-medium text-sidebar-foreground/85 group-any-hover/mc-group-row:bg-sidebar-row-hover group-any-hover/mc-group-row:text-sidebar-foreground",
              )}
            />
          }
        >
          <ThreadGroupIcon
            icon={group.icon}
            className={cn("size-4 shrink-0", !group.icon && "text-icon-muted")}
          />
          <span className="min-w-0 flex-1 truncate" dir={textDirection(group.name)}>
            {group.name}
          </span>
          <span
            className={cn(
              "ml-auto flex shrink-0 items-center gap-1.5 not-any-pointer-coarse:group-any-hover/mc-group-row:sr-only not-any-pointer-coarse:group-has-[:focus-visible]/mc-group-row:sr-only",
              anyMenuOpen && "not-any-pointer-coarse:sr-only",
            )}
          >
            {wakeLabel ? (
              <span className="flex shrink-0 items-center gap-1 text-xs font-normal tabular-nums text-info-foreground">
                <ClockIcon aria-hidden className="size-3" />
                {wakeLabel}
              </span>
            ) : null}
            {pullRequestCount > 0 ? (
              <span className="flex shrink-0 items-center gap-0.5 text-xs font-normal tabular-nums text-secondary-label">
                <PullRequestGlyph.pullRequest aria-hidden className="size-3" />
                <span aria-hidden>{pullRequestCount}</span>
                <span className="sr-only">{gt`Pull requests: ${{ count: pullRequestCount }}`}</span>
              </span>
            ) : null}
            {props.jumpLabel && !anyMenuOpen ? (
              <Kbd aria-hidden data-jump-hint>
                {props.jumpLabel}
              </Kbd>
            ) : statusPresentation ? (
              <span className="flex min-w-3.5 justify-center">
                <TopStatusIcon
                  icon={statusPresentation.icon}
                  className={cn(
                    "size-3.5",
                    statusPresentation.icon === "waiting"
                      ? "text-info-foreground"
                      : statusPresentation.className,
                  )}
                />
                <span className="sr-only">{statusPresentation.label}</span>
              </span>
            ) : (
              <span className="min-w-3.5 text-center text-xs font-normal tabular-nums text-secondary-label">
                {members.length}
              </span>
            )}
          </span>
        </TooltipTrigger>
        <ThreadHoverCardPopup side="right" align="start" sideOffset={4} variant="glass-flat">
          <div data-testid="sidebar-mc-group-hover-card">
            <ThreadHoverCard
              title={group.name}
              footer={
                overflowMemberCount > 0 ? (
                  <div className="border-t border-border/60 pt-1.5 text-2xs text-muted-foreground">
                    {gt`+${{ count: overflowMemberCount }} more`}
                  </div>
                ) : null
              }
            >
              {visiblePreviewMembers.map((member) => (
                <MultiColumnGroupHoverMemberRow
                  key={scopedThreadKey(scopeThreadRef(member.environmentId, member.id))}
                  member={member}
                  routeThreadKey={props.routeThreadKey ?? null}
                  snoozeNow={props.snoozeNow}
                />
              ))}
            </ThreadHoverCard>
          </div>
        </ThreadHoverCardPopup>
      </Tooltip>

      <span
        className={cn(
          "pointer-events-none absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 group-any-hover/mc-group-row:pointer-events-auto group-any-hover/mc-group-row:opacity-100 group-has-[:focus-visible]/mc-group-row:pointer-events-auto group-has-[:focus-visible]/mc-group-row:opacity-100 any-pointer-coarse:pointer-events-auto any-pointer-coarse:opacity-100",
          anyMenuOpen && "pointer-events-auto opacity-100",
        )}
      >
        {showUnpinQuick ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  data-sidebar-action-for={id}
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Unpin group`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onPin();
                  }}
                />
              }
            >
              <PinOffIcon aria-hidden />
            </TooltipTrigger>
            <TooltipPopup>
              <T>Unpin group</T>
            </TooltipPopup>
          </Tooltip>
        ) : null}

        {showSnoozeQuick ? (
          <Menu
            open={snoozeMenuOpen}
            onOpenChange={(open) => {
              if (open) prepareSnoozeMenu();
              setSnoozeMenuOpen(open);
            }}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <MenuTrigger
                    render={
                      <Button
                        data-sidebar-action-for={id}
                        size="icon-micro"
                        variant="ghost-muted"
                        aria-label={gt`Snooze group`}
                        onClick={(event) => event.stopPropagation()}
                      />
                    }
                  />
                }
              >
                <ClockIcon aria-hidden />
              </TooltipTrigger>
              <TooltipPopup>
                <T>Snooze group</T>
              </TooltipPopup>
            </Tooltip>
            <MenuPopup side="bottom" align="start">
              {presets.map((preset) => (
                <MenuItem
                  key={preset.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    const choice = pickSnoozePreset(
                      presets,
                      preset.id,
                      props.timestampFormat,
                      environmentId,
                      m,
                    );
                    if (choice) props.onSnooze(choice);
                  }}
                >
                  {preset.label}
                  <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                </MenuItem>
              ))}
              {presets.length > 0 ? <MenuSeparator /> : null}
              <MenuItem
                onClick={async (event) => {
                  event.stopPropagation();
                  const choice = await requestCustomSnooze();
                  if (choice) props.onSnooze(choice);
                }}
              >
                <T>Custom…</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : showWakeQuick ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  data-sidebar-action-for={id}
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Wake group`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onWake();
                  }}
                />
              }
            >
              <AlarmClockOffIcon aria-hidden />
            </TooltipTrigger>
            <TooltipPopup>
              <T>Wake group</T>
            </TooltipPopup>
          </Tooltip>
        ) : null}

        {showSettleQuick ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  data-sidebar-action-for={id}
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={settled ? gt`Reopen group` : gt`Settle group`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onSettle();
                  }}
                />
              }
            >
              {settled ? <Undo2Icon aria-hidden /> : <CheckIcon aria-hidden />}
            </TooltipTrigger>
            <TooltipPopup>{settled ? <T>Reopen group</T> : <T>Settle group</T>}</TooltipPopup>
          </Tooltip>
        ) : null}

        <Menu
          open={menuOpen}
          onOpenChange={(open) => {
            if (open) {
              setMenuPoint(null);
              prepareMenu();
            }
            setMenuOpen(open);
          }}
        >
          <MenuTrigger
            render={
              <Button
                data-sidebar-action-for={id}
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Group actions for ${{ name: group.name }}`}
                onClick={(event) => event.stopPropagation()}
              />
            }
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup
            align={menuPoint ? "start" : "end"}
            {...(menuPoint
              ? {
                  sideOffset: 0,
                  anchor: {
                    getBoundingClientRect: () =>
                      DOMRect.fromRect({ x: menuPoint.x, y: menuPoint.y, width: 0, height: 0 }),
                  },
                }
              : {})}
          >
            {destinations.length > 1 ? (
              <MenuSub>
                <MenuSubTrigger>
                  <SquarePenIcon />
                  <T>New thread in group</T>
                </MenuSubTrigger>
                <MenuSubPopup>
                  {destinations.map(({ projectRef, projectLabel, environmentLabel }) => (
                    <MenuItem
                      key={`${projectRef.environmentId}:${projectRef.projectId}`}
                      onClick={() => props.onNewThread(projectRef)}
                    >
                      {projectLabel}
                      {environmentLabel ? (
                        <MenuItemDetail>{environmentLabel}</MenuItemDetail>
                      ) : null}
                    </MenuItem>
                  ))}
                </MenuSubPopup>
              </MenuSub>
            ) : (
              <MenuItem
                disabled={destinations.length === 0}
                onClick={() => {
                  const [destination] = destinations;
                  if (destination) props.onNewThread(destination.projectRef);
                }}
              >
                <SquarePenIcon />
                <T>New thread in group</T>
              </MenuItem>
            )}
            <MenuSeparator />
            {pinnable ? (
              <MenuItem disabled={!props.canPin} onClick={props.onPin}>
                {pinned ? <PinOffIcon /> : <PinIcon />}
                {pinned ? <T>Unpin group</T> : <T>Pin group</T>}
              </MenuItem>
            ) : null}
            <MenuItem disabled={!props.canSettle} onClick={props.onSettle}>
              {settled ? <Undo2Icon /> : <CircleCheckIcon />}
              {settled ? <T>Reopen group</T> : <T>Settle group</T>}
            </MenuItem>
            {snoozed ? (
              <MenuItem disabled={!props.canSettle} onClick={props.onWake}>
                <AlarmClockOffIcon />
                <T>Wake group</T>
              </MenuItem>
            ) : (
              <MenuSub>
                <MenuSubTrigger disabled={!props.canSnooze}>
                  <ClockIcon />
                  <T>Snooze group</T>
                </MenuSubTrigger>
                <MenuSubPopup>
                  {presets.map((preset) => (
                    <MenuItem
                      key={preset.id}
                      onClick={() => {
                        const choice = pickSnoozePreset(
                          presets,
                          preset.id,
                          props.timestampFormat,
                          environmentId,
                          m,
                        );
                        if (choice) props.onSnooze(choice);
                      }}
                    >
                      {preset.label}
                      <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                    </MenuItem>
                  ))}
                  {presets.length > 0 ? <MenuSeparator /> : null}
                  <MenuItem
                    onClick={async () => {
                      const choice = await requestCustomSnooze();
                      if (choice) props.onSnooze(choice);
                    }}
                  >
                    <T>Custom…</T>
                  </MenuItem>
                </MenuSubPopup>
              </MenuSub>
            )}
            <MenuSeparator />
            <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("rename")}>
              <PencilIcon />
              {isHidden("thread-group-appearance") ? <T>Rename group</T> : <T>Edit group</T>}
            </MenuItem>
            <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("dissolve")}>
              <UngroupIcon />
              <T>Ungroup threads</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </span>
    </li>
  );
}

export interface SidebarMultiColumnGroupRowBindings {
  readonly routeRowThreadKey: string | null;
  readonly showJumpHints: boolean;
  readonly jumpLabelByKey: ReadonlyMap<string, string>;
  readonly groupTintEnabled: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly pinnedThreadsByGroup: ReadonlyMap<string, readonly EnvironmentThreadShell[]>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  readonly timestampFormat: TimestampFormat;
  readonly snoozeNow: string;
  readonly isMobile: boolean;
  readonly setOpenMobile: (open: boolean) => void;
  readonly canOperateThreads: (
    threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
    triage?: boolean,
  ) => boolean;
  readonly checkThreadOperations: (
    threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
    triage?: boolean,
  ) => boolean;
  readonly navigateToThread: (ref: ScopedThreadRef) => unknown;
  readonly requestThreadGroupUnpinConfirmation: (
    name: string,
  ) => ReturnType<ReturnType<typeof useThreadActions>["requestThreadGroupUnpinConfirmation"]>;
  readonly attemptPin: (ref: ScopedThreadRef) => void;
  readonly attemptUnpin: (
    ref: ScopedThreadRef,
    confirmation?: ReturnType<
      ReturnType<typeof useThreadActions>["requestThreadGroupUnpinConfirmation"]
    >,
  ) => void;
  readonly attemptSettle: (
    ref: ScopedThreadRef,
    opts?: { coSettlingKeys?: ReadonlySet<string>; celebrate?: boolean },
  ) => void;
  readonly attemptUnsettle: (ref: ScopedThreadRef) => void;
  readonly snoozeThreads: (
    threads: readonly EnvironmentThreadShell[],
    choice: Pick<SnoozePreset, "snoozedUntil">,
  ) => Promise<void>;
  readonly attemptUnsnooze: (ref: ScopedThreadRef) => void;
  readonly handleNewThread: (
    projectRef: ScopedProjectRef,
    options?: { readonly group?: ThreadGroup },
  ) => unknown;
}

/**
 * Renders one single-row Multi-column group wired to Sidebar's whole-group actions.
 * Kept as a React component so Sidebar's React Compiler optimization never sees ref-reading
 * handlers invoked through a plain helper call during render.
 */
export function SidebarMultiColumnGroupItem(props: {
  readonly group: MultiColumnSidebarGroup;
  readonly bindings: SidebarMultiColumnGroupRowBindings;
  readonly variant?: "default" | "folder" | undefined;
  readonly navigationParent?: string | undefined;
}) {
  const { group: mcGroup, bindings } = props;
  const actionTargets = resolveMultiColumnGroupActionTargets(mcGroup, bindings.snoozeNow);
  const pinTargets =
    mcGroup.section === "pinned"
      ? (bindings.pinnedThreadsByGroup.get(mcGroup.group.id) ?? actionTargets.unpin)
      : actionTargets.pin;
  const settleTargets = mcGroup.section === "settled" ? mcGroup.members : actionTargets.settle;
  const allGroupMembers = bindings.threads.filter(
    (t) => t.group?.id === mcGroup.group.id && t.archivedAt === null,
  );
  return (
    <SidebarMultiColumnGroupRow
      group={mcGroup}
      variant={props.variant}
      navigationParent={props.navigationParent}
      routeThreadKey={bindings.routeRowThreadKey}
      jumpLabel={
        bindings.showJumpHints
          ? (bindings.jumpLabelByKey.get(mcGroup.anchorThreadKey) ?? null)
          : null
      }
      tint={bindings.groupTintEnabled ? groupIconColor(mcGroup.group.icon) : undefined}
      canEdit={allGroupMembers.length > 0 && bindings.canOperateThreads(allGroupMembers)}
      canSettle={settleTargets.length > 0 && bindings.canOperateThreads(settleTargets, true)}
      canPin={
        pinTargets.length > 0 &&
        pinTargets.every((member) => bindings.serverConfigs.has(member.environmentId)) &&
        bindings.canOperateThreads(pinTargets)
      }
      canSnooze={
        actionTargets.snooze.length > 0 &&
        bindings.canOperateThreads(actionTargets.snooze, true) &&
        actionTargets.snooze.every(
          (member) =>
            bindings.serverConfigs.has(member.environmentId) &&
            canSnooze(member, { now: bindings.snoozeNow }),
        )
      }
      timestampFormat={bindings.timestampFormat}
      snoozeNow={bindings.snoozeNow}
      onOpenGroup={(anchorThread) => {
        void bindings.navigateToThread(scopeThreadRef(anchorThread.environmentId, anchorThread.id));
      }}
      onPin={() => {
        if (!bindings.checkThreadOperations(pinTargets, undefined)) return;
        const refs = pinTargets.map((member) => scopeThreadRef(member.environmentId, member.id));
        if (mcGroup.section === "pinned") {
          const confirmation = bindings.requestThreadGroupUnpinConfirmation(mcGroup.group.name);
          for (const ref of refs) bindings.attemptUnpin(ref, confirmation);
        } else {
          for (const ref of refs.toReversed()) bindings.attemptPin(ref);
        }
      }}
      onSettle={() => {
        if (!bindings.checkThreadOperations(settleTargets, true)) return;
        if (mcGroup.section === "settled") {
          for (const member of settleTargets) {
            bindings.attemptUnsettle(scopeThreadRef(member.environmentId, member.id));
          }
        } else {
          const coSettlingKeys = new Set(
            mcGroup.members.map((member) =>
              scopedThreadKey(scopeThreadRef(member.environmentId, member.id)),
            ),
          );
          for (const [index, member] of settleTargets.entries()) {
            bindings.attemptSettle(scopeThreadRef(member.environmentId, member.id), {
              coSettlingKeys,
              celebrate: index === 0,
            });
          }
        }
      }}
      onSnooze={(choice) => void bindings.snoozeThreads(actionTargets.snooze, choice)}
      onWake={() => {
        if (!bindings.checkThreadOperations(actionTargets.wake, true)) return;
        for (const member of actionTargets.wake) {
          bindings.attemptUnsnooze(scopeThreadRef(member.environmentId, member.id));
        }
      }}
      newThreadDestinations={() =>
        threadGroupDestinations({
          members: allGroupMembers,
          projectLabel: (projectRef) => {
            const key = `${projectRef.environmentId}:${projectRef.projectId}` as const;
            const project = bindings.projectByKey.get(key);
            return project &&
              project.archivedAt == null &&
              bindings.connectedEnvironmentIds.includes(projectRef.environmentId) &&
              readEnvironmentThreadGroupsEnabled(projectRef.environmentId) &&
              readEnvironmentScope(projectRef.environmentId, AuthOrchestrationOperateScope)
              ? (bindings.projectDisplayNameByKey.get(key) ?? project.title)
              : null;
          },
          environmentLabel: (environmentId) =>
            bindings.environmentLabelById.get(environmentId) ?? null,
        })
      }
      onNewThread={(projectRef) => {
        if (bindings.isMobile) bindings.setOpenMobile(false);
        void bindings.handleNewThread(projectRef, { group: mcGroup.group });
      }}
      onEdit={(kind) => {
        if (bindings.checkThreadOperations(allGroupMembers, undefined)) {
          openThreadGroupDialog({
            kind,
            group: mcGroup.group,
            threads: allGroupMembers,
          });
        }
      }}
    />
  );
}

function SidebarMultiColumnFolderShowMoreRow(props: {
  readonly projectKey: string;
  readonly folderRow: string;
  readonly showMore: boolean;
  readonly hiddenCount: number;
  readonly folderRowsMultiline: boolean;
  readonly revealRowClassName: string;
  readonly onToggleShowAll: (projectKey: string) => void;
}) {
  const gt = useGT();
  return (
    <li className="list-none">
      <button
        type="button"
        data-sidebar-row={`${props.folderRow}:more`}
        data-sidebar-parent={props.folderRow}
        onClick={() => props.onToggleShowAll(props.projectKey)}
        className={cn(props.revealRowClassName, "ps-(--sidebar-child-content-inset)")}
      >
        <SidebarDisclosureIcon
          expanded={!props.showMore}
          variant={props.folderRowsMultiline ? "folder-multiline" : "folder"}
        />
        {props.showMore
          ? gt`${plural({ count: props.hiddenCount }, { one: part`Show ${{ count: props.hiddenCount }} more`, other: part`Show ${{ count: props.hiddenCount }} more` })}`
          : gt`Show less`}
      </button>
    </li>
  );
}

/**
 * Renders the top "Groups" section (when cross-project placement is `top-section`) and
 * Project folders containing unified single-row groups and ungrouped threads.
 */
export function SidebarMultiColumnProjectFolders(props: {
  readonly projection: MultiColumnSidebarProjection<SidebarProjectSnapshot>;
  readonly bindings: SidebarMultiColumnGroupRowBindings;
  readonly folderRowsMultiline: boolean;
  readonly revealRowClassName: string;
  readonly onToggleFolder: (group: SidebarProjectSnapshot) => void;
  readonly onNewThreadInFolder: (group: SidebarProjectSnapshot) => void;
  readonly onFolderContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  readonly onToggleFolderShowAll: (projectKey: string) => void;
  readonly renderThreadRow: (
    thread: EnvironmentThreadShell,
    section: "active",
    folderRow: string,
  ) => ReactNode;
}) {
  const { projection, bindings } = props;
  const nodes: ReactNode[] = [];
  if (projection.topSectionGroups.length > 0) {
    nodes.push(
      <SidebarMultiColumnTopGroupsHeader
        key="mc-top-groups-header"
        count={projection.topSectionGroups.length}
      />,
    );
    for (const topGroup of projection.topSectionGroups) {
      nodes.push(
        <SidebarMultiColumnGroupItem key={topGroup.id} group={topGroup} bindings={bindings} />,
      );
    }
  }
  for (const folder of projection.projectFolders ?? []) {
    const folderRow = sidebarFolderRowId(folder.group.projectKey);
    const showMore = !folder.collapsed && folder.hiddenEntries.length > 0;
    nodes.push(
      <SidebarProjectFolderHeader
        key={`project-folder:${folder.group.projectKey}`}
        group={folder.group}
        collapsed={folder.collapsed}
        hiddenThreads={folder.hiddenThreads}
        onToggle={props.onToggleFolder}
        onNewThread={props.onNewThreadInFolder}
        onContextMenu={props.onFolderContextMenu}
      />,
    );
    for (const entry of folder.entries) {
      if (entry.kind === "group") {
        nodes.push(
          <SidebarMultiColumnGroupItem
            key={entry.group.id}
            group={entry.group}
            bindings={bindings}
            variant="folder"
            navigationParent={folderRow}
          />,
        );
      } else {
        nodes.push(props.renderThreadRow(entry.thread, "active", folderRow));
      }
    }
    if (showMore || folder.canShowLess) {
      nodes.push(
        <SidebarMultiColumnFolderShowMoreRow
          key={`project-folder-more:${folder.group.projectKey}`}
          projectKey={folder.group.projectKey}
          folderRow={folderRow}
          showMore={showMore}
          hiddenCount={folder.hiddenEntries.length}
          folderRowsMultiline={props.folderRowsMultiline}
          revealRowClassName={props.revealRowClassName}
          onToggleShowAll={props.onToggleFolderShowAll}
        />,
      );
    }
  }
  return <>{nodes}</>;
}
