/**
 * [INPUT]: A resolved project group view model, thread actions, and project context menu handlers.
 * [OUTPUT]: TopTabProjectGroup rendering an icon-only project capsule, soft group tray, capped visible tabs, and +k overflow menu.
 * [POS]: Renders one project folder group inside TopTabBar when Project Folders mode is active.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isRemoteControlCarriedAvailability,
  type EnvironmentListIssue,
} from "@t3tools/client-runtime/bottega/environment-availability";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, PlusIcon } from "lucide-react";
import { memo, type MouseEvent as ReactMouseEvent } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import {
  environmentAvailabilityLabel,
  SidebarEnvironmentStatusDot,
} from "~/bottega/sidebar/SidebarEnvironmentStatusBadge";
import type { SidebarProviderEntry } from "~/components/sidebar/SidebarThreadRow";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { contextMenuPositionOf, contextMenuSourceOf } from "~/contextMenuSource";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { textDirection } from "~/textDirection";
import type { TopTabProjectGroupView } from "./topTabBar.logic";
import { TopTabAttentionDot, TopTabThreadItem, classifyThreadAttention } from "./TopTabThreadItem";

export interface TopTabProjectGroupProps {
  readonly entry: TopTabProjectGroupView<SidebarProjectSnapshot, EnvironmentThreadShell>;
  readonly routeRowThreadKey: string | null;
  readonly exactRouteThreadKey?: string | null;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectIconFallbacksByKey: ReadonlyMap<string, ReadonlyArray<EnvironmentProject>>;
  readonly projectDisplayNameByKey: ReadonlyMap<string, string>;
  readonly environmentLabelById: ReadonlyMap<EnvironmentId, string>;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly environmentAvailabilityById?:
    | ReadonlyMap<EnvironmentId, EnvironmentListIssue>
    | undefined;
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarProviderEntry>
  >;
  readonly serverConfigEnvironments: ReadonlySet<string>;
  readonly onToggleCollapse: (group: SidebarProjectSnapshot) => void;
  readonly onNewThreadInProject: (group: SidebarProjectSnapshot) => void;
  readonly onGroupContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  readonly onSelectThread: (threadRef: ScopedThreadRef) => void;
  readonly onSettleThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsettleThread: (threadRef: ScopedThreadRef) => void;
  readonly onUnsnoozeThread: (threadRef: ScopedThreadRef) => void;
}

export const TopTabProjectGroup = memo(function TopTabProjectGroup({
  entry,
  routeRowThreadKey,
  exactRouteThreadKey = null,
  projectByKey,
  projectIconFallbacksByKey,
  projectDisplayNameByKey,
  environmentLabelById,
  environmentMachineById,
  environmentAvailabilityById,
  providerEntriesByEnvironment,
  serverConfigEnvironments,
  onToggleCollapse,
  onNewThreadInProject,
  onGroupContextMenu,
  onSelectThread,
  onSettleThread,
  onUnsettleThread,
  onUnsnoozeThread,
}: TopTabProjectGroupProps) {
  const gt = useGT();
  const {
    group,
    collapsed,
    visibleThreads,
    hiddenThreads,
    hasActiveThread,
    groupSummary,
    hiddenSummary,
  } = entry;
  const showExpandedTray = !collapsed && (visibleThreads.length > 0 || hiddenThreads.length > 0);

  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    onGroupContextMenu(group, contextMenuPositionOf(event), contextMenuSourceOf(event));
  };

  return (
    <div
      data-top-tab-project-group={group.projectKey}
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "relative flex shrink-0 items-end gap-1.5",
        showExpandedTray
          ? "h-8.5 self-end rounded-t-lg bg-foreground/[0.04] px-2 dark:bg-foreground/[0.045]"
          : "h-full",
      )}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? gt`Expand ${{ project: group.displayName }} (${{ count: entry.allThreads.length }})`
                : gt`Collapse ${{ project: group.displayName }}`
            }
            data-top-tab-project-capsule={group.projectKey}
            onClick={() => onToggleCollapse(group)}
            onContextMenu={handleContextMenu}
            className={cn(
              "mb-1.5 inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md transition-colors [-webkit-app-region:no-drag] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              collapsed && groupSummary.totalCount > 0 ? "px-1.5" : "w-6",
              showExpandedTray
                ? "bg-background/90 text-foreground shadow-2xs ring-1 ring-border/75 hover:bg-background"
                : collapsed && hasActiveThread
                  ? "bg-background text-foreground shadow-2xs ring-1 ring-border/80"
                  : "bg-foreground/[0.06] text-foreground/85 hover:bg-foreground/[0.1] hover:text-foreground",
            )}
          />
        }
        label={
          collapsed
            ? gt`${{ project: group.displayName }} · ${{ count: entry.allThreads.length }} threads`
            : group.displayName
        }
        side="bottom"
      >
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="size-4 shrink-0"
        />
        {collapsed && groupSummary.totalCount > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-1">
            <TopTabAttentionDot kind={groupSummary.kind} />
            <span className="text-3xs font-medium tabular-nums text-muted-foreground">
              {groupSummary.totalCount}
            </span>
          </span>
        ) : null}
      </SharedTooltipTrigger>

      {visibleThreads.map((thread) => {
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        const key = scopedThreadKey(ref);
        const projectKey = `${thread.environmentId}:${thread.projectId}`;
        const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
        const providerEntries = providerEntriesByEnvironment.get(thread.environmentId);
        return (
          <TopTabThreadItem
            key={key}
            thread={thread}
            project={projectByKey.get(projectKey) ?? null}
            {...(projectIconFallbacks ? { projectIconFallbacks } : {})}
            projectDisplayName={projectDisplayNameByKey.get(projectKey) ?? null}
            environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
            environmentMachine={environmentMachineById.get(thread.environmentId) ?? "server"}
            environmentAvailability={environmentAvailabilityById?.get(thread.environmentId)}
            {...(providerEntries ? { providerEntryByInstanceId: providerEntries } : {})}
            variant="grouped"
            isActive={routeRowThreadKey === key}
            isRouteThread={exactRouteThreadKey === key}
            settlementSupported={serverConfigEnvironments.has(thread.environmentId)}
            onSelect={onSelectThread}
            onSettle={onSettleThread}
            onUnsettle={onUnsettleThread}
            onUnsnooze={onUnsnoozeThread}
          />
        );
      })}

      {!collapsed && hiddenThreads.length > 0 ? (
        <Menu>
          <SharedTooltipTrigger
            render={
              <MenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={gt`Show ${{ count: hiddenThreads.length }} more threads in ${{ project: group.displayName }}`}
                    data-top-tab-project-overflow={group.projectKey}
                    className="mb-1.5 inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-background/70 px-1.5 text-2xs font-medium tabular-nums text-muted-foreground ring-1 ring-border/65 transition-colors [-webkit-app-region:no-drag] hover:bg-background hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                }
              >
                <TopTabAttentionDot kind={hiddenSummary.kind} />
                <span>+{hiddenThreads.length}</span>
              </MenuTrigger>
            }
            label={gt`${{ count: hiddenThreads.length }} more in ${{ project: group.displayName }}`}
            side="bottom"
          />
          <MenuPopup align="start" side="bottom" sideOffset={6} className="w-64">
            {hiddenThreads.map((thread) => {
              const ref = scopeThreadRef(thread.environmentId, thread.id);
              const key = scopedThreadKey(ref);
              const availability = environmentAvailabilityById?.get(thread.environmentId);
              const attention = classifyThreadAttention(thread, availability);
              // bottega: A computer with its remote control off or paused dims and stays
              // silent in the overflow menu too: no status dot, and the attention dot of a
              // live state that cannot be true now.
              const remoteControlCarried = isRemoteControlCarriedAvailability(availability);
              const silentAttention =
                remoteControlCarried && (attention === "attention" || attention === "working")
                  ? null
                  : attention;
              // bottega: The dimmed overflow row keeps its reason in the tooltip and the
              // item's accessible name, as the sidebar row does.
              const remoteControlReason = isRemoteControlCarriedAvailability(availability)
                ? environmentAvailabilityLabel(availability, gt)
                : null;
              const item = (
                <MenuItem
                  key={key}
                  onClick={() => onSelectThread(ref)}
                  {...(remoteControlReason !== null
                    ? { "aria-label": `${thread.title}, ${remoteControlReason}` }
                    : {})}
                >
                  {silentAttention !== null ? <TopTabAttentionDot kind={silentAttention} /> : null}
                  {availability && !remoteControlCarried ? (
                    <SidebarEnvironmentStatusDot availability={availability} />
                  ) : null}
                  <span
                    className={cn("min-w-0 flex-1 truncate", remoteControlCarried && "opacity-60")}
                    dir={textDirection(thread.title)}
                  >
                    {thread.title}
                  </span>
                  {routeRowThreadKey === key ? (
                    <CheckIcon aria-hidden className="ms-auto size-3.5 shrink-0 text-primary" />
                  ) : null}
                </MenuItem>
              );
              return remoteControlReason !== null ? (
                <SharedTooltipTrigger key={key} render={item} label={remoteControlReason} />
              ) : (
                item
              );
            })}
            <MenuSeparator />
            <MenuItem onClick={() => onNewThreadInProject(group)}>
              <PlusIcon className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                <T>
                  New thread in <Var>{group.displayName}</Var>
                </T>
              </span>
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
    </div>
  );
});
