/**
 * [INPUT]: Synthetic thread shells, table creation metadata, per-table chat states, and real draft/chat stores.
 * [OUTPUT]: Unit coverage for Base third-column thread resolution, rename/name-reuse isolation, draft preservation through switches and launch failures, late-launch state guards, and sidebar attention aggregation.
 * [POS]: Fast zero-mock unit tests for Base's third-column domain logic and store invariants.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { AppId, BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";
import { restoreFailedDraftThread, useComposerDraftStore } from "~/composerDraftStore";
import { provisionBaseTableDraft, useBaseChatStore } from "./baseChatStore";
import {
  baseTableNameKey,
  baseTableScopeKey,
  baseTableSideThreadAttention,
  isBaseTableSideThread,
  resolveBaseTableThreads,
} from "./baseChatStore.logic";

const environmentId = EnvironmentId.make("env-1");
const projectId = ProjectId.make("proj-1");
const otherProjectId = ProjectId.make("proj-2");

function makeShell(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId,
    id: ThreadId.make(id),
    projectId,
    title: id,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    pendingBackgroundTasks: [],
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    updatedAt: "2026-12-16T10:00:00.000Z",
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: ThreadId.make(id),
    },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

describe("resolveBaseTableThreads", () => {
  it("adopts an active creator thread in the same project, skips moved creators, and falls back to new when settled", () => {
    const creator = makeShell("thread-creator", {
      updatedAt: "2026-12-16T09:00:00.000Z",
    });

    const activeResult = resolveBaseTableThreads({
      environmentId,
      projectId,
      tableName: "Ledger",
      tableId: "tbl-ledger",
      createdByThreadId: creator.id,
      shells: [creator],
    });
    expect(activeResult.selection).toEqual({ kind: "thread", thread: creator });
    expect(activeResult.activeThreads.map((t) => t.id)).toEqual([creator.id]);

    // A creator thread moved to another project must not be adopted by the original table.
    const movedCreator = makeShell("thread-creator", {
      projectId: otherProjectId,
      updatedAt: "2026-12-16T09:00:00.000Z",
    });
    const movedResult = resolveBaseTableThreads({
      environmentId,
      projectId,
      tableName: "Ledger",
      tableId: "tbl-ledger",
      createdByThreadId: movedCreator.id,
      shells: [movedCreator],
    });
    expect(movedResult.selection).toEqual({ kind: "new" });
    expect(movedResult.activeThreads).toEqual([]);

    const settledCreator = makeShell("thread-creator", {
      updatedAt: "2026-12-16T09:00:00.000Z",
      settledAt: "2026-12-16T09:30:00.000Z",
      settledOverride: "settled",
    });
    const settledResult = resolveBaseTableThreads({
      environmentId,
      projectId,
      tableName: "Ledger",
      tableId: "tbl-ledger",
      createdByThreadId: settledCreator.id,
      shells: [settledCreator],
    });
    expect(settledResult.selection).toEqual({ kind: "new" });
    expect(settledResult.activeThreads).toEqual([]);
    expect(settledResult.settledThreads.map((t) => t.id)).toEqual([settledCreator.id]);
  });

  it("prefers the newest active Base-scoped thread, follows renames via tableId, isolates reused names, and uses ASCII-only fallback keys", () => {
    const creator = makeShell("thread-creator", { updatedAt: "2026-12-16T12:00:00.000Z" });
    const olderSide = makeShell("thread-side-old", {
      updatedAt: "2026-12-16T10:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "entries",
        baseTableId: "tbl-ledger",
      },
    });
    const newerSide = makeShell("thread-side-new", {
      updatedAt: "2026-12-16T11:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-ledger",
      },
    });
    const otherTable = makeShell("thread-other-table", {
      updatedAt: "2026-12-16T13:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-different",
      },
    });
    const otherProject = makeShell("thread-other-project", {
      projectId: otherProjectId,
      updatedAt: "2026-12-16T14:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-ledger",
      },
    });

    // Renamed table ("Expenses") keeps history via stable tableId; another table reusing "Ledger" does not.
    const renamed = resolveBaseTableThreads({
      environmentId,
      projectId,
      tableName: "Expenses",
      tableId: "tbl-ledger",
      createdByThreadId: creator.id,
      shells: [creator, olderSide, newerSide, otherTable, otherProject],
    });
    expect(renamed.selection).toEqual({ kind: "thread", thread: newerSide });
    expect(renamed.activeThreads.map((t) => t.id)).toEqual([
      creator.id,
      newerSide.id,
      olderSide.id,
    ]);

    const reusedName = resolveBaseTableThreads({
      environmentId,
      projectId,
      tableName: "Ledger",
      tableId: "tbl-brand-new",
      shells: [olderSide, newerSide],
    });
    expect(reusedName.activeThreads).toEqual([]);
    expect(reusedName.selection).toEqual({ kind: "new" });

    // SQLite NOCASE folds ASCII A-Z only and preserves whitespace, so distinct names do not collide.
    expect(baseTableNameKey("Ledger")).toBe(baseTableNameKey("ledger"));
    expect(baseTableNameKey("Ledger")).not.toBe(baseTableNameKey("Ledger "));
    expect(baseTableNameKey("Ä")).not.toBe(baseTableNameKey("ä"));
    const upperUmlaut = makeShell("thread-umlaut-upper", {
      origin: { kind: "app", appId: AppId.make(BOTTEGA_BASE_APP_ID), baseTable: "Ä" },
    });
    expect(isBaseTableSideThread(upperUmlaut, environmentId, projectId, { tableName: "ä" })).toBe(
      false,
    );
    expect(isBaseTableSideThread(upperUmlaut, environmentId, projectId, { tableName: "Ä" })).toBe(
      true,
    );
  });

  it("respects explicit new/settled picks and falls back once a non-explicit thread settles", () => {
    const sideActive = makeShell("thread-active", {
      updatedAt: "2026-12-16T11:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-ledger",
      },
    });
    const sideSettled = makeShell("thread-settled", {
      updatedAt: "2026-12-16T10:00:00.000Z",
      settledAt: "2026-12-16T10:30:00.000Z",
      settledOverride: "settled",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-ledger",
      },
    });

    expect(
      resolveBaseTableThreads({
        environmentId,
        projectId,
        tableName: "Ledger",
        tableId: "tbl-ledger",
        shells: [sideActive, sideSettled],
        state: { open: true, mode: "new", threadId: null },
      }).selection,
    ).toEqual({ kind: "new" });

    expect(
      resolveBaseTableThreads({
        environmentId,
        projectId,
        tableName: "Ledger",
        tableId: "tbl-ledger",
        shells: [sideActive, sideSettled],
        state: { open: true, mode: "thread", threadId: sideSettled.id, explicitSettled: true },
      }).selection,
    ).toEqual({ kind: "thread", thread: sideSettled });

    expect(
      resolveBaseTableThreads({
        environmentId,
        projectId,
        tableName: "Ledger",
        tableId: "tbl-ledger",
        shells: [sideSettled],
        state: { open: true, mode: "thread", threadId: sideSettled.id, explicitSettled: false },
      }).selection,
    ).toEqual({ kind: "new" });
  });
});

describe("Base draft reuse and late-launch store behavior", () => {
  it("reuses unsent drafts across conversation switches and preserves pending drafts across launch failures", () => {
    const initialDraftState = useComposerDraftStore.getState();
    const initialChatState = useBaseChatStore.getState();
    try {
      useComposerDraftStore.setState({
        draftsByThreadKey: {},
        draftThreadsByThreadKey: {},
        logicalProjectDraftThreadKeyByLogicalProjectKey: {},
      });
      useBaseChatStore.setState({ byTable: {}, selectionVersionByTable: {} });

      const identity = { tableName: "Ledger", tableId: "tbl-ledger" };
      const first = provisionBaseTableDraft(environmentId, projectId, identity);
      useComposerDraftStore.getState().setPrompt(first.draftId, "Draft message to keep");

      // Switching to New thread again reuses the existing draft with its unsent prompt intact.
      const reused = provisionBaseTableDraft(environmentId, projectId, identity);
      expect(reused).toEqual(first);
      expect(useComposerDraftStore.getState().getComposerDraft(reused.draftId)?.prompt).toBe(
        "Draft message to keep",
      );

      // While a launch is in flight (promotedTo set), provisioning keeps the pending draft mapped so
      // a failed launch restores it cleanly for retry instead of orphaning it.
      useComposerDraftStore.getState().markDraftThreadPromoting(first.draftId);
      expect(provisionBaseTableDraft(environmentId, projectId, identity)).toEqual(first);
      const promoted = useComposerDraftStore.getState().draftThreadsByThreadKey[first.draftId]!;
      restoreFailedDraftThread(first.draftId, promoted, first.threadId);
      expect(provisionBaseTableDraft(environmentId, projectId, identity)).toEqual(first);
      expect(useComposerDraftStore.getState().getComposerDraft(first.draftId)?.prompt).toBe(
        "Draft message to keep",
      );

      // A late launch response preserves closed state and ignores stale responses after any manual switch
      // (either to another existing thread or back to New thread after the shell arrived early).
      const tableKey = baseTableScopeKey(environmentId, projectId, identity);
      useBaseChatStore.getState().toggleOpen(tableKey); // open: true
      useBaseChatStore.getState().selectNew(tableKey);
      const revBeforeClose = useBaseChatStore.getState().selectionVersionByTable[tableKey] ?? 0;
      useBaseChatStore.getState().toggleOpen(tableKey); // user closes pane while send is in flight
      expect(
        useBaseChatStore
          .getState()
          .adoptLaunchedThread(tableKey, ThreadId.make("thread-launched"), revBeforeClose),
      ).toBe(true);
      expect(useBaseChatStore.getState().byTable[tableKey]).toMatchObject({
        open: false,
        mode: "thread",
        threadId: ThreadId.make("thread-launched"),
      });

      const revBeforeSwitch = useBaseChatStore.getState().selectionVersionByTable[tableKey] ?? 0;
      const otherThread = ThreadId.make("thread-existing");
      useBaseChatStore.getState().selectThread(tableKey, otherThread);
      expect(
        useBaseChatStore
          .getState()
          .adoptLaunchedThread(tableKey, ThreadId.make("thread-late"), revBeforeSwitch),
      ).toBe(false);
      expect(useBaseChatStore.getState().byTable[tableKey]?.threadId).toBe(otherThread);

      // Shell arrives before launch response and user clicks New thread: late response must not override New thread.
      const revBeforeNew = useBaseChatStore.getState().selectionVersionByTable[tableKey] ?? 0;
      useBaseChatStore.getState().selectNew(tableKey);
      expect(
        useBaseChatStore
          .getState()
          .adoptLaunchedThread(tableKey, ThreadId.make("thread-shell-first"), revBeforeNew),
      ).toBe(false);
      expect(useBaseChatStore.getState().byTable[tableKey]).toMatchObject({
        mode: "new",
        threadId: null,
      });
    } finally {
      useComposerDraftStore.setState(initialDraftState, true);
      useBaseChatStore.setState(initialChatState, true);
    }
  });
});

describe("baseTableSideThreadAttention", () => {
  it("prioritizes pending requests over working runs and ignores non-Base threads", () => {
    const baseOrigin = {
      kind: "app" as const,
      appId: AppId.make(BOTTEGA_BASE_APP_ID),
      baseTable: "Ledger",
      baseTableId: "tbl-ledger",
    };
    const runningRuntime = {
      status: "running",
      activeRunId: null,
      providerInstanceId: null,
      providerName: null,
      lastError: null,
    } as unknown as EnvironmentThreadShell["runtime"];
    const idle = makeShell("idle", { origin: baseOrigin });
    const working = makeShell("working", { origin: baseOrigin, runtime: runningRuntime });
    const attention = makeShell("approval", {
      origin: baseOrigin,
      hasPendingApprovals: true,
    });
    const ordinaryWorking = makeShell("ordinary", { runtime: runningRuntime });

    expect(baseTableSideThreadAttention([idle, ordinaryWorking])).toBeNull();
    expect(baseTableSideThreadAttention([idle, working])).toBe("working");
    expect(baseTableSideThreadAttention([working, attention])).toBe("attention");
  });
});
