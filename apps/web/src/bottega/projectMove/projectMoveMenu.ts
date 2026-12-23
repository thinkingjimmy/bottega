/**
 * [INPUT]: A sidebar/top-tab project group, environment label lookup, message resolver, context menu events, and selection IDs.
 * [OUTPUT]: Shared project-scope menu dispatcher, context menu item builder, action handler, and ProjectMovedOutError handler.
 * [POS]: Keeps project move menu wiring out of inherited Sidebar, SidebarProjectScopeMenu, and TopTabBar files.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";

import { contextMenuPositionOf, contextMenuSourceOf } from "~/contextMenuSource";
import type { MessageResolver } from "~/i18n/messages";
import type { SidebarProjectGroupMember, SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { readEnvironment } from "~/state/environments";

import {
  extractProjectMovedOutNotice,
  filterMovableProjects,
  isMoveInRecovery,
  projectMoveScopeKey,
} from "./projectMove.logic";
import {
  openProjectMoveDialog,
  openProjectMovedOutFolderDialog,
  useProjectMoveStore,
} from "./projectMoveStore";

const PROJECT_MOVE_MENU_ACTION_ID = "move-to-computer";
const PROJECT_MOVE_MEMBER_PREFIX = "move-to-computer:";

function memberActionId(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${PROJECT_MOVE_MEMBER_PREFIX}${environmentId}:${projectId}`;
}

export function resolveMemberEnvironmentLabel(
  member: Pick<SidebarProjectGroupMember, "environmentId" | "environmentLabel">,
  environmentLabelById?: ReadonlyMap<EnvironmentId, string> | undefined,
): string {
  return (
    environmentLabelById?.get(member.environmentId) ??
    member.environmentLabel ??
    readEnvironment(member.environmentId)?.label ??
    member.environmentId
  );
}

/**
 * Shared right-click / context-menu key dispatcher for SidebarProjectScopeMenu and
 * TopTabProjectScopeMenu so inherited scope menus stay thin.
 */
export function dispatchProjectScopeContextMenu(input: {
  readonly event: ReactMouseEvent<HTMLElement> | ReactKeyboardEvent<HTMLInputElement>;
  readonly group: SidebarProjectSnapshot;
  readonly onProjectContextMenu?:
    | ((
        group: SidebarProjectSnapshot,
        position: { x: number; y: number },
        source: ContextMenuSource,
      ) => void)
    | undefined;
  readonly onFallbackSettings: () => void;
  readonly onBeforeOpenMenu: () => void;
}): void {
  if (!input.onProjectContextMenu) {
    input.onFallbackSettings();
    return;
  }
  input.event.preventDefault();
  input.event.stopPropagation();
  input.onBeforeOpenMenu();
  const bounds = input.event.currentTarget.getBoundingClientRect();
  const position =
    "clientX" in input.event
      ? contextMenuPositionOf(input.event)
      : { x: bounds.right, y: bounds.bottom };
  const source: ContextMenuSource =
    "clientX" in input.event ? contextMenuSourceOf(input.event) : "keyboard";
  input.onProjectContextMenu(input.group, position, source);
}

/**
 * Builds the "Move to another computer" context menu item(s) for a project group.
 * - Excludes scratch ("No project / Personal") entries completely.
 * - Single-computer projects get one direct menu item.
 * - Multi-computer repository groups get a submenu that explicitly names source computer + path first.
 */
export function buildProjectMoveContextMenuItems(input: {
  readonly group: Pick<SidebarProjectSnapshot, "memberProjects" | "displayName">;
  readonly resolve: MessageResolver;
  readonly environmentLabelById?: ReadonlyMap<EnvironmentId, string> | undefined;
  readonly separatorBefore?: boolean | undefined;
}): ReadonlyArray<ContextMenuItem<string>> {
  const movableMembers = filterMovableProjects(input.group.memberProjects);
  if (movableMembers.length === 0) return [];

  const label = input.resolve(msg("Move to another computer"));
  const separatorBefore = input.separatorBefore ?? true;

  if (movableMembers.length === 1) {
    return [
      {
        id: PROJECT_MOVE_MENU_ACTION_ID,
        label,
        icon: "monitor-up",
        separatorBefore,
      },
    ];
  }

  return [
    {
      id: PROJECT_MOVE_MENU_ACTION_ID,
      label,
      icon: "monitor-up",
      separatorBefore,
      children: [
        {
          id: `${PROJECT_MOVE_MEMBER_PREFIX}header`,
          label: input.resolve(msg("Choose which computer to move from")),
          header: true,
          disabled: true,
        },
        ...movableMembers.map((member) => {
          const envLabel = resolveMemberEnvironmentLabel(member, input.environmentLabelById);
          return {
            id: memberActionId(member.environmentId, member.id),
            label: `${envLabel} · ${member.title}`,
            detail: member.workspaceRoot,
          };
        }),
      ],
    },
  ];
}

/**
 * Opens the move dialog (or live progress view / non-blocking recovery toast if a move is active).
 */
export function openProjectMoveForMember(
  member: Pick<
    SidebarProjectGroupMember,
    "environmentId" | "id" | "title" | "workspaceRoot" | "isScratch"
  >,
): void {
  if (member.isScratch) return;
  const scopeKey = projectMoveScopeKey(member.environmentId, member.id);
  const activeMove = useProjectMoveStore.getState().activeMovesByKey[scopeKey];
  if (activeMove && isMoveInRecovery(activeMove)) {
    useProjectMoveStore.getState().reopenRecoveryToast(scopeKey);
    return;
  }
  openProjectMoveDialog({
    sourceEnvironmentId: member.environmentId,
    projectId: member.id,
    projectTitle: member.title,
    workspaceRoot: member.workspaceRoot,
    initialMode: activeMove ? "progress" : "confirm",
  });
}

/**
 * Handles a context menu click returned by `api.contextMenu.show`.
 * Returns `true` when the action belonged to project move.
 */
export function handleProjectMoveContextMenuAction(
  actionId: string | null | undefined,
  group: Pick<SidebarProjectSnapshot, "memberProjects">,
): boolean {
  if (!actionId) return false;
  const movableMembers = filterMovableProjects(group.memberProjects);
  if (actionId === PROJECT_MOVE_MENU_ACTION_ID) {
    const first = movableMembers[0];
    if (first) openProjectMoveForMember(first);
    return true;
  }
  if (!actionId.startsWith(PROJECT_MOVE_MEMBER_PREFIX)) return false;

  const matched = movableMembers.find(
    (member) => memberActionId(member.environmentId, member.id) === actionId,
  );
  if (matched) {
    openProjectMoveForMember(matched);
  }
  return true;
}

/**
 * Checks whether a project-creation failure is `ProjectMovedOutError`; if so, opens
 * the anti-dual-write redirect dialog instead of showing a generic error toast.
 */
export function handleProjectMovedOutError(
  error: unknown,
  sourceEnvironmentId: EnvironmentId,
  sourceLabel?: string | undefined,
): boolean {
  const notice = extractProjectMovedOutNotice(error);
  if (notice === null) return false;
  openProjectMovedOutFolderDialog({
    sourceEnvironmentId,
    sourceLabel: sourceLabel ?? readEnvironment(sourceEnvironmentId)?.label ?? sourceEnvironmentId,
    notice,
  });
  return true;
}
