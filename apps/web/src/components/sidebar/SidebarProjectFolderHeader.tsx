/**
 * [INPUT]: A project group, its hidden threads, and sidebar action handlers.
 * [OUTPUT]: SidebarProjectFolderHeader and sidebarFolderRowId.
 * [POS]: Renders project folders and their actions in the grouped sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */
// bottega: Render desktop project installations under their matching folder.
import { ProjectFolderApps } from "~/bottega/apps/SidebarInstalledApps";
import { isElectron } from "~/env";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
// bottega: Use the same new-thread action as the sidebar header.
import { EllipsisIcon, PinIcon, SquarePenIcon as PlusIcon } from "~/bottega/icons";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { memo, useState, type MouseEvent as ReactMouseEvent } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { contextMenuPositionOf, contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

const PROJECT_DRAG_TYPE = "application/x-t3-project-folder";

const FOLDER_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const FOLDER_DOT_LABEL = {
  attention: msg({ context: "project folder status, read after its name" })`, needs you`,
  failed: msg({ context: "project folder status, read after its name" })`, failed`,
  unread: msg({ context: "project folder status, read after its name" })`, done`,
  working: msg({ context: "project folder status, read after its name" })`, working`,
} as const;

function folderSection(group: SidebarProjectSnapshot) {
  return group.archived ? "archived" : group.pinned ? "pinned" : "open";
}

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

/**
 * A project folder in the boring sidebar. Closed folders show a count and a status
 * dot; the dot stays whenever hidden threads need you, open or closed.
 * Row actions take their place on hover or keyboard focus.
 */
export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  collapsed: boolean;
  hiddenThreads: readonly EnvironmentThreadShell[];
  onDragProject?: ((key: string | null) => void) | undefined;
  draggedProject?: SidebarProjectSnapshot | undefined;
  onDropProject?: ((group: SidebarProjectSnapshot) => void) | undefined;
  onToggle: (group: SidebarProjectSnapshot) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, hiddenThreads } = props;
  const [dragOver, setDragOver] = useState(false);
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  const canDrop =
    props.onDragProject &&
    props.draggedProject &&
    props.draggedProject !== group &&
    folderSection(props.draggedProject) === folderSection(group);
  if (dragOver && !canDrop) setDragOver(false);
  const rowId = sidebarFolderRowId(group.projectKey);
  const handleContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    props.onContextMenu(group, contextMenuPositionOf(event), contextMenuSourceOf(event));
  };
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const hasHiddenThreads = hiddenThreads.length > 0;
  const dot = hasHiddenThreads
    ? resolveSidebarFolderDot(
        hiddenThreads.map((thread) => ({
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(
            thread.lastVisitedAt,
            localLastVisitedAtById[
              scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
            ],
          ),
        })),
      )
    : null;
  const header = (
    <li
      data-testid="sidebar-project-folder"
      className="group/project-folder relative mt-2 list-none first:mt-0"
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        data-project-folder={group.projectKey}
        aria-expanded={!collapsed}
        draggable={!!props.onDragProject}
        onDragStart={(event) => {
          event.dataTransfer.setData(PROJECT_DRAG_TYPE, "");
          event.dataTransfer.effectAllowed = "move";
          props.onDragProject?.(group.projectKey);
        }}
        onDragEnd={() => props.onDragProject?.(null)}
        onDragOver={(event) => {
          if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDragOver(true);
        }}
        onDragLeave={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          setDragOver(false);
        }}
        onDrop={(event) => {
          if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
          event.preventDefault();
          setDragOver(false);
          props.onDropProject?.(group);
        }}
        data-thread-move-over={dragOver ? "" : undefined}
        onClick={() => props.onToggle(group)}
        onContextMenu={handleContextMenu}
        // bottega: Leave room for the New thread button when the mouse reveals it.
        className="flex h-8 w-full cursor-pointer [&[draggable=true]]:cursor-grab items-center gap-(--sidebar-control-gap) rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none group-any-hover/project-folder:bg-sidebar-row-hover group-any-hover/project-folder:pe-8 group-has-[:focus-visible]/project-folder:pe-8 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:pe-24 data-thread-move-over:bg-sidebar-row-hover data-thread-move-over:ring-1 data-thread-move-over:ring-inset data-thread-move-over:ring-primary/70"
      >
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="pointer-events-none size-4 shrink-0"
        />
        <SharedTooltipTrigger
          render={
            <span
              ref={(name) => {
                if (name === null) return;
                return observeResize(name, () =>
                  setCutOffName(name.scrollWidth > name.clientWidth ? group.displayName : null),
                );
              }}
              className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90"
              dir={textDirection(group.displayName)}
            />
          }
          label={group.displayName}
          align="start"
          disabled={cutOffName !== group.displayName}
        >
          {group.displayName}
        </SharedTooltipTrigger>
        {group.pinned ? (
          <PinIcon
            aria-label={gt`Pinned`}
            role="img"
            className="size-3 shrink-0 text-sidebar-muted-foreground"
          />
        ) : null}
        {collapsed && hiddenThreads.length > 0 ? (
          <span className="flex shrink-0 items-center gap-2.5 group-any-hover/project-folder:sr-only group-has-[:focus-visible]/project-folder:sr-only pointer-coarse:sr-only">
            {dot ? (
              <span className={cn("size-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[dot])}>
                <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
              </span>
            ) : null}
            <span className="text-xs tabular-nums text-sidebar-muted-foreground">
              {hiddenThreads.length}
            </span>
          </span>
        ) : null}
      </button>
      <span className="pointer-events-none absolute inset-y-0 end-1 flex items-center gap-0.5 opacity-0 group-any-hover/project-folder:pointer-events-auto group-any-hover/project-folder:opacity-100 group-has-[:focus-visible]/project-folder:pointer-events-auto group-has-[:focus-visible]/project-folder:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:end-2.5 pointer-coarse:gap-5 pointer-coarse:opacity-100">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                className="hidden pointer-coarse:inline-flex"
                aria-label={gt`More actions for ${{ label: group.displayName }}`}
                aria-haspopup="menu"
                onClick={handleContextMenu}
              />
            }
          >
            <EllipsisIcon aria-hidden />
          </TooltipTrigger>
          <TooltipPopup side="top">
            <T>More</T>
          </TooltipPopup>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                data-sidebar-action-for={rowId}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`New thread in ${{ project: group.displayName }}`}
                onClick={() => props.onNewThread(group)}
              />
            }
          >
            <PlusIcon aria-hidden />
          </TooltipTrigger>
          <TooltipPopup>
            <T>
              New thread in <Var>{group.displayName}</Var>
            </T>
          </TooltipPopup>
        </Tooltip>
      </span>
    </li>
  );
  // bottega: Both the grouped and multi-column sidebar use this folder header.
  return isElectron && !collapsed ? (
    <>
      {header}
      <ProjectFolderApps group={group} />
    </>
  ) : (
    header
  );
});
