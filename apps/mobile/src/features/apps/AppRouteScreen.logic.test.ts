/**
 * [INPUT]: Host App catalogs, Base table/view targets, and mobile Base header states.
 * [OUTPUT]: Verifies shortcut pinning and narrow Base top-bar state transitions.
 * [POS]: Unit tests for mobile App route shortcuts and Base navigation chrome.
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
      header: { title: "Ledger", subtitle: "5 rows", narrow: true, supportsNativeSearch: true },
      visitedTableList: true,
    }),
  ).toEqual({
    useMergedBar: true,
    title: "Ledger",
    subtitle: "5 rows",
    canReturnToTableList: true,
    returnsToSpace: false,
    interceptsBack: true,
    showsSearchButton: true,
    usesNativeSearch: true,
    showsMoreButton: true,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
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
    returnsToSpace: false,
    interceptsBack: true,
    showsSearchButton: true,
    usesNativeSearch: false,
    showsMoreButton: true,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: true,
    usesNativeSearch: false,
    showsMoreButton: true,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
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
    returnsToSpace: false,
    interceptsBack: false,
    showsSearchButton: false,
    usesNativeSearch: false,
    showsMoreButton: false,
    showsPinButton: false,
  });
});

it("returns to Space when opened from Space and keeps independent return for pinned Dock/Sidebar entries", () => {
  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Roadmap",
      header: { title: "Roadmap", narrow: true, hasOverlay: false },
      visitedTableList: false,
      openedFrom: "space",
    }),
  ).toMatchObject({
    returnsToSpace: true,
    interceptsBack: false,
  });

  expect(
    resolveBaseAppBarState({
      appName: "Base",
      fallbackTitle: "Base",
      activeTable: "Roadmap",
      header: { title: "Roadmap", narrow: true, hasOverlay: false },
      visitedTableList: false,
      openedFrom: "pinned",
    }),
  ).toMatchObject({
    returnsToSpace: false,
    interceptsBack: false,
  });
});
