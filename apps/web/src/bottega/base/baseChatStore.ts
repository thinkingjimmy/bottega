/**
 * [INPUT]: Base table keys, open/closed toggles, and thread selection commands.
 * [OUTPUT]: Persisted per-table third-column chat state surviving table switches and app restarts.
 * [POS]: Client UI store for Base's third-column conversation pane.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useComposerDraftStore, type DraftId } from "../../composerDraftStore";
import { seedDraftModelSelection } from "../../lib/seedDraftModelSelection";
import { resolveStorage } from "../../lib/storage";
import { newDraftId, newThreadId } from "../../lib/utils";
import { readThreadShell } from "../../state/entities";
import {
  baseTableDraftLogicalKey,
  DEFAULT_BASE_TABLE_CHAT_STATE,
  type BaseTableChatState,
  type StableBaseTableIdentity,
} from "./baseChatStore.logic";

const STORAGE_KEY = "bottega:base-chat:v1";
const MAX_STORED_TABLES = 200;

interface BaseChatStoreState {
  readonly byTable: Readonly<Record<string, BaseTableChatState>>;
  readonly selectionVersionByTable: Readonly<Record<string, number>>;
  readonly toggleOpen: (tableKey: string) => void;
  readonly selectNew: (tableKey: string) => void;
  readonly selectThread: (
    tableKey: string,
    threadId: ThreadId,
    options?: { readonly explicitSettled?: boolean },
  ) => void;
  readonly adoptLaunchedThread: (
    tableKey: string,
    threadId: ThreadId,
    expectedRevision: number,
  ) => boolean;
}

function trimEntries(
  record: Readonly<Record<string, BaseTableChatState>>,
): Record<string, BaseTableChatState> {
  const entries = Object.entries(record);
  if (entries.length <= MAX_STORED_TABLES) return { ...record };
  return Object.fromEntries(entries.slice(entries.length - MAX_STORED_TABLES));
}

function updateTable(
  record: Readonly<Record<string, BaseTableChatState>>,
  tableKey: string,
  updater: (current: BaseTableChatState) => BaseTableChatState,
): Record<string, BaseTableChatState> {
  const current = record[tableKey] ?? DEFAULT_BASE_TABLE_CHAT_STATE;
  const next = updater(current);
  // Move the updated table key to the end so trimming drops the oldest entries first.
  const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== tableKey));
  return trimEntries({ ...rest, [tableKey]: next });
}

export function provisionBaseTableDraft(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  identity: StableBaseTableIdentity,
): { readonly draftId: DraftId; readonly threadId: ThreadId } {
  const store = useComposerDraftStore.getState();
  const logicalKey = baseTableDraftLogicalKey(environmentId, projectId, identity);
  const existingDraftId = store.logicalProjectDraftThreadKeyByLogicalProjectKey[logicalKey];
  const existing = existingDraftId ? store.draftThreadsByThreadKey[existingDraftId] : undefined;
  if (
    existingDraftId &&
    existing &&
    existing.environmentId === environmentId &&
    existing.projectId === projectId &&
    readThreadShell(scopeThreadRef(existing.environmentId, existing.threadId)) === null
  ) {
    return { draftId: existingDraftId as DraftId, threadId: existing.threadId };
  }
  const draftId = newDraftId();
  const threadId = newThreadId();
  const projectRef = scopeProjectRef(environmentId, projectId);
  store.setLogicalProjectDraftThreadId(logicalKey, projectRef, draftId, {
    threadId,
    createdAt: new Date().toISOString(),
    envMode: "local",
    branch: null,
    worktreePath: null,
    workspaceExplicit: true,
  });
  seedDraftModelSelection(draftId, projectRef);
  return { draftId, threadId };
}

export const useBaseChatStore = create<BaseChatStoreState>()(
  persist(
    (set, get) => ({
      byTable: {},
      selectionVersionByTable: {},
      toggleOpen: (tableKey) =>
        set((state) => ({
          byTable: updateTable(state.byTable, tableKey, (current) => {
            const nextOpen = !current.open;
            return {
              ...current,
              open: nextOpen,
              // Reopening after closing drops an explicit settled pick so Option A restores active/new cleanly.
              ...(nextOpen && current.explicitSettled
                ? { mode: "auto", threadId: null, explicitSettled: false }
                : {}),
            };
          }),
        })),
      selectNew: (tableKey) =>
        set((state) => ({
          byTable: updateTable(state.byTable, tableKey, (current) => ({
            ...current,
            mode: "new",
            threadId: null,
            explicitSettled: false,
          })),
          selectionVersionByTable: {
            ...state.selectionVersionByTable,
            [tableKey]: (state.selectionVersionByTable[tableKey] ?? 0) + 1,
          },
        })),
      selectThread: (tableKey, threadId, options) =>
        set((state) => ({
          byTable: updateTable(state.byTable, tableKey, (current) => ({
            ...current,
            mode: "thread",
            threadId,
            explicitSettled: options?.explicitSettled === true,
          })),
          selectionVersionByTable: {
            ...state.selectionVersionByTable,
            [tableKey]: (state.selectionVersionByTable[tableKey] ?? 0) + 1,
          },
        })),
      adoptLaunchedThread: (tableKey, threadId, expectedRevision) => {
        if ((get().selectionVersionByTable[tableKey] ?? 0) !== expectedRevision) {
          return false;
        }
        set((state) => {
          if ((state.selectionVersionByTable[tableKey] ?? 0) !== expectedRevision) {
            return state;
          }
          return {
            byTable: updateTable(state.byTable, tableKey, (existing) => ({
              ...existing,
              mode: "thread",
              threadId,
              explicitSettled: false,
            })),
          };
        });
        return true;
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? undefined : window.localStorage),
      ),
      partialize: (state) => ({ byTable: state.byTable }),
    },
  ),
);
