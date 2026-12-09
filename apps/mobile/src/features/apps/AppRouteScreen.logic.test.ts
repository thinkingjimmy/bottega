/**
 * [INPUT]: Two projects on one host with different pins for the same Base table.
 * [OUTPUT]: Checks that only the active project's actionable shortcut is toggled.
 * [POS]: Unit tests for mobile App route shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_APP_ID, ProjectId, type AppSummary } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { resolveAppShortcutPin, resolveBaseAppBarState } from "./AppRouteScreen.logic";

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
      header: { title: "Ledger", subtitle: "5 rows", narrow: true },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: true,
    title: "Ledger",
    subtitle: "5 rows",
    canReturnToTableList: true,
    interceptsBack: true,
    showsMoreButton: true,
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
    showsMoreButton: false,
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
    showsMoreButton: true,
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
    showsMoreButton: true,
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
    showsMoreButton: false,
  });
});
