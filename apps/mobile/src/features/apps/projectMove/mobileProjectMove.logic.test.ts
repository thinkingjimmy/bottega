/**
 * [INPUT]: Synthetic project move stream events, moved-out errors, persisted pinned shortcut records, and thread turn items.
 * [OUTPUT]: Unit test coverage for Effect `Stream.scan` reduction, AppWebView write-lock toggling via mobileProjectMoveStore, offline pinned shortcut tableId compatibility, and read-only thread/proposal classification.
 * [POS]: Prevents regressions in mobile real-time fence synchronization and offline shortcut persistence without native runtime mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import {
  BOTTEGA_BASE_APP_ID,
  EnvironmentId,
  ProjectId,
  ProjectMoveId,
  baseTableRoute,
  type MovedOutProjectNotice,
  type OrchestrationV2TurnItem,
  type ProjectMoveStatus,
  type ProjectMoveStreamEvent,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { afterEach } from "vite-plus/test";

import {
  EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
  classifyMobileProjectMoveProposal,
  classifyMobileRecoveryKind,
  extractMobileProjectMovedOutNotice,
  isMobileAppWriteAllowed,
  isProjectMoveRequestActivityGroup,
  isProjectMovedOutErrorLike,
  mergeOfflinePersistedPinnedCards,
  mergePersistedPinnedAppEntries,
  parsePersistedPinnedAppEntries,
  pruneRelocatedPersistedPinnedAppEntry,
  reduceMobileProjectMoveStreamEvent,
  resolveMobileThreadProjectMoveLock,
  type PersistedPinnedAppEntry,
  type ProjectMoveRequestItem,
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
    "reduces synchronous multi-event Effect streams without dropping completed/moved_out bursts and immediately toggles AppWebView canWrite",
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
          // Synchronous burst: completed clears activeMoves while moved_out sets the permanent read-only fence.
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

        // Step 4: Final state after burst -> activeMove cleared, moved_out keeps lock active
        syncMobileEnvironmentProjectMoveState(envA, reducedStates[3]!);
        expect(reducedStates[3]!.activeMovesByProject[proj1]).toBeUndefined();
        expect(reducedStates[3]!.movedOutByProject[proj1]?.targetEnvironmentId).toBe(envB);
        expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
        expect(
          isMobileAppWriteAllowed(true, readIsMobileProjectWriteLockedByMove(envA, proj1)),
        ).toBe(false);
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

  it("keeps write lock active during recovery phases and classifies recovery states cleanly", () => {
    const cancellingStatus = makeMoveStatus({ phase: "cancelling", cancelRequested: true });
    const unknownStatus = makeMoveStatus({
      phase: "commit_pending",
      lastErrorCode: "target_unreachable",
      lastError: "Target computer offline",
    });
    const revokedStatus = makeMoveStatus({
      phase: "commit_pending",
      lastErrorCode: "link_revoked",
      lastError: "Connection turned off",
    });

    expect(classifyMobileRecoveryKind(makeMoveStatus({ phase: "uploading" }))).toBeNull();
    expect(classifyMobileRecoveryKind(cancellingStatus)).toBe("cancelling");
    expect(classifyMobileRecoveryKind(unknownStatus)).toBe("unknown");
    expect(classifyMobileRecoveryKind(revokedStatus)).toBe("revoked");

    const reduced = reduceMobileProjectMoveStreamEvent(
      EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
      {
        kind: "status",
        status: revokedStatus,
      },
    );
    syncMobileEnvironmentProjectMoveState(envA, reduced);
    expect(readIsMobileProjectWriteLockedByMove(envA, proj1)).toBe(true);
  });
});

describe("moved-out error extraction", () => {
  it("extracts structured ProjectMovedOutError notices and detects plain project_moved_out errors", () => {
    const notice = extractMobileProjectMovedOutNotice({
      cause: {
        _tag: "ProjectMovedOutError",
        notice: makeMovedOutNotice(),
      },
    });
    expect(notice).toEqual(makeMovedOutNotice());
    expect(isProjectMovedOutErrorLike(new Error("project_moved_out: read-only"))).toBe(true);
    expect(isProjectMovedOutErrorLike({ code: "project_moved_out" })).toBe(true);
    expect(isProjectMovedOutErrorLike(new Error("Network error"))).toBe(false);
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

  it("retains offline hosts' shortcuts while refreshing loaded hosts and prunes relocated entries", () => {
    const offlineEntry: PersistedPinnedAppEntry = {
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
      sortTimestamp: 500,
    };

    const merged = mergePersistedPinnedAppEntries({
      existing: [offlineEntry],
      liveCards: [],
      loadedEnvironmentIds: new Set([envB]),
      knownEnvironmentIds: new Set([envA, envB]),
      environmentNames: new Map([
        [envA, "MacBook"],
        [envB, "Mac mini"],
      ]),
    });
    expect(merged).toEqual([offlineEntry]);

    const cards = mergeOfflinePersistedPinnedCards({
      liveCards: [],
      persistedEntries: merged,
      loadedEnvironmentIds: new Set([envB]),
      environmentNames: new Map([[envA, "MacBook"]]),
      labels: { kindLabel: () => "Base", app: "App" },
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.target).toMatchObject({
      kind: "app",
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("Expenses"),
      tableId: "tbl-expenses",
      tableName: "Expenses",
    });

    const pruned = pruneRelocatedPersistedPinnedAppEntry(merged, {
      environmentId: envA,
      projectId: proj1,
      appId: BOTTEGA_BASE_APP_ID,
      tableId: "tbl-expenses",
    });
    expect(pruned).toEqual([]);
  });
});

describe("thread read-only lock and project_move_request proposal classification", () => {
  it("detects single-item project_move_request activity groups and classifies their status", () => {
    const moveItem: ProjectMoveRequestItem = {
      id: "item-1",
      type: "project_move_request",
      projectId: proj1,
      projectTitle: "Accounting",
      targetEnvironmentId: envB,
      targetLabel: "Mac mini",
      moveStatus: "pending",
    } as unknown as ProjectMoveRequestItem;

    expect(
      isProjectMoveRequestActivityGroup({
        activities: [{ projectedItem: { item: moveItem } }],
      }),
    ).toBe(true);

    expect(
      isProjectMoveRequestActivityGroup({
        activities: [
          {
            projectedItem: {
              item: { id: "item-2", type: "text" } as unknown as OrchestrationV2TurnItem,
            },
          },
        ],
      }),
    ).toBe(false);

    expect(classifyMobileProjectMoveProposal(moveItem)).toEqual({
      status: "pending",
      projectTitle: "Accounting",
      targetLabel: "Mac mini",
    });
  });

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
