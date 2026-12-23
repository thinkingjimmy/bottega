/**
 * [INPUT]: Host App catalogs, Base table/view targets, and mobile Base header states.
 * [OUTPUT]: Verifies shortcut pinning and narrow Base top-bar state transitions.
 * [POS]: Unit tests for mobile App route shortcuts and Base navigation chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { AppId, BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { expect, it } from "vite-plus/test";
import {
  resolveActiveBaseTableId,
  resolveAppShortcutPin,
  resolveBaseAppBarState,
  resolveBaseWebViewMountRoute,
  resolveCurrentBaseTableName,
  resolveMobileBaseSideThread,
} from "./AppRouteScreen.logic";

it("reads Base pins from the active project in a host-wide catalog", () => {
  const app: AppSummary = {
    projectId: ProjectId.make("active"),
    appId: BOTTEGA_BASE_APP_ID,
    projectName: "Active",
    name: "Base",
    description: "",
    icon: "table",
    pinned: false,
    builtIn: true,
  };
  const table = "Open orders";
  const other = { ...app, projectId: ProjectId.make("other"), baseTablePins: [table] };
  const active = { ...app, baseTablePins: ["Invoices"] };
  const catalog = [other, active];

  expect(resolveAppShortcutPin(app, table, true, catalog)).toEqual({
    pinned: false,
    input: {
      projectId: app.projectId,
      appId: app.appId,
      pinned: true,
      route: "table/Open%20orders",
    },
  });
  expect(resolveAppShortcutPin(app, "Invoices", true, catalog)?.input.pinned).toBe(false);
  expect(resolveAppShortcutPin(app, table, false, catalog)).toBeNull();
  expect(resolveAppShortcutPin(app, table, true, null)).toBeNull();
  expect(resolveAppShortcutPin(app, undefined, true, catalog)).toEqual({
    pinned: false,
    input: {
      projectId: app.projectId,
      appId: app.appId,
      pinned: true,
    },
  });
  expect(resolveAppShortcutPin(app, undefined, true, [other, { ...active, pinned: true }])).toEqual(
    {
      pinned: true,
      input: {
        projectId: app.projectId,
        appId: app.appId,
        pinned: false,
      },
    },
  );
});

it("resolves Base's single top bar only when narrow table chrome is active", () => {
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: {
        title: "Ledger",
        subtitle: "5 rows",
        narrow: true,
        supportsNativeSearch: true,
        supportsNativeMenu: true,
      },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: true,
    title: "Ledger",
    subtitle: "5 rows",
    canReturnToTableList: true,
    interceptsBack: true,
    showsSearchButton: true,
    usesNativeSearch: true,
    showsMoreButton: true,
    usesNativeMore: true,
    showsPinButton: false,
  });

  // Wide tablets do not confirm narrow table chrome: keep the existing tablet bar and Pin button.
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: { narrow: false },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: false,
    title: "Base",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    usesNativeMore: false,
    showsPinButton: true,
  });

  // Directly opened native table intercepts Back only while a Base overlay/sheet is open.
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: { narrow: true, hasOverlay: true },
      visitedTableList: false,
    }),
  ).toEqual({
    useMergedBar: true,
    title: "Ledger",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: true,
    showsSearchButton: true,
    usesNativeSearch: false,
    showsMoreButton: true,
    usesNativeMore: false,
    showsPinButton: false,
  });

  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: { narrow: true, hasOverlay: false },
      visitedTableList: false,
    }),
  ).toEqual({
    useMergedBar: true,
    title: "Ledger",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: true,
    usesNativeSearch: false,
    showsMoreButton: true,
    usesNativeMore: false,
    showsPinButton: false,
  });

  expect(
    resolveBaseAppBarState({
      appName: undefined,
      fallbackTitle: "Base",
      activeTable: undefined,
      header: { title: "Stale", subtitle: "5 rows", narrow: true },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: false,
    title: "Base",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    usesNativeMore: false,
    showsPinButton: true,
  });

  // While a Base table route is loading (or after WebView failure clears the header even when
  // opened from the table list), keep the table title, withhold Pin/More, and never intercept Back.
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: {},
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: false,
    title: "Ledger",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    usesNativeMore: false,
    showsPinButton: false,
  });

  // A narrow catalog-only header (e.g. Base catalog error) keeps the table title without dead controls.
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Ledger",
      header: { narrow: true },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: false,
    title: "Ledger",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    usesNativeMore: false,
    showsPinButton: false,
  });

  // A saved-view link (`view/<id>`) withholds the Base root Pin button until Base resolves its table.
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: undefined,
      unresolvedTarget: true,
      header: {},
      visitedTableList: false,
    }),
  ).toEqual({
    useMergedBar: false,
    title: "Base",
    subtitle: undefined,
    canReturnToTableList: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    usesNativeMore: false,
    showsPinButton: false,
  });
});

it("resolves existing Base side threads on mobile prioritizing active pending approvals over newer idle or settled threads", () => {
  const environmentId = EnvironmentId.make("env-1");
  const projectId = ProjectId.make("proj-1");
  const makeShell = (
    id: string,
    overrides: Partial<EnvironmentThreadShell> = {},
  ): EnvironmentThreadShell =>
    ({
      environmentId,
      id: ThreadId.make(id),
      projectId,
      title: id,
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      pendingSubagentRequest: null,
      archivedAt: null,
      deletedAt: null,
      settledAt: null,
      settledOverride: null,
      updatedAt: "2026-12-16T10:00:00.000Z",
      origin: {
        kind: "app",
        appId: AppId.make(BOTTEGA_BASE_APP_ID),
        baseTable: "Ledger",
        baseTableId: "tbl-ledger",
      },
      ...overrides,
    }) as unknown as EnvironmentThreadShell;

  const settled = makeShell("thread-settled", {
    updatedAt: "2026-12-16T12:00:00.000Z",
    settledAt: "2026-12-16T12:00:00.000Z",
  });
  const idleActive = makeShell("thread-idle", { updatedAt: "2026-12-16T11:00:00.000Z" });
  const approvalActive = makeShell("thread-approval", {
    updatedAt: "2026-12-16T09:00:00.000Z",
    hasPendingApprovals: true,
  });
  const otherTable = makeShell("thread-other", {
    origin: {
      kind: "app",
      appId: AppId.make(BOTTEGA_BASE_APP_ID),
      baseTable: "Ledger",
      baseTableId: "tbl-reused",
    },
  });

  expect(
    resolveMobileBaseSideThread({
      environmentId,
      projectId,
      tableName: "Expenses",
      tableId: "tbl-ledger",
      threads: [settled, idleActive, approvalActive, otherTable],
    })?.id,
  ).toBe(approvalActive.id);

  expect(
    resolveMobileBaseSideThread({
      environmentId,
      projectId,
      tableName: "Expenses",
      tableId: "tbl-ledger",
      threads: [settled, otherTable],
    })?.id,
  ).toBe(settled.id);

  expect(
    resolveMobileBaseSideThread({
      environmentId,
      projectId,
      tableName: "Ledger",
      tableId: "tbl-brand-new",
      threads: [settled, idleActive, approvalActive],
    }),
  ).toBeNull();
});

it("preserves saved Base tableId against same-named replacements until the user explicitly changes tables", () => {
  // Original table renamed to Archive and replaced by a new Expenses table: preserve saved identity.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Expenses",
      initialTable: "Expenses",
      hasNavigatedRoute: false,
      routeTableId: "tbl-orig",
      rememberedTable: { tableName: "Expenses", tableId: "tbl-orig" },
      baseTables: [
        { name: "Archive", tableId: "tbl-orig" },
        { name: "Expenses", tableId: "tbl-replacement" },
      ],
    }),
  ).toBe("tbl-orig");

  // Preserves routeTableId even before rememberedTable is populated.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Expenses",
      initialTable: "Expenses",
      hasNavigatedRoute: false,
      routeTableId: "tbl-route",
      rememberedTable: null,
      baseTables: [{ name: "Expenses", tableId: "tbl-replacement" }],
    }),
  ).toBe("tbl-route");

  // Adopts live catalog tableId when opening a legacy route with no saved tableId.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Expenses",
      initialTable: "Expenses",
      hasNavigatedRoute: false,
      routeTableId: undefined,
      rememberedTable: null,
      baseTables: [{ name: "Expenses", tableId: "tbl-live" }],
    }),
  ).toBe("tbl-live");

  // Falls back to routeTableId while source is offline for the initial table.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Expenses",
      initialTable: "Expenses",
      hasNavigatedRoute: false,
      routeTableId: "tbl-route",
      rememberedTable: null,
      baseTables: undefined,
    }),
  ).toBe("tbl-route");

  // Gracefully returns undefined for legacy routes that had no tableId saved.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Expenses",
      initialTable: "Expenses",
      hasNavigatedRoute: false,
      routeTableId: undefined,
      rememberedTable: null,
      baseTables: undefined,
    }),
  ).toBeUndefined();

  // Adopts the target table's catalog ID after explicitly switching to another table, and never leaks stale IDs.
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Income",
      initialTable: "Expenses",
      hasNavigatedRoute: true,
      routeTableId: "tbl-route",
      rememberedTable: { tableName: "Expenses", tableId: "tbl-remembered" },
      baseTables: [{ name: "Income", tableId: "tbl-income" }],
    }),
  ).toBe("tbl-income");
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: "Income",
      initialTable: "Expenses",
      hasNavigatedRoute: true,
      routeTableId: "tbl-route",
      rememberedTable: { tableName: "Expenses", tableId: "tbl-remembered" },
      baseTables: undefined,
    }),
  ).toBeUndefined();
  expect(
    resolveActiveBaseTableId({
      isBase: true,
      activeTable: undefined,
      initialTable: "Expenses",
      hasNavigatedRoute: true,
      routeTableId: "tbl-route",
      rememberedTable: { tableName: "Expenses", tableId: "tbl-remembered" },
      baseTables: undefined,
    }),
  ).toBeUndefined();
});

it("treats an explicitly navigated table list as an overview and restores the latest route on recovery remount", () => {
  // Before the initial route resolves (e.g. opened offline), keep the initial table name.
  expect(
    resolveCurrentBaseTableName({
      isBase: true,
      activeTable: undefined,
      initialTable: "Expenses",
      currentRoute: undefined,
    }),
  ).toBe("Expenses");

  // After navigating back to the Base table list, do NOT reuse the initial table name.
  expect(
    resolveCurrentBaseTableName({
      isBase: true,
      activeTable: undefined,
      initialTable: "Expenses",
      currentRoute: "",
    }),
  ).toBeUndefined();
  expect(
    resolveCurrentBaseTableName({
      isBase: true,
      activeTable: undefined,
      initialTable: "Expenses",
      currentRoute: "tables",
    }),
  ).toBeUndefined();

  // Initial mount uses the entry tableId + view/record.
  expect(
    resolveBaseWebViewMountRoute({
      isBase: true,
      initialRoute: "table/Expenses/view/v-1",
      currentRoute: undefined,
      activeTableId: "tbl-a",
      initialRouteTableId: "tbl-a",
    }),
  ).toBe("table-id/tbl-a/view/v-1");

  // Recovery remount after switching to table B (with view + record) restores B, not A.
  expect(
    resolveBaseWebViewMountRoute({
      isBase: true,
      initialRoute: "table/Expenses",
      currentRoute: "table/Income/view/v-2/record/rec-9",
      activeTableId: "tbl-b",
      initialRouteTableId: "tbl-a",
    }),
  ).toBe("table-id/tbl-b/view/v-2/record/rec-9");

  // Recovery remount after navigating back to the table list restores the table list, not A.
  expect(
    resolveBaseWebViewMountRoute({
      isBase: true,
      initialRoute: "table/Expenses",
      currentRoute: "",
      activeTableId: undefined,
      initialRouteTableId: "tbl-a",
    }),
  ).toBe("");

  // Non-Base Apps preserve the latest route too.
  expect(
    resolveBaseWebViewMountRoute({
      isBase: false,
      initialRoute: "home",
      currentRoute: "detail/42",
      activeTableId: undefined,
      initialRouteTableId: undefined,
    }),
  ).toBe("detail/42");
});
