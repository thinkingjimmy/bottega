/**
 * [INPUT]: Group geometry, focus, shelf dock and conversation commands.
 * [OUTPUT]: The rendering context for a full conversation and its own tools.
 * [POS]: Shared between the group route and each independent chat column.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext } from "react";
import type { ThreadRightPanelState } from "~/rightPanelStore";
import type { MultiColumnCard } from "./multiColumnDeck.logic";
import type { MultiColumnGroupContext } from "./multiColumnGroupTypes";
import type { useGroupWorkspaceActions } from "./useGroupWorkspaceActions";

export interface GroupMember extends Omit<
  ReturnType<typeof useGroupWorkspaceActions>,
  "groupContext"
> {
  readonly groupContext: MultiColumnGroupContext;
  readonly thread: EnvironmentThreadShell;
  readonly columnId: string;
  readonly memberKeys: ReadonlySet<string>;
  readonly suppressedSurfaceIds: ReadonlySet<string>;
  readonly orderedColumnIds: readonly string[];
  readonly renderedColumnIds: readonly string[];
  readonly focusedColumnId: string;
  readonly ownsControls: boolean;
  readonly maximizedColumnId: string | null;
  readonly dock: HTMLDivElement | null;
  readonly layoutRevision: number;
  readonly focus: (id: string) => void;
  readonly toggleMaximizeColumn: (id: string) => void;
  readonly clearMaximize: () => void;
  readonly hideColumn: (id: string) => void;
  readonly closeColumn: (id: string) => void;
  readonly minimizeGroupCard: (threadRef: ScopedThreadRef, card: MultiColumnCard) => void;
  readonly closeGroupSurface: (threadRef: ScopedThreadRef, surfaceId: string) => boolean;
  readonly isVisibleDuplicateSurface: (threadRef: ScopedThreadRef, surfaceId: string) => boolean;
  readonly resolveSuppressedSurfaceIds: (
    memberKey: string,
    proposedPanel: ThreadRightPanelState,
  ) => ReadonlySet<string>;
}
export const GroupMemberContext = createContext<GroupMember | null>(null);
