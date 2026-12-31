/**
 * [INPUT]: Shared contract types, EnvironmentThreadShell, ThreadGroupDestination, and SnoozePreset definitions.
 * [OUTPUT]: Group actions, focused card state and checkout options shared by the shelf and Add menu.
 * [POS]: Contract module consumed by MultiColumnTopShelf, MultiColumnAddMenu, and MultiColumnWorkspaceShell.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadGroupDestination } from "@t3tools/client-runtime/state/thread-groups";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { TimestampFormat } from "@t3tools/contracts/settings";

import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";

export type MultiColumnGroupChipBucket = "attention" | "working" | "other";

export interface MultiColumnGroupCheckoutTarget {
  readonly key: string;
  readonly threadRef: ScopedThreadRef;
  readonly label: string;
  readonly sublabel?: string | undefined;
  readonly filesAvailable: boolean;
  readonly diffAvailable: boolean;
  readonly terminalAvailable: boolean;
}

export interface MultiColumnGroupArtifactEntryState {
  readonly visible: boolean;
  readonly minimized: boolean;
  readonly canReveal: boolean;
  readonly onFocus: () => void;
  readonly onRestore: () => void;
}

export interface MultiColumnGroupArtifactLookup {
  readonly getEntryState: (
    environmentId: EnvironmentId,
    artifactId: string,
  ) => MultiColumnGroupArtifactEntryState | null;
}

export interface MultiColumnGroupContext {
  readonly group: ThreadGroup;
  readonly members: readonly EnvironmentThreadShell[];
  /** Scoped thread keys currently visible on the multi-column canvas. */
  readonly visibleThreadKeys: ReadonlySet<string>;
  /** Scoped thread keys explicitly closed from the group workspace without settling (MRU first). */
  readonly closedMemberKeys?: readonly string[] | undefined;
  /** Group-wide canonical Open Artifact lookup for deduplicated Add menu badges and focus/restore. */
  readonly groupArtifacts?: MultiColumnGroupArtifactLookup | undefined;
  readonly focusedThreadRef: ScopedThreadRef;
  readonly collapsedCardCount?: number;
  readonly canEdit: boolean;
  readonly canPin: boolean;
  readonly canSettle: boolean;
  readonly isPinned: boolean;
  readonly isSettled: boolean;
  readonly isSnoozed: boolean;
  readonly timestampFormat: TimestampFormat;
  readonly snoozeNow: string;
  readonly checkoutTargets: readonly MultiColumnGroupCheckoutTarget[];
  readonly newThreadDestinations: () => readonly ThreadGroupDestination[];
  readonly onNewThread: (projectRef: ScopedProjectRef) => void;
  readonly onPinGroup: () => void;
  readonly onSettleGroup: () => void;
  readonly onSnoozeGroup: (choice: SnoozeChoice) => void;
  readonly onWakeGroup: () => void;
  readonly onEditGroup: (action: "rename" | "dissolve") => void;
  readonly onOpenGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onCloseGroupThread?: ((thread: EnvironmentThreadShell) => void) | undefined;
  readonly onSettleGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onReopenGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onRemoveGroupThread?: ((thread: EnvironmentThreadShell) => void) | undefined;
  readonly onAddFilesForThread: (ref: ScopedThreadRef) => void;
  readonly onAddDiffForThread: (ref: ScopedThreadRef) => void;
  readonly onAddTerminalForThread: (ref: ScopedThreadRef) => void;
}
