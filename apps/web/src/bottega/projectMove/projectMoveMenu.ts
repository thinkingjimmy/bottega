/**
 * [INPUT]: A sidebar/top-tab project group, environment label lookup, message resolver, and context menu selection ID.
 * [OUTPUT]: Context menu items and click handler for "Move to another computer" (supporting single-host and multi-computer source submenus while excluding scratch projects).
 * [POS]: Keeps project move menu wiring out of inherited Sidebar and TopTabBar files.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ContextMenuItem, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import type { SidebarProjectGroupMember, SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { readEnvironment } from "~/state/environments";

import {
  extractProjectMovedOutNotice,
  filterMovableProjects,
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
 * Opens the move dialog (or live progress view if a move is already running) for a chosen member.
 */
export function openProjectMoveForMember(
  member: Pick<
    SidebarProjectGroupMember,
    "environmentId" | "id" | "title" | "workspaceRoot" | "isScratch"
  >,
): void {
  if (member.isScratch) return;
  const activeMove =
    useProjectMoveStore.getState().activeMovesByKey[
      projectMoveScopeKey(member.environmentId, member.id)
    ];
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
