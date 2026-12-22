/**
 * [INPUT]: Shared contract types, EnvironmentThreadShell, ThreadGroupDestination, and SnoozePreset definitions.
 * [OUTPUT]: Shared Track 2 <-> Track 3 interface contracts for Multi-column thread group integration.
 * [POS]: Contract module consumed by MultiColumnTopShelf, MultiColumnAddMenu, and MultiColumnWorkspaceShell.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedProjectRef, ScopedThreadRef, ThreadGroup } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";

import type { ThreadGroupDestination } from "~/components/Sidebar.logic";
import type { SnoozePreset } from "~/components/Sidebar.snooze";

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

export interface MultiColumnGroupContext {
  readonly group: ThreadGroup;
  readonly members: readonly EnvironmentThreadShell[];
  /** Scoped thread keys currently visible on the multi-column canvas (including main chat if visible). */
  readonly visibleThreadKeys: ReadonlySet<string>;
  readonly activeThreadRef: ScopedThreadRef;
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
  readonly onSnoozeGroup: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  readonly onWakeGroup: () => void;
  readonly onEditGroup: (action: "rename" | "dissolve") => void;
  readonly onOpenGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onSettleGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onReopenGroupThread: (thread: EnvironmentThreadShell) => void;
  readonly onAddFilesForThread: (ref: ScopedThreadRef) => void;
  readonly onAddDiffForThread: (ref: ScopedThreadRef) => void;
  readonly onAddTerminalForThread: (ref: ScopedThreadRef) => void;
}
