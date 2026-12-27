/**
 * [INPUT]: Active thread identity plus MultiColumnCardHeaderMenuContext and GroupMemberContext.
 * [OUTPUT]: Multi-column thread header menu options (bottom-placed settle, no per-card snooze in groups) and group-aware action overrides.
 * [POS]: Bridges inherited ChatHeader and useThreadActionMenu with Bottega's multi-column card header rules.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext, useContext } from "react";

import type { BottegaThreadContextMenuOptions } from "~/bottega/menus/threadContextMenu";
import type { ThreadActionMenuId } from "~/components/threadActionMenu.logic";
import { GroupMemberContext } from "./GroupMemberContext";

export interface MultiColumnCardHeaderMenuState {
  readonly multiColumn: boolean;
}

export const MultiColumnCardHeaderMenuContext =
  createContext<MultiColumnCardHeaderMenuState | null>(null);

export interface ThreadActionMenuOverride {
  readonly menuOptions?: BottegaThreadContextMenuOptions | undefined;
  readonly onActionOverride?:
    | ((action: ThreadActionMenuId, threadRef: ScopedThreadRef) => boolean)
    | undefined;
}

export function useMultiColumnChatHeaderMenu(
  environmentId: EnvironmentId,
  threadId: ThreadId,
): ThreadActionMenuOverride | undefined {
  const cardMenuState = useContext(MultiColumnCardHeaderMenuContext);
  const groupMember = useContext(GroupMemberContext);
  const matchesGroupMember =
    groupMember !== null &&
    groupMember.thread.environmentId === environmentId &&
    groupMember.thread.id === threadId;

  if (matchesGroupMember) {
    return {
      menuOptions: { settleAtBottom: true, hideSnooze: true },
      onActionOverride: (action, ref) => {
        if (action === "settle") {
          groupMember.settleCardThread(ref);
          return true;
        }
        if (action === "unsettle") {
          groupMember.reopenCardThread(ref);
          return true;
        }
        if (action === "ungroup") {
          groupMember.removeCardThreadFromGroup(ref);
          return true;
        }
        return false;
      },
    };
  }

  if (cardMenuState?.multiColumn) {
    return {
      menuOptions: { settleAtBottom: true },
    };
  }

  return undefined;
}
