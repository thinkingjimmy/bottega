/**
 * [INPUT]: Synthetic project move stream events, host Base catalogs, persisted pinned shortcut records, and thread lock inputs.
 * [OUTPUT]: Unit test coverage for Effect `Stream.scan` reduction, AppWebView write-lock transitions through completion, overlay-independent shortcut persistence, exact shortcut pruning, and thread lock priority.
 * [POS]: Prevents regressions in mobile real-time fence synchronization and offline shortcut persistence without native runtime mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  ProjectMoveId,
  baseTableRoute,
  type AppSummary,
  type MovedOutProjectNotice,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { afterEach } from "vite-plus/test";

import {
  EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
  buildPinnedFloorCardsWithPersistedFallback,
  isMobileAppWriteAllowed,
  mergePersistedPinnedAppEntriesFromCatalogs,
  parsePersistedPinnedAppEntries,
  pruneRelocatedPersistedPinnedAppEntry,
  reduceMobileProjectMoveStreamEvent,
  resolveMobileThreadProjectMoveLock,
  upsertPersistedPinnedAppEntryInList,
} from "./mobileProjectMove.logic";
import {
  readIsMobileProjectWriteLockedByMove,
  resetMobileProjectMoveState,
  syncMobileEnvironmentProjectMoveState,
} from "./mobileProjectMoveStore";

const envA = EnvironmentId.make("env-a");
const envB = EnvironmentId.make("env-b");
const proj1 = ProjectId.make("proj-1");
const proj2 = ProjectId.make("proj-2");
const move1 = ProjectMoveId.make("move-1");

function makeMoveStatus(overrides: Partial<ProjectMoveStatus> = {}): ProjectMoveStatus {
  return {
    moveId: move1,
    projectId: proj1,
    projectTitle: "Accounting",
    sourceEnvironmentId: envA,
    sourceLabel: "MacBook",
    targetEnvironmentId: envB,
    targetLabel: "Mac mini",
    phase: "uploading",
    cancelRequested: false,
    stripGit: false,
    totalBytes: 24_000_000,
    chunkSize: 8 * 1024 * 1024,
    uploadedChunks: 2,
    totalChunks: 3,
    targetProjectId: null,
    lastErrorCode: null,
    lastError: null,
    createdAt: "2026-12-21T10:00:00.000Z",
    updatedAt: "2026-12-21T10:00:10.000Z",
    ...overrides,
  };
}

function makeMovedOutNotice(overrides: Partial<MovedOutProjectNotice> = {}): MovedOutProjectNotice {
  return {
    projectId: proj1,
    workspaceRoot: "/Users/owner/Accounting",
    targetEnvironmentId: envB,
    targetProjectId: proj2,
    targetLabel: "Mac mini",
    moveId: move1,
    movedAt: "2026-12-21T10:01:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  resetMobileProjectMoveState();
});

describe("mobile project move stream reducer and write-lock store", () => {
  it.effect(
    "keeps source write-locked across completed until moved_out or authoritative snapshot arrives and immediately toggles AppWebView canWrite",
    () =>
      Effect.gen(function* () {
        const events: ReadonlyArray<ProjectMoveStreamEvent> = [
          {
            kind: "snapshot",
            moves: [],
            movedOut: [],
          },
          {
            kind: "status",
            status: makeMoveStatus({ phase: "uploading" }),
          },
          // Synchronous burst: completed keeps source locked until moved_out arrives.
          {
            kind: "status",
            status: makeMoveStatus({
              phase: "completed",
              uploadedChunks: 3,
              targetProjectId: proj2,
            }),
          },
          {
            kind: "moved_out",
            notice: makeMovedOutNotice(),
          },
        ];

        const reducedStates = yield* Stream.fromIterable(events).pipe(
          Stream.scan(
            () => EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
            reduceMobileProjectMoveStreamEvent,
          ),
          Stream.drop(1),
          Stream.runCollect,
        );

        expect(reducedStates).toHaveLength(4);

        // Step 1: Snapshot empty -> write allowed
        syncMobileEnvironmentProjectMoveState(envA, reducedStates[0]!);
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(false);
        expect(
          isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1)),
        ).toBe(true);

        // Step 2: Uploading -> AppWebView canWrite flips immediately to false
        syncMobileEnvironmentProjectMoveState(envA, reducedStates[1]!);
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
        expect(
          isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1)),
        ).toBe(false);
        // Unrelated project on another environment stays writable.
        expect(readIsMobileProjectWriteLockedByMove(envB, proj2)).toBe(false);

        // Step 3: Intermediate state after completed alone -> source stays write-locked awaiting moved_out
        syncMobileEnvironmentProjectMoveState(envA, reducedStates[2]!);
        expect(reducedStates[2]!.activeMovesByProject[proj1]).toBeUndefined();
        expect(reducedStates[2]!.completedPendingMovedOutByProject[proj1]?.phase).toBe("completed");
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
        expect(
          isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1)),
        ).toBe(false);

        // Step 4: Final state after burst -> pending cleared, moved_out keeps lock active
        syncMobileEnvironmentProjectMoveState(envA, reducedStates[3]!);
        expect(reducedStates[3]!.activeMovesByProject[proj1]).toBeUndefined();
        expect(reducedStates[3]!.completedPendingMovedOutByProject[proj1]).toBeUndefined();
        expect(reducedStates[3]!.movedOutByProject[proj1]?.targetEnvironmentId).toBe(envB);
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
        expect(
          isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1)),
        ).toBe(false);

        // Authoritative snapshot without active or moved_out entries releases the lock.
        const clearedBySnapshot = reduceMobileProjectMoveStreamEvent(reducedStates[2]!, {
          kind: "snapshot",
          moves: [],
          movedOut: [],
        });
        syncMobileEnvironmentProjectMoveState(envA, clearedBySnapshot);
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(false);
      }),
  );

  it("releases write lock when an active transfer is cancelled or fails without leaving stale locks", () => {
    const uploading = reduceMobileProjectMoveStreamEvent(
      EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
      {
        kind: "status",
        status: makeMoveStatus({ phase: "uploading" }),
      },
    );
    syncMobileEnvironmentProjectMoveState(envA, uploading);
    expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);

    const cancelled = reduceMobileProjectMoveStreamEvent(uploading, {
      kind: "status",
      status: makeMoveStatus({ phase: "cancelled" }),
    });
    syncMobileEnvironmentProjectMoveState(envA, cancelled);
    expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(false);
    expect(isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1))).toBe(
      true,
    );
    // If host permissions themselves forbid writes, canWrite remains false even when unlocked.
    expect(isMobileAppWriteAllowed(false, readIsMobileProjectWriteLockedByMove(envA, proj1))).toBe(
      false,
    );
  });

  it("keeps write lock active during commit_pending recovery until terminal resolution", () => {
    const reduced = reduceMobileProjectMoveStreamEvent(
      EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
      {
        kind: "status",
        status: makeMoveStatus({
          phase: "commit_pending",
          lastErrorCode: "link_revoked",
          lastError: "Connection turned off",
        }),
      },
    );
    syncMobileEnvironmentProjectMoveState(envA, reduced);
    expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
  });
});

describe("persisted pinned shortcut entries with tableId compatibility", () => {
  it("parses entries with and without tableId while discarding malformed rows", () => {
    const parsed = parsePersistedPinnedAppEntries([
      {
        key: "base:env-a:proj-1:Expenses",
        environmentId: envA,
        projectId: proj1,
        appId: BOTTEGA_BASE_APP_ID,
        route: baseTableRoute("Expenses"),
        tableId: "tbl-expenses",
        tableName: "Expenses",
        title: "Expenses",
        projectName: "Accounting",
        environmentName: "MacBook",
        sortTimestamp: 1000,
      },
      // Legacy record without tableId
      {
        key: "base:env-a:proj-1:Legacy",
        environmentId: envA,
        projectId: proj1,
        appId: BOTTEGA_BASE_APP_ID,
        route: baseTableRoute("Legacy"),
        title: "Legacy",
        sortTimestamp: 900,
      },
      // Malformed record
      { key: "", environmentId: envA },
    ]);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.tableId).toBe("tbl-expenses");
    expect(parsed[1]?.tableId).toBeUndefined();
  });

  it("syncs shortcuts from Base catalogs independently of overlay visibility, preserves offline entries, and prunes only exact shortcut identities", () => {
    const baseAppOnA: AppSummary = {
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      projectName: "Accounting",
      name: "Base",
      description: "",
      icon: "table",
      pinned: true,
      builtIn: true,
      baseTablePins: ["Expenses", "Income"],
      baseTablePinIds: {
        Expenses: "tbl-expenses",
        Income: "tbl-income",
      },
    };
    const customAppOnA: AppSummary = {
      projectId: proj1,
      appId: "budget",
      projectName: "Accounting",
      name: "Budget",
      description: "",
      icon: "doc",
      pinned: true,
      builtIn: false,
    };

    // Catalog sync on A persists overview, both pinned Base tables (with tableIds), and custom App.
    const syncedOnA = mergePersistedPinnedAppEntriesFromCatalogs({
      existing: [],
      catalogs: [{ environmentId: envA, apps: [baseAppOnA, customAppOnA] }],
      readyEnvironmentIds: new Set([envA]),
      knownEnvironmentIds: new Set([envA, envB]),
      environmentNames: new Map([
        [envA, "MacBook"],
        [envB, "Mac mini"],
      ]),
    });
    expect(syncedOnA.map((entry) => entry.key)).toEqual([
      "base:env-a:proj-1:Expenses",
      "base:env-a:proj-1:Income",
      "base-app:env-a:proj-1",
      "app:env-a:proj-1:budget",
    ]);
    expect(syncedOnA[0]?.tableId).toBe("tbl-expenses");
    expect(syncedOnA[1]?.tableId).toBe("tbl-income");

    // Immediate pin upsert updates an entry before catalog refresh settles.
    const upserted = upsertPersistedPinnedAppEntryInList(syncedOnA, {
      ...syncedOnA[0]!,
      sortTimestamp: 2000,
    });
    expect(upserted).toHaveLength(4);
    expect(upserted[0]?.sortTimestamp).toBe(2000);

    // If connectivity drops right after pinning while a stale pre-pin catalog for A remains cached
    // in baseCatalogState.catalogs (only B is in readyEnvironmentIds), the overlay selector ignores
    // A's stale cached catalog and surfaces the newly persisted shortcut from persistedEntries.
    const newlyPinnedEntry = {
      key: "base:env-a:proj-1:FreshPin",
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("FreshPin"),
      tableId: "tbl-fresh-pin",
      tableName: "FreshPin",
      title: "FreshPin",
      projectName: "Accounting",
      environmentName: "MacBook",
      sortTimestamp: 3000,
    };
    const withFreshPin = upsertPersistedPinnedAppEntryInList(upserted, newlyPinnedEntry);
    const stalePrePinCatalogOnA: AppSummary = {
      ...baseAppOnA,
      pinned: false,
      baseTablePins: [],
      baseTablePinIds: {},
    };
    const cardsWhenDisconnectedBeforeRefresh = buildPinnedFloorCardsWithPersistedFallback({
      baseCatalogState: {
        catalogs: [
          { environmentId: envA, apps: [stalePrePinCatalogOnA] },
          { environmentId: envB, apps: [] },
        ],
        readyEnvironmentIds: new Set([envB]),
      },
      artifactItems: [],
      trashedKeys: new Set(),
      openedAtByKey: new Map(),
      persistedEntries: withFreshPin,
      environmentNames: new Map([
        [envA, "MacBook"],
        [envB, "Mac mini"],
      ]),
      labels: { kindLabel: () => "Base", app: "App" },
    });
    expect(
      cardsWhenDisconnectedBeforeRefresh.find((card) => card.key === newlyPinnedEntry.key)?.target,
    ).toMatchObject({
      kind: "app",
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: "tbl-fresh-pin",
      tableName: "FreshPin",
    });

    // After cold start with A powered off and only B online, all 4 shortcuts from A remain preserved.
    const mergedAfterColdStart = mergePersistedPinnedAppEntriesFromCatalogs({
      existing: upserted,
      catalogs: [{ environmentId: envB, apps: [] }],
      readyEnvironmentIds: new Set([envB]),
      knownEnvironmentIds: new Set([envA, envB]),
      environmentNames: new Map([
        [envA, "MacBook"],
        [envB, "Mac mini"],
      ]),
    });
    expect(mergedAfterColdStart).toEqual(upserted);

    const cards = buildPinnedFloorCardsWithPersistedFallback({
      baseCatalogState: {
        catalogs: [{ environmentId: envB, apps: [] }],
        readyEnvironmentIds: new Set([envB]),
      },
      artifactItems: [],
      trashedKeys: new Set(),
      openedAtByKey: new Map(),
      persistedEntries: mergedAfterColdStart,
      environmentNames: new Map([[envA, "MacBook"]]),
      labels: { kindLabel: () => "Base", app: "App" },
    });
    expect(cards.find((card) => card.key === "base:env-a:proj-1:Expenses")?.target).toMatchObject({
      kind: "app",
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("Expenses"),
      tableId: "tbl-expenses",
      tableName: "Expenses",
    });

    // Opening relocated Base overview deletes ONLY the Base overview, keeping sibling tables and custom Apps.
    const afterOverview = pruneRelocatedPersistedPinnedAppEntry(mergedAfterColdStart, {
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
    });
    expect(afterOverview.map((entry) => entry.key)).toEqual([
      "base:env-a:proj-1:Expenses",
      "base:env-a:proj-1:Income",
      "app:env-a:proj-1:budget",
    ]);

    // Opening one relocated Base table deletes ONLY that table, keeping the overview, sibling table, and custom App.
    const afterOneTable = pruneRelocatedPersistedPinnedAppEntry(mergedAfterColdStart, {
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: "tbl-expenses",
      tableName: "Expenses",
      route: baseTableRoute("Expenses"),
    });
    expect(afterOneTable.map((entry) => entry.key)).toEqual([
      "base:env-a:proj-1:Income",
      "base-app:env-a:proj-1",
      "app:env-a:proj-1:budget",
    ]);
  });
});

describe("thread read-only lock priority", () => {
  it("prioritizes moved_out over active move when resolving thread read-only lock state", () => {
    const notice = makeMovedOutNotice();
    const moving = makeMoveStatus({ phase: "uploading" });

    expect(
      resolveMobileThreadProjectMoveLock({ activeMove: moving, movedOut: notice }),
    ).toMatchObject({
      kind: "moved_out",
      targetEnvironmentId: envB,
      targetProjectId: proj2,
      targetLabel: "Mac mini",
    });

    expect(
      resolveMobileThreadProjectMoveLock({ activeMove: moving, movedOut: null }),
    ).toMatchObject({
      kind: "moving",
      recoveryKind: null,
      targetEnvironmentId: envB,
    });

    expect(
      resolveMobileThreadProjectMoveLock({
        activeMove: makeMoveStatus({ phase: "completed" }),
        movedOut: null,
      }),
    ).toBeNull();
  });
});
