/**
 * [INPUT]: Base table identity, live thread shells, table creation thread metadata, and per-table chat pane state.
 * [OUTPUT]: Pure resolution for Base third-column thread lists, active/new-thread restoration, draft exclusion, and sidebar attention indicators.
 * [POS]: Shared domain logic for BaseChatPane, baseChatStore, Sidebar/TopTab draft filters, and pinned Base sidebar badges.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";

const BASE_TABLE_DRAFT_KEY_PREFIX = "base-table:";

export interface BaseTableIdentity {
  readonly tableName: string;
  readonly tableId?: string | undefined;
}

export interface StableBaseTableIdentity {
  readonly tableName: string;
  readonly tableId: string;
}

export interface BaseChatLaunchContext extends StableBaseTableIdentity {
  readonly onThreadCreated: (threadId: ThreadId) => void;
}

export function baseChatLaunchBootstrap(
  baseChat: BaseChatLaunchContext | undefined,
): { readonly baseTable: string; readonly baseTableId: string } | Record<never, never> {
  return baseChat ? { baseTable: baseChat.tableName, baseTableId: baseChat.tableId } : {};
}

export interface BaseTableChatState {
  readonly open: boolean;
  readonly mode: "auto" | "new" | "thread";
  readonly threadId: ThreadId | null;
  readonly explicitSettled?: boolean;
}

export const DEFAULT_BASE_TABLE_CHAT_STATE: BaseTableChatState = {
  open: false,
  mode: "auto",
  threadId: null,
};

export type BaseTableAttentionState = "attention" | "working" | null;

export type ResolvedBaseTableSelection =
  | { readonly kind: "new" }
  | { readonly kind: "thread"; readonly thread: EnvironmentThreadShell };

export interface ResolvedBaseTableThreads {
  readonly activeThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly settledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly selection: ResolvedBaseTableSelection;
}

/** Matches SQLite NOCASE and server SqlPolicy.nameKey by folding ASCII A-Z only (preserving whitespace). */
export function baseTableNameKey(tableName: string): string {
  return tableName.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export function baseTableScopeKey(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  identity: Pick<StableBaseTableIdentity, "tableId">,
): string {
  return JSON.stringify([environmentId, projectId, "id", identity.tableId]);
}

export function baseTableDraftLogicalKey(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  identity: Pick<StableBaseTableIdentity, "tableId">,
): string {
  return `${BASE_TABLE_DRAFT_KEY_PREFIX}${baseTableScopeKey(environmentId, projectId, identity)}`;
}

export function isBaseTableDraftLogicalKey(logicalProjectKey: string): boolean {
  return logicalProjectKey.startsWith(BASE_TABLE_DRAFT_KEY_PREFIX);
}

export function isBaseTableSideThread(
  thread: Pick<
    EnvironmentThreadShell,
    "environmentId" | "projectId" | "origin" | "archivedAt" | "deletedAt"
  >,
  environmentId: EnvironmentId,
  projectId: ProjectId,
  identity: BaseTableIdentity,
): boolean {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
  if (thread.environmentId !== environmentId || thread.projectId !== projectId) return false;
  if (thread.origin?.kind !== "app" || thread.origin.appId !== BOTTEGA_BASE_APP_ID) return false;
  const originTableId = thread.origin.baseTableId?.trim();
  if (originTableId) {
    const targetTableId = identity.tableId?.trim();
    return (
      targetTableId !== undefined && targetTableId.length > 0 && originTableId === targetTableId
    );
  }
  const originTable = thread.origin.baseTable;
  if (!originTable) return false;
  return baseTableNameKey(originTable) === baseTableNameKey(identity.tableName);
}

export function isThreadShellSettled(
  thread: Pick<EnvironmentThreadShell, "settledAt" | "settledOverride">,
): boolean {
  return thread.settledAt !== null || thread.settledOverride === "settled";
}

function compareByUpdatedDesc(
  left: Pick<EnvironmentThreadShell, "updatedAt" | "id">,
  right: Pick<EnvironmentThreadShell, "updatedAt" | "id">,
): number {
  return right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id);
}

export function resolveBaseTableThreads(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly tableId?: string | undefined;
  readonly createdByThreadId?: ThreadId | null | undefined;
  readonly shells: ReadonlyArray<EnvironmentThreadShell>;
  readonly state?: BaseTableChatState | undefined;
}): ResolvedBaseTableThreads {
  const { environmentId, projectId, tableName, tableId, createdByThreadId, shells } = input;
  const state = input.state ?? DEFAULT_BASE_TABLE_CHAT_STATE;
  const identity: BaseTableIdentity = { tableName, tableId };

  const baseSideThreads: EnvironmentThreadShell[] = [];
  let creatorThread: EnvironmentThreadShell | null = null;

  for (const shell of shells) {
    if (shell.archivedAt !== null || shell.deletedAt !== null) continue;
    if (shell.environmentId !== environmentId || shell.projectId !== projectId) continue;
    if (isBaseTableSideThread(shell, environmentId, projectId, identity)) {
      baseSideThreads.push(shell);
      continue;
    }
    if (
      createdByThreadId !== undefined &&
      createdByThreadId !== null &&
      shell.id === createdByThreadId
    ) {
      creatorThread = shell;
    }
  }

  baseSideThreads.sort(compareByUpdatedDesc);
  const allThreads = creatorThread ? [...baseSideThreads, creatorThread] : [...baseSideThreads];
  allThreads.sort(compareByUpdatedDesc);

  const activeThreads = allThreads.filter((thread) => !isThreadShellSettled(thread));
  const settledThreads = allThreads.filter((thread) => isThreadShellSettled(thread));

  const resolveAuto = (): ResolvedBaseTableSelection => {
    const newestActiveSide = baseSideThreads.find((thread) => !isThreadShellSettled(thread));
    if (newestActiveSide) return { kind: "thread", thread: newestActiveSide };
    if (creatorThread && !isThreadShellSettled(creatorThread)) {
      return { kind: "thread", thread: creatorThread };
    }
    return { kind: "new" };
  };

  let selection: ResolvedBaseTableSelection;
  if (state.mode === "new") {
    selection = { kind: "new" };
  } else if (state.mode === "thread" && state.threadId !== null) {
    const selected = allThreads.find((thread) => thread.id === state.threadId) ?? null;
    if (selected && (!isThreadShellSettled(selected) || state.explicitSettled === true)) {
      selection = { kind: "thread", thread: selected };
    } else {
      selection = resolveAuto();
    }
  } else {
    selection = resolveAuto();
  }

  return {
    activeThreads,
    settledThreads,
    selection,
  };
}

export function baseTableSideThreadAttention(
  threads: ReadonlyArray<
    Pick<EnvironmentThreadShell, "origin" | "archivedAt" | "deletedAt"> & ThreadListStatusInput
  >,
): BaseTableAttentionState {
  let working = false;
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    if (thread.origin?.kind !== "app" || thread.origin.appId !== BOTTEGA_BASE_APP_ID) continue;
    if (!thread.origin.baseTable && !thread.origin.baseTableId) continue;
    const status = resolveThreadListStatus(thread);
    if (
      status === "approval" ||
      status === "input" ||
      status === "action" ||
      status === "request"
    ) {
      return "attention";
    }
    if (status === "preparing" || status === "working") {
      working = true;
    }
  }
  return working ? "working" : null;
}
