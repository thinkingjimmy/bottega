/**
 * [INPUT]: Offline/moved-out mobile entry fixtures, direct environment access snapshots, and deterministic origin/table/app lookup stubs.
 * [OUTPUT]: Unit test coverage for 3-state mobile relocation (`matched`, `table_fallback`, `unconfirmed`), strict `tableId` matching, and Connect non-traversal guarantees.
 * [POS]: Prevents regressions in PR 5 offline target resolution without requiring live multi-host tunnels or native runtime.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BASE_TABLE_LIST_ROUTE,
  BOTTEGA_BASE_APP_ID,
  ProjectMoveId,
  baseTableRoute,
  type MovedOutProjectNotice,
  type ProjectMoveOriginMapping,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_MOVED_TARGET_INTERACTION_STATE,
  beginMovedTargetOpen,
  finishMovedTargetOpen,
  movedTargetMatchKey,
  resolveMovedTarget,
  revalidateMatchedTargetForOpen,
  selectActiveMovedTargetFallback,
  selectMovedTargetResolutionState,
  selectOriginQueryEnvironments,
  shouldProbeMovedTarget,
  syncMovedTargetInteractionState,
  type MobileDirectEnvironment,
  type MobileMovedTableSummary,
  type MobileMovedTargetMatch,
  type MobileMovedTargetTableFallback,
} from "./resolveMovedTarget";

const envMacBook = EnvironmentId.make("env-macbook");
const envMacMini = EnvironmentId.make("env-mac-mini");
const envStudio = EnvironmentId.make("env-studio");
const projOld = ProjectId.make("proj-accounting-old");
const projNew = ProjectId.make("proj-accounting-new");
const projExisting = ProjectId.make("proj-accounting-existing");

function makeEnv(
  overrides: Partial<MobileDirectEnvironment> &
    Pick<MobileDirectEnvironment, "environmentId" | "label">,
): MobileDirectEnvironment {
  return {
    enabled: true,
    connected: true,
    canRead: true,
    supportsProjectMove: true,
    machine: "desktop",
    ...overrides,
  };
}

function makeOrigin(overrides: Partial<ProjectMoveOriginMapping> = {}): ProjectMoveOriginMapping {
  return {
    projectId: projNew,
    sourceEnvironmentId: envMacBook,
    sourceProjectId: projOld,
    sourceLabel: "MacBook",
    moveId: ProjectMoveId.make("move-001"),
    movedAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  };
}

describe("resolveMovedTarget", () => {
  it("precisely locates a renamed Base table by tableId even when source is offline and a same-named table was recreated", async () => {
    const queriedEnvs: EnvironmentId[] = [];
    const tablesOnMini: MobileMovedTableSummary[] = [
      // Brand-new table reusing the old name "Expenses" with a different tableId.
      { name: "Expenses", tableId: "tbl-new-expenses", rowCount: 12 },
      // Original table renamed after moving to Mac mini, keeping its durable tableId.
      { name: "2026 Archived Expenses", tableId: "tbl-orig-expenses", rowCount: 517 },
    ];

    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          tableId: "tbl-orig-expenses",
          tableName: "Expenses",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({
            environmentId: envMacBook,
            label: "MacBook",
            connected: false,
            machine: "laptop",
          }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            connected: true,
            machine: "desktop",
          }),
        ],
      },
      {
        listOrigins: async (envId) => {
          queriedEnvs.push(envId);
          return envId === envMacMini ? [makeOrigin()] : [];
        },
        listTables: async (envId, projectId) => {
          expect(envId).toBe(envMacMini);
          expect(projectId).toBe(projNew);
          return tablesOnMini;
        },
        resolveProjectTitle: (envId, projectId) => {
          if (envId === envMacMini && projectId === projNew) {
            return "Accounting (from MacBook)";
          }
          if (envId === envMacMini && projectId === projExisting) {
            return "Accounting";
          }
          return undefined;
        },
      },
    );

    expect(queriedEnvs).toEqual([envMacMini]);
    expect(result).toEqual({
      kind: "matched",
      entryKind: "base_table",
      targetEnvironmentId: envMacMini,
      targetEnvironmentLabel: "Mac mini",
      targetMachine: "desktop",
      targetProjectId: projNew,
      sourceProjectTitle: "Accounting",
      targetProjectTitle: "Accounting (from MacBook)",
      sourceLabel: "MacBook",
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute("2026 Archived Expenses"),
      tableId: "tbl-orig-expenses",
      tableName: "2026 Archived Expenses",
      previousTableName: "Expenses",
      tableRowCount: 517,
    });
  });

  it("falls back to target project TableList when a legacy shortcut lacks tableId (never opening a same-named table)", async () => {
    let listTablesCalled = false;
    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          // Legacy shortcut saved before PR 5: no tableId.
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => {
          listTablesCalled = true;
          return [{ name: "Expenses", tableId: "tbl-new-expenses", rowCount: 3 }];
        },
        resolveProjectTitle: () => "Accounting (from MacBook)",
      },
    );

    expect(listTablesCalled).toBe(false);
    expect(result).toEqual({
      kind: "table_fallback",
      reason: "missing_table_id",
      targetEnvironmentId: envMacMini,
      targetEnvironmentLabel: "Mac mini",
      targetMachine: "desktop",
      targetProjectId: projNew,
      targetProjectTitle: "Accounting (from MacBook)",
      sourceLabel: "MacBook",
      appId: BOTTEGA_BASE_APP_ID,
      route: BASE_TABLE_LIST_ROUTE,
      originalTableName: "Expenses",
    });
  });

  it("falls back to target project TableList when original table was deleted even if a new table shares the exact old name", async () => {
    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          tableId: "tbl-deleted-orig",
          tableName: "Expenses",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => [
          // Same name "Expenses", completely different tableId — must NEVER be opened!
          { name: "Expenses", tableId: "tbl-unrelated-recreated", rowCount: 9 },
          { name: "Income", tableId: "tbl-income", rowCount: 22 },
        ],
        resolveProjectTitle: () => "Accounting",
      },
    );

    expect(result).toEqual({
      kind: "table_fallback",
      reason: "table_deleted",
      targetEnvironmentId: envMacMini,
      targetEnvironmentLabel: "Mac mini",
      targetMachine: "desktop",
      targetProjectId: projNew,
      targetProjectTitle: "Accounting",
      sourceLabel: "MacBook",
      appId: BOTTEGA_BASE_APP_ID,
      route: BASE_TABLE_LIST_ROUTE,
      originalTableName: "Expenses",
    });
  });

  it("falls back safely to TableList if target listTables fails", async () => {
    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          tableId: "tbl-orig",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => {
          throw new Error("RPC timeout");
        },
      },
    );

    expect(result.kind).toBe("table_fallback");
    if (result.kind === "table_fallback") {
      expect(result.reason).toBe("table_lookup_failed");
      expect(result.route).toBe(BASE_TABLE_LIST_ROUTE);
      expect(result.originalTableName).toBe("Expenses");
    }
  });

  it("resolves custom project Apps by appId and falls back cleanly if the App no longer exists on target", async () => {
    const matched = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: "app-budget-dashboard",
          appName: "Budget Dashboard",
          route: "q4",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => [],
        listApps: async () => [
          { projectId: projNew, appId: "app-budget-dashboard", name: "Budget Dashboard" },
        ],
      },
    );

    expect(matched).toEqual({
      kind: "matched",
      entryKind: "app",
      targetEnvironmentId: envMacMini,
      targetEnvironmentLabel: "Mac mini",
      targetMachine: "desktop",
      targetProjectId: projNew,
      sourceProjectTitle: "Accounting",
      targetProjectTitle: "Accounting",
      sourceLabel: "MacBook",
      appId: "app-budget-dashboard",
      appName: "Budget Dashboard",
      route: "q4",
    });

    const deleted = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: "app-removed",
          appName: "Old Dashboard",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => [],
        listApps: async () => [],
      },
    );

    expect(deleted).toMatchObject({
      kind: "table_fallback",
      reason: "app_deleted",
      appId: BOTTEGA_BASE_APP_ID,
      route: BASE_TABLE_LIST_ROUTE,
      originalAppName: "Old Dashboard",
    });
  });

  it("matches Base overview shortcuts (no table route) directly to target Base", async () => {
    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
        ],
      },
      {
        listOrigins: async () => [makeOrigin()],
        listTables: async () => {
          throw new Error("should not query tables for overview");
        },
      },
    );

    expect(result).toMatchObject({
      kind: "matched",
      entryKind: "base_overview",
      targetEnvironmentId: envMacMini,
      targetProjectId: projNew,
      appId: BOTTEGA_BASE_APP_ID,
      route: "",
    });
  });

  it("never queries disabled, offline, unauthorized, or unsupported computers and never guesses by project name", async () => {
    const queried: EnvironmentId[] = [];
    const environments: MobileDirectEnvironment[] = [
      makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false, machine: "laptop" }),
      // Manually disconnected target — must NOT be queried or reconnected.
      makeEnv({ environmentId: envMacMini, label: "Mac mini", enabled: false, connected: false }),
      // Connected host without orchestration read permission — must NOT be queried.
      makeEnv({
        environmentId: EnvironmentId.make("env-no-scope"),
        label: "Office PC",
        connected: true,
        canRead: false,
      }),
      // Connected host without capabilities.projectMove — must NOT be queried.
      makeEnv({
        environmentId: EnvironmentId.make("env-legacy"),
        label: "Legacy Server",
        connected: true,
        supportsProjectMove: false,
      }),
      // Connected host that HAS a project also named "Accounting", but no matching origin.
      makeEnv({ environmentId: envStudio, label: "Mac Studio", connected: true }),
    ];

    expect(
      selectOriginQueryEnvironments(environments, envMacBook).map((e) => e.environmentId),
    ).toEqual([envStudio]);

    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          tableId: "tbl-orig",
          projectName: "Accounting",
        },
        environments,
      },
      {
        listOrigins: async (envId) => {
          queried.push(envId);
          return [];
        },
        listTables: async () => [{ name: "Expenses", tableId: "tbl-orig", rowCount: 10 }],
        resolveProjectTitle: () => "Accounting",
      },
    );

    expect(queried).toEqual([envStudio]);
    expect(result).toEqual({
      kind: "unconfirmed",
      reason: "no_origin_match",
      sourceLabel: "MacBook",
      sourceMachine: "laptop",
      projectTitle: "Accounting",
    });
  });

  it("enforces direct access checks even when the online source directly reports moved_out", async () => {
    const notice: MovedOutProjectNotice = {
      projectId: projOld,
      workspaceRoot: "/Users/owner/Projects/Accounting",
      targetEnvironmentId: envMacMini,
      targetProjectId: projNew,
      targetLabel: "Mac mini",
      moveId: ProjectMoveId.make("move-99"),
      movedAt: "2026-12-21T12:00:00.000Z",
    };

    let anyRpcCalled = false;
    const guardDeps = {
      listOrigins: async () => {
        anyRpcCalled = true;
        return [];
      },
      listTables: async () => {
        anyRpcCalled = true;
        return [];
      },
    };

    // Case A: Target was manually disconnected (enabled: false) -> target_disconnected
    const disconnected = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          tableId: "tbl-1",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: true }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            enabled: false,
            connected: false,
          }),
        ],
        knownMovedOutNotice: notice,
      },
      guardDeps,
    );
    expect(disconnected).toMatchObject({
      kind: "unconfirmed",
      reason: "target_disconnected",
      knownTargetEnvironmentId: envMacMini,
      knownTargetLabel: "Mac mini",
    });

    // Case B: Target connected, but phone lacks direct read scope -> target_unauthorized
    const unauthorized = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          tableId: "tbl-1",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: true }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            connected: true,
            canRead: false,
          }),
        ],
        knownMovedOutNotice: notice,
      },
      guardDeps,
    );
    expect(unauthorized).toMatchObject({
      kind: "unconfirmed",
      reason: "target_unauthorized",
      projectTitle: "Accounting",
      knownTargetLabel: "Mac mini",
    });

    // Case C: Target enabled but currently offline -> target_unreachable
    const offlineTarget = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          tableId: "tbl-1",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: true }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            enabled: true,
            connected: false,
          }),
        ],
        knownMovedOutNotice: notice,
      },
      guardDeps,
    );
    expect(offlineTarget).toMatchObject({
      kind: "unconfirmed",
      reason: "target_unreachable",
      knownTargetLabel: "Mac mini",
    });

    expect(anyRpcCalled).toBe(false);

    // Case D: Target has direct online read access -> resolves renamed table via tableId
    const authorized = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute("Expenses"),
          tableId: "tbl-1",
          projectName: "Accounting",
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: true }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            enabled: true,
            connected: true,
            canRead: true,
          }),
        ],
        knownMovedOutNotice: notice,
      },
      {
        listOrigins: async () => [],
        listTables: async () => [{ name: "Expenses 2026", tableId: "tbl-1", rowCount: 42 }],
      },
    );
    expect(authorized).toMatchObject({
      kind: "matched",
      entryKind: "base_table",
      targetEnvironmentId: envMacMini,
      targetProjectId: projNew,
      route: baseTableRoute("Expenses 2026"),
      tableName: "Expenses 2026",
      previousTableName: "Expenses",
      tableRowCount: 42,
    });
  });

  it("picks the most recent origin mapping deterministically when multiple online hosts carry matching origins", async () => {
    const projStudio = ProjectId.make("proj-studio-latest");
    const result = await resolveMovedTarget(
      {
        entry: {
          environmentId: envMacBook,
          projectId: projOld,
          appId: BOTTEGA_BASE_APP_ID,
        },
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
          makeEnv({ environmentId: envStudio, label: "Mac Studio", connected: true }),
        ],
      },
      {
        listOrigins: async (envId) => {
          if (envId === envMacMini) {
            return [makeOrigin({ movedAt: "2026-12-20T10:00:00.000Z", projectId: projNew })];
          }
          if (envId === envStudio) {
            return [makeOrigin({ movedAt: "2026-12-21T15:00:00.000Z", projectId: projStudio })];
          }
          return [];
        },
        listTables: async () => [],
      },
    );

    expect(result).toMatchObject({
      kind: "matched",
      targetEnvironmentId: envStudio,
      targetProjectId: projStudio,
    });
  });
});

describe("revalidateMatchedTargetForOpen", () => {
  const baseMatch: MobileMovedTargetMatch = {
    kind: "matched",
    entryKind: "base_table",
    targetEnvironmentId: envMacMini,
    targetEnvironmentLabel: "Mac mini",
    targetMachine: "desktop",
    targetProjectId: projNew,
    sourceProjectTitle: "Accounting",
    targetProjectTitle: "Accounting (from MacBook)",
    sourceLabel: "MacBook",
    appId: BOTTEGA_BASE_APP_ID,
    route: baseTableRoute("2026 Archived Expenses"),
    tableId: "tbl-orig-expenses",
    tableName: "2026 Archived Expenses",
    previousTableName: "Expenses",
    tableRowCount: 517,
  };

  it("re-resolves the current table name by tableId immediately before opening and falls back if deleted", async () => {
    const envs = [
      makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false, machine: "laptop" }),
      makeEnv({ environmentId: envMacMini, label: "Mac mini", connected: true }),
    ];

    const renamedAgain = await revalidateMatchedTargetForOpen(
      { match: baseMatch, environments: envs, sourceEnvironmentId: envMacBook },
      {
        listTables: async () => [
          { name: "2026 Archived Expenses", tableId: "tbl-replacement", rowCount: 3 },
          { name: "2026 Final Ledger", tableId: "tbl-orig-expenses", rowCount: 520 },
        ],
      },
    );
    expect(renamedAgain).toMatchObject({
      kind: "matched",
      route: baseTableRoute("2026 Final Ledger"),
      tableId: "tbl-orig-expenses",
      tableName: "2026 Final Ledger",
      tableRowCount: 520,
    });

    const deletedWithReplacement = await revalidateMatchedTargetForOpen(
      { match: baseMatch, environments: envs, sourceEnvironmentId: envMacBook },
      {
        listTables: async () => [
          { name: "2026 Archived Expenses", tableId: "tbl-replacement", rowCount: 3 },
          { name: "Expenses", tableId: "tbl-replacement-2", rowCount: 4 },
        ],
      },
    );
    expect(deletedWithReplacement).toMatchObject({
      kind: "table_fallback",
      reason: "table_deleted",
      route: BASE_TABLE_LIST_ROUTE,
      originalTableName: "Expenses",
    });

    let listCalled = false;
    const revoked = await revalidateMatchedTargetForOpen(
      {
        match: baseMatch,
        environments: [
          makeEnv({ environmentId: envMacBook, label: "MacBook", connected: false }),
          makeEnv({
            environmentId: envMacMini,
            label: "Mac mini",
            connected: true,
            canRead: false,
          }),
        ],
        sourceEnvironmentId: envMacBook,
      },
      {
        listTables: async () => {
          listCalled = true;
          return [];
        },
      },
    );
    expect(listCalled).toBe(false);
    expect(revoked).toMatchObject({
      kind: "unconfirmed",
      reason: "target_unauthorized",
    });
  });
});

describe("selectMovedTargetResolutionState", () => {
  const matched: MobileMovedTargetMatch = {
    kind: "matched",
    entryKind: "base_overview",
    targetEnvironmentId: envMacMini,
    targetEnvironmentLabel: "Mac mini",
    targetMachine: "desktop",
    targetProjectId: projNew,
    targetProjectTitle: "Accounting",
    sourceLabel: "MacBook",
    appId: BOTTEGA_BASE_APP_ID,
    route: "",
  };

  it("withholds stale matched or fallback resolutions while a new probe is checking and exposes them once probeKey matches", () => {
    expect(
      selectMovedTargetResolutionState({
        probeKey: "probe-2",
        entryKey: "entry-1",
        state: { entryKey: "entry-1", probeKey: "probe-1", resolution: matched },
        allowUnconfirmedFallback: true,
      }),
    ).toEqual({ checking: true, resolution: null });

    expect(
      selectMovedTargetResolutionState({
        probeKey: "probe-2",
        entryKey: "entry-1",
        state: { entryKey: "entry-1", probeKey: "probe-2", resolution: matched },
        allowUnconfirmedFallback: true,
      }),
    ).toEqual({ checking: false, resolution: matched });

    const unconfirmed = {
      kind: "unconfirmed" as const,
      reason: "no_origin_match" as const,
      sourceLabel: "MacBook",
      sourceMachine: "laptop" as const,
      projectTitle: "Accounting",
    };
    expect(
      selectMovedTargetResolutionState({
        probeKey: "probe-2",
        entryKey: "entry-1",
        state: { entryKey: "entry-1", probeKey: "probe-1", resolution: unconfirmed },
        allowUnconfirmedFallback: true,
      }),
    ).toEqual({ checking: true, resolution: unconfirmed });
  });
});

describe("moved target interaction lifecycle across reconnect", () => {
  const matched: MobileMovedTargetMatch = {
    kind: "matched",
    entryKind: "base_table",
    targetEnvironmentId: envMacMini,
    targetEnvironmentLabel: "Mac mini",
    targetMachine: "desktop",
    targetProjectId: projNew,
    targetProjectTitle: "Accounting",
    sourceLabel: "MacBook",
    appId: BOTTEGA_BASE_APP_ID,
    route: baseTableRoute("Expenses"),
    tableId: "tbl-orig",
    tableName: "Expenses",
  };
  const lookupFailedFallback: MobileMovedTargetTableFallback = {
    kind: "table_fallback",
    reason: "table_lookup_failed",
    targetEnvironmentId: envMacMini,
    targetEnvironmentLabel: "Mac mini",
    targetMachine: "desktop",
    targetProjectId: projNew,
    targetProjectTitle: "Accounting",
    sourceLabel: "MacBook",
    appId: BOTTEGA_BASE_APP_ID,
    route: BASE_TABLE_LIST_ROUTE,
    originalTableName: "Expenses",
  };

  it("clears confirmed fallback and pending Open across connected → disconnected → connected even when the restored probeKey matches", () => {
    const restoredMatchKey = movedTargetMatchKey(matched);
    expect(restoredMatchKey).not.toBeNull();

    // 1. Connected: Open fails transiently with table_lookup_failed and stores a confirmed fallback.
    let interaction = syncMovedTargetInteractionState(EMPTY_MOVED_TARGET_INTERACTION_STATE, {
      probeKey: "probe-connected",
      matchKey: restoredMatchKey,
    });
    const firstOpen = beginMovedTargetOpen(interaction);
    interaction = finishMovedTargetOpen(
      firstOpen.state,
      firstOpen.requestSeq,
      lookupFailedFallback,
    ).state;
    expect(
      selectActiveMovedTargetFallback({ checking: false, resolution: matched, interaction }),
    ).toBe(lookupFailedFallback);

    // 2. Disconnected: probe changes -> confirmed fallback is dropped.
    interaction = syncMovedTargetInteractionState(interaction, {
      probeKey: "probe-disconnected",
      matchKey: null,
    });
    expect(interaction.confirmedFallback).toBeNull();

    // 3. Reconnected with the exact same restored probeKey and matchKey -> old fallback does NOT revive.
    interaction = syncMovedTargetInteractionState(interaction, {
      probeKey: "probe-connected",
      matchKey: restoredMatchKey,
    });
    expect(
      selectActiveMovedTargetFallback({ checking: false, resolution: matched, interaction }),
    ).toBeNull();

    // 4. Connected → in-flight Open → disconnected → reconnected before old request settles:
    //    Open is immediately re-enabled, a fresh Open can start, and the stale request settling does not disturb it.
    const inFlight = beginMovedTargetOpen(interaction);
    expect(inFlight.state.activeOpenRequestSeq).toBe(inFlight.requestSeq);

    const disconnected = syncMovedTargetInteractionState(inFlight.state, {
      probeKey: "probe-disconnected",
      matchKey: null,
    });
    expect(disconnected.activeOpenRequestSeq).toBeNull();

    const reconnected = syncMovedTargetInteractionState(disconnected, {
      probeKey: "probe-connected",
      matchKey: restoredMatchKey,
    });
    expect(reconnected.activeOpenRequestSeq).toBeNull();

    const freshOpen = beginMovedTargetOpen(reconnected);
    expect(freshOpen.state.activeOpenRequestSeq).toBe(freshOpen.requestSeq);

    const staleSettle = finishMovedTargetOpen(
      freshOpen.state,
      inFlight.requestSeq,
      lookupFailedFallback,
    );
    expect(staleSettle.stale).toBe(true);
    expect(staleSettle.state.activeOpenRequestSeq).toBe(freshOpen.requestSeq);
    expect(staleSettle.state.confirmedFallback).toBeNull();
  });
});

describe("shouldProbeMovedTarget", () => {
  it("triggers probing on moved_out, disconnected, and offline states while suppressing unconfirmed fallback during transient reconnect", () => {
    expect(
      shouldProbeMovedTarget({
        sourceConnected: true,
        sourceMovedOut: false,
        sourceConnecting: false,
        sourceEnabled: true,
        hasLoadedApp: true,
        hasOriginQueryCandidate: true,
      }),
    ).toEqual({ shouldProbe: false, allowUnconfirmedFallback: false });

    expect(
      shouldProbeMovedTarget({
        sourceConnected: true,
        sourceMovedOut: true,
        sourceConnecting: false,
        sourceEnabled: true,
        hasLoadedApp: true,
        hasOriginQueryCandidate: false,
      }),
    ).toEqual({ shouldProbe: true, allowUnconfirmedFallback: true });

    expect(
      shouldProbeMovedTarget({
        sourceConnected: false,
        sourceMovedOut: false,
        sourceConnecting: true,
        sourceEnabled: true,
        hasLoadedApp: true,
        hasOriginQueryCandidate: true,
      }),
    ).toEqual({ shouldProbe: true, allowUnconfirmedFallback: false });

    expect(
      shouldProbeMovedTarget({
        sourceConnected: false,
        sourceMovedOut: false,
        sourceConnecting: false,
        sourceEnabled: false,
        hasLoadedApp: false,
        hasOriginQueryCandidate: false,
      }),
    ).toEqual({ shouldProbe: true, allowUnconfirmedFallback: true });
  });
});
