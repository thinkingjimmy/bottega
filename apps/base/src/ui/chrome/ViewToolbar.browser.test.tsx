/**
 * [INPUT]: Compact ViewToolbar in a narrow right panel and mobile Workbench with real table/list views.
 * [OUTPUT]: Checks right-panel view-tab budgeting and mobile Workbench selection, 320 px dock fit, and Back dismissal.
 * [POS]: Browser coverage for Base toolbar and mobile dock interactions.
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../base.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../../web/test/render";
import { TooltipProvider } from "../../components/overlays/tooltip";
import type { SqlRow } from "../../core/model/base-values";
import type { BaseTable } from "../../data/catalog";
import { BaseLocaleProvider, initBaseLocale } from "../i18n/translate";
import { TableHeader } from "./TableHeader";
import { TableSwitcher } from "./TablePicker";
import { ViewToolbar } from "./ViewToolbar";

function stubGlobal(key: string, value: unknown) {
  const had = Object.hasOwn(globalThis, key);
  const previous = (globalThis as Record<string, unknown>)[key];
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  return {
    [Symbol.dispose]() {
      if (had) {
        Object.defineProperty(globalThis, key, {
          value: previous,
          configurable: true,
          writable: true,
        });
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    },
  };
}

const table: BaseTable = {
  name: "VeryLongMonthlyHouseholdExpensesAndReimbursements2026",
  groupLabel: "Finance",
  description: "Tracks all monthly expenses.",
  rowCount: 2,
  columns: [
    {
      id: "id",
      name: "ID",
      type: "number",
      sqlType: "INTEGER",
      notNull: true,
      primaryKey: true,
      hidden: true,
      options: [],
    },
    {
      id: "title",
      name: "Title",
      type: "text",
      sqlType: "TEXT",
      notNull: false,
      primaryKey: false,
      hidden: false,
      options: [],
    },
  ],
  views: [
    { kind: "table", id: "all", name: "All entries", config: {} },
    { kind: "table", id: "other", name: "Second table", config: {} },
    { kind: "list", id: "list", name: "Entries list", config: { title: "title" } },
  ],
};

it("renders a two-row desktop header and keeps view tabs visible inside a 302 px panel even with a long table name", async () => {
  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, { width: "302px", containerType: "inline-size" });
  const noop = () => {};
  const view = table.views[0]!;

  await using screen = await render(
    <BaseLocaleProvider>
      <TooltipProvider>
        <section className="workbench" data-compact="">
          <TableHeader
            table={table}
            compact
            switcher={<TableSwitcher tables={[table]} active={table} select={noop} create={noop} />}
            canWrite
            writable
            exporting={false}
            exportCsv={noop}
            importCsv={noop}
            showStats={noop}
            changeStructure={noop}
          />
          <ViewToolbar
            table={table}
            views={[view]}
            view={view}
            savingView={false}
            canWrite
            writable
            compact
            columnActions={{
              writable: true,
              canWrite: true,
              editField: noop,
              changeStructure: noop,
              addColumn: noop,
            }}
            selectView={noop}
            findRecords={noop}
            createView={noop}
            editView={noop}
            deleteView={noop}
            addRow={noop}
            onFilter={noop}
            changeSort={noop}
            changeGroup={noop}
          />
        </section>
      </TooltipProvider>
    </BaseLocaleProvider>,
    { container },
  );

  const row1 = container.querySelector<HTMLElement>(".desktop-table-bar")!;
  const row2 = container.querySelector<HTMLElement>(".panel-toolbar")!;
  const tabs = container.querySelector<HTMLElement>(".view-tabs")!;
  expect(row1.getBoundingClientRect().height).toBe(42);
  expect(row2.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    row1.getBoundingClientRect().bottom - 1,
  );
  expect(tabs.getBoundingClientRect().width).toBeGreaterThanOrEqual(60);
  await expect.element(screen.getByRole("button", { name: "All entries" })).toBeVisible();
});

it("merges host sidebar and window actions into TableActionsMenu and applies merged header inset CSS variables", async () => {
  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "460px",
    containerType: "inline-size",
  });
  container.style.setProperty("--bottega-header-inset-left", "36px");
  container.style.setProperty("--bottega-header-inset-right", "68px");
  container.style.setProperty("--bottega-header-height", "40px");
  const noop = () => {};
  const togglePin = vi.fn();
  const openInNewWindow = vi.fn();

  await using screen = await render(
    <BaseLocaleProvider>
      <TooltipProvider>
        <section className="workbench" data-compact="">
          <TableHeader
            table={table}
            compact
            switcher={<TableSwitcher tables={[table]} active={table} select={noop} create={noop} />}
            canWrite
            writable
            exporting={false}
            exportCsv={noop}
            importCsv={noop}
            showStats={noop}
            changeStructure={noop}
            hostPin={{ canToggle: true, pinned: false }}
            onTogglePin={togglePin}
            onOpenInNewWindow={openInNewWindow}
          />
        </section>
      </TooltipProvider>
    </BaseLocaleProvider>,
    { container },
  );

  const bar = container.querySelector<HTMLElement>(".desktop-table-bar")!;
  const style = window.getComputedStyle(bar);
  expect(bar.getBoundingClientRect().height).toBe(40);
  expect(style.paddingLeft).toBe("36px");
  expect(style.paddingRight).toBe("68px");

  // Below the 460 px container query, merged header insets must still win over narrow default padding.
  container.style.width = "380px";
  const narrowMergedStyle = window.getComputedStyle(bar);
  expect(narrowMergedStyle.paddingLeft).toBe("36px");
  expect(narrowMergedStyle.paddingRight).toBe("68px");
  container.style.removeProperty("--bottega-header-inset-left");
  container.style.removeProperty("--bottega-header-inset-right");
  const narrowDefaultStyle = window.getComputedStyle(bar);
  expect(narrowDefaultStyle.paddingLeft).toBe("8px");
  expect(narrowDefaultStyle.paddingRight).toBe("44px");
  container.style.setProperty("--bottega-header-inset-left", "36px");
  container.style.setProperty("--bottega-header-inset-right", "68px");
  container.style.width = "460px";

  await userEvent.click(screen.getByRole("button", { name: "Table actions" }));
  await expect.element(page.getByRole("menuitem", { name: "Add to sidebar" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Open in new window" })).toBeVisible();
  await userEvent.click(page.getByRole("menuitem", { name: "Add to sidebar" }));
  expect(togglePin).toHaveBeenCalledTimes(1);

  await screen.rerender(
    <BaseLocaleProvider>
      <TooltipProvider>
        <section className="workbench" data-compact="">
          <TableHeader
            table={table}
            compact
            switcher={<TableSwitcher tables={[table]} active={table} select={noop} create={noop} />}
            canWrite
            writable
            exporting={false}
            exportCsv={noop}
            importCsv={noop}
            showStats={noop}
            changeStructure={noop}
            hostPin={{ canToggle: true, pinned: true }}
            onTogglePin={togglePin}
            onOpenInNewWindow={openInNewWindow}
          />
        </section>
      </TooltipProvider>
    </BaseLocaleProvider>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Table actions" }));
  await expect.element(page.getByRole("menuitem", { name: "Remove from sidebar" })).toBeVisible();
  await userEvent.click(page.getByRole("menuitem", { name: "Open in new window" }));
  expect(openInNewWindow).toHaveBeenCalledTimes(1);
});

it("selects rows through mobile Workbench, clears selection across view switches, fits at 320 px, and lets Back dismiss sheets first", async () => {
  const rows = [
    { id: 1, title: "Coffee", __base_storage: "it" },
    { id: 2, title: "Lunch", __base_storage: "it" },
  ];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const headers: unknown[] = [];
  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: rows.length }] as unknown as Row[], hasMore: false };
    }
    if (sql.includes("matched_count")) {
      return {
        rows: [{ matched_count: rows.length, r0: 2, r1: 0, r2: 2 }] as unknown as Row[],
        hasMore: false,
      };
    }
    return { rows: rows as unknown as Row[], hasMore: false, tableVersion: "v1" };
  };
  const stubSdk = {
    context: { locale: "en", theme: "light", route: "", canWrite: true },
    ui: {
      routeChanged: async () => {},
      setHeader: async (header: unknown) => {
        headers.push(header);
      },
      togglePin: async () => {},
    },
    db: {
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      return () => group.delete(listener);
    },
  };
  const emit = (event: string, payload?: unknown) => {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  };
  using _sdk = stubGlobal("bottega", stubSdk);
  const { Workbench } = await import("../Workbench");
  const { sdk } = await import("../../data/sdk");
  const stubOn = stubSdk.on;
  const querySpy =
    sdk !== (stubSdk as unknown) ? vi.spyOn(sdk.db, "query").mockImplementation(mockQuery) : null;
  const onSpy =
    sdk !== (stubSdk as unknown)
      ? vi.spyOn(sdk, "on").mockImplementation(stubOn as typeof sdk.on)
      : null;
  using _cleanup = {
    [Symbol.dispose]() {
      querySpy?.mockRestore();
      onSpy?.mockRestore();
    },
  };

  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "320px",
    height: "520px",
    position: "relative",
    display: "flex",
    flexDirection: "column",
  });
  const backToTables = vi.fn();
  const noop = () => {};

  function renderWorkbench(targetView: string, tableOverride = table) {
    return (
      <BaseLocaleProvider>
        <TooltipProvider>
          <Workbench
            table={tableOverride}
            mobileLayout
            nativeHeader
            pin={{ canToggle: true, pinned: false }}
            onTogglePin={noop}
            onBackToTables={backToTables}
            switcher={null}
            changeStructure={noop}
            importCsv={noop}
            revision={1}
            refresh={async () => 1}
            targetView={targetView}
            targetRecord={undefined}
            selectRecord={() => false}
            choose={noop}
            canWrite
            theme="light"
          />
        </TooltipProvider>
      </BaseLocaleProvider>
    );
  }

  await using screen = await render(renderWorkbench("all"), { container });

  // Top action toolbar is replaced by the bottom dock, which fits inside 320 px even in French.
  expect(container.querySelector(".view-actions")).toBeNull();
  await expect.element(screen.getByText("Coffee")).toBeVisible();
  await act(async () => {
    await initBaseLocale("fr");
  });
  const addButtonFr = screen.getByRole("button", { name: "Ajouter une ligne" }).element();
  expect(addButtonFr.getBoundingClientRect().right).toBeLessThanOrEqual(
    container.getBoundingClientRect().right + 1,
  );
  await act(async () => {
    await initBaseLocale("en");
  });

  // Native host headers without native search keep Find in the dock so narrow web retains search.
  await expect.element(screen.getByRole("button", { name: "Find records" })).toBeVisible();

  // Enter selection mode from the real dock, select a real row, and verify Back exits selection even while the checkbox has focus.
  await userEvent.click(screen.getByRole("button", { name: "Select rows" }));
  const rowCheckboxes = container.querySelectorAll<HTMLInputElement>(
    'tbody input[type="checkbox"]',
  );
  expect(rowCheckboxes.length).toBeGreaterThan(0);
  await userEvent.click(rowCheckboxes[0]!);
  await expect.element(screen.getByText("1 row selected")).toBeVisible();
  expect(headers.at(-1)).toMatchObject({ narrow: true, hasOverlay: true });

  rowCheckboxes[0]!.focus();
  await act(() => {
    emit("back");
  });
  expect(backToTables).not.toHaveBeenCalled();
  expect(container.querySelector('[data-pin="selection"]')).toBeNull();

  // Re-select a row, switch to another view, and return to the original view: old checked rows must stay cleared.
  await userEvent.click(screen.getByRole("button", { name: "Select rows" }));
  await userEvent.click(container.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!);
  await expect.element(screen.getByText("1 row selected")).toBeVisible();
  await screen.rerender(renderWorkbench("other"));
  expect(container.querySelector('[data-pin="selection"]')).toBeNull();
  await screen.rerender(renderWorkbench("all"));
  expect(container.querySelector('[data-pin="selection"]')).toBeNull();
  await expect.element(screen.getByRole("button", { name: "Select rows" })).toBeVisible();

  // Long table names clamp to the header wire limit so host header updates stay valid.
  await screen.rerender(renderWorkbench("all", { ...table, name: "T".repeat(250) }));
  expect((headers.at(-1) as { title?: string }).title?.length).toBe(200);

  // Host Back dismisses an open sheet first before leaving the table.
  await act(() => {
    emit("openmenu");
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await act(() => {
    emit("back");
  });
  expect(backToTables).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();

  await act(() => {
    emit("back");
  });
  expect(backToTables).toHaveBeenCalledTimes(1);
});

it("delegates the mobile action dock to the native host when nativeDock is enabled", async () => {
  const longKey = `key  ${"a".repeat(220)}  end`;
  let activeRows: SqlRow[] = [
    { id: 1, title: "Coffee", __base_storage: "it" },
    { id: 2, title: "Lunch", __base_storage: "it" },
  ];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const docks: unknown[] = [];
  const menus: unknown[] = [];
  const headers: unknown[] = [];
  const searches: unknown[] = [];
  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: activeRows.length }] as unknown as Row[], hasMore: false };
    }
    return { rows: activeRows as unknown as Row[], hasMore: false, tableVersion: "v1" };
  };
  const stubSdk = {
    context: { locale: "en", theme: "light", route: "", canWrite: true },
    ui: {
      routeChanged: async () => {},
      setHeader: async (header: unknown) => {
        headers.push(header);
      },
      setDock: async (dock: unknown) => {
        docks.push(dock);
      },
      setMenu: async (menu: unknown) => {
        menus.push(menu);
      },
      setSearch: async (state: unknown) => {
        searches.push(state);
      },
      togglePin: async () => {},
    },
    db: {
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      return () => group.delete(listener);
    },
  };
  const emit = (event: string, payload?: unknown) => {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  };
  using _sdk = stubGlobal("bottega", stubSdk);
  const { Workbench } = await import("../Workbench");
  const { sdk } = await import("../../data/sdk");
  const querySpy =
    sdk !== (stubSdk as unknown) ? vi.spyOn(sdk.db, "query").mockImplementation(mockQuery) : null;
  const onSpy =
    sdk !== (stubSdk as unknown)
      ? vi.spyOn(sdk, "on").mockImplementation(stubSdk.on as typeof sdk.on)
      : null;
  const hadSetHeader = Object.hasOwn(sdk.ui, "setHeader");
  const previousSetHeader = sdk.ui.setHeader;
  const hadSetDock = Object.hasOwn(sdk.ui, "setDock");
  const previousSetDock = sdk.ui.setDock;
  const hadSetMenu = Object.hasOwn(sdk.ui, "setMenu");
  const previousSetMenu = sdk.ui.setMenu;
  const hadSetSearch = Object.hasOwn(sdk.ui, "setSearch");
  const previousSetSearch = sdk.ui.setSearch;
  if (sdk !== (stubSdk as unknown)) {
    (sdk.ui as { setHeader?: (header: unknown) => Promise<void> }).setHeader = stubSdk.ui.setHeader;
    (sdk.ui as { setDock?: (dock: unknown) => Promise<void> }).setDock = stubSdk.ui.setDock;
    (sdk.ui as { setMenu?: (menu: unknown) => Promise<void> }).setMenu = stubSdk.ui.setMenu;
    (sdk.ui as { setSearch?: (state: unknown) => Promise<void> }).setSearch = stubSdk.ui.setSearch;
  }
  using _cleanup = {
    [Symbol.dispose]() {
      querySpy?.mockRestore();
      onSpy?.mockRestore();
      if (sdk !== (stubSdk as unknown)) {
        if (hadSetHeader) {
          (sdk.ui as { setHeader?: unknown }).setHeader = previousSetHeader;
        } else {
          delete (sdk.ui as { setHeader?: unknown }).setHeader;
        }
        if (hadSetDock) {
          (sdk.ui as { setDock?: unknown }).setDock = previousSetDock;
        } else {
          delete (sdk.ui as { setDock?: unknown }).setDock;
        }
        if (hadSetMenu) {
          (sdk.ui as { setMenu?: unknown }).setMenu = previousSetMenu;
        } else {
          delete (sdk.ui as { setMenu?: unknown }).setMenu;
        }
        if (hadSetSearch) {
          (sdk.ui as { setSearch?: unknown }).setSearch = previousSetSearch;
        } else {
          delete (sdk.ui as { setSearch?: unknown }).setSearch;
        }
      }
    },
  };

  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "360px",
    height: "560px",
    position: "relative",
    display: "flex",
    flexDirection: "column",
  });
  const noop = () => {};

  const renderNativeWorkbench = (
    nextTable: BaseTable,
    withNativeSearch: boolean,
    withNativeMenu = false,
  ) => (
    <BaseLocaleProvider>
      <TooltipProvider>
        <Workbench
          table={nextTable}
          mobileLayout
          nativeHeader
          nativeDock
          nativeMenu={withNativeMenu}
          nativeSearch={withNativeSearch}
          pin={{ canToggle: true, pinned: false }}
          onTogglePin={noop}
          onBackToTables={noop}
          switcher={null}
          changeStructure={noop}
          importCsv={noop}
          revision={1}
          refresh={async () => 1}
          targetView="all"
          targetRecord={undefined}
          selectRecord={() => false}
          choose={noop}
          canWrite
          theme="light"
        />
      </TooltipProvider>
    </BaseLocaleProvider>
  );

  // Older mobile hosts (nativeHeader + nativeDock, no nativeSearch) keep Find in the native dock.
  await using screen = await render(renderNativeWorkbench(table, false), { container });

  await expect.element(screen.getByText("Coffee")).toBeVisible();
  expect(container.querySelector(".mobile-dock-wrap")).toBeNull();
  expect(container.querySelector(".mobile-dock-fade")).toBeNull();
  expect(docks.at(-1)).toEqual({
    mode: "actions",
    items: [{ id: "group" }, { id: "find" }, { id: "filter" }, { id: "fields" }, { id: "select" }],
    canAdd: true,
  });

  // Hosts with nativeSearch and nativeMenu move search and More sheet chrome to native components.
  await screen.rerender(renderNativeWorkbench(table, true, true));
  expect(headers.at(-1)).toMatchObject({
    narrow: true,
    supportsNativeSearch: true,
    supportsNativeMenu: true,
  });
  expect(menus.at(-1)).toEqual({
    mode: "table",
    tableName: table.name,
    description: table.description,
    canSwitchTable: true,
    canWrite: true,
    writable: true,
  });
  expect(docks.at(-1)).toEqual({
    mode: "actions",
    items: [{ id: "group" }, { id: "filter" }, { id: "fields" }, { id: "select" }],
    canAdd: true,
  });

  // With nativeMenu enabled, openmenu no longer mounts the WebView MobileMoreSheet, while menuaction opens and replaces read-only dialogs.
  await act(() => {
    emit("openmenu");
  });
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();

  await act(() => {
    emit("menuaction", "column-stats");
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();

  await act(() => {
    emit("menuaction", "rename-table");
  });
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();

  // Conflicting menu actions must not discard an unfinished row draft in an open editor dialog.
  await act(() => {
    emit("dockaction", "add");
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const draftField = page.getByRole("dialog").getByRole("textbox").first();
  await userEvent.type(draftField, "Draft entry");

  await act(() => {
    emit("menuaction", "column-stats");
    emit("menuaction", "rename-table");
    emit("menuaction", "switch-table");
  });
  await expect.element(draftField).toHaveValue("Draft entry");
  expect(document.querySelectorAll('[role="dialog"][data-state="open"]')).toHaveLength(1);

  await act(() => {
    emit("back");
  });
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();

  // Native search commands query matching rows over the bridge, hide the dock, and open selected rows.
  await act(() => {
    emit("searchcommand", { kind: "query", requestId: 1, query: "cof", offset: 0, limit: 50 });
  });
  await vi.waitFor(() => {
    expect(searches.at(-1)).toMatchObject({
      requestId: 1,
      tableName: table.name,
      query: "cof",
      offset: 0,
      hasMore: false,
      canAdd: true,
    });
  });
  expect(docks.at(-1)).toEqual({ mode: "hidden" });
  const firstItem = (searches.at(-1) as { items: Array<{ id: string; title: string }> }).items[0]!;
  expect(firstItem.title).toBe("Coffee");
  await act(() => {
    emit("searchcommand", { kind: "select", rowId: firstItem.id });
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await act(() => {
    emit("back");
  });
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();
  expect(docks.at(-1)).toMatchObject({ mode: "actions", canAdd: true });

  // Long primary keys with repeated spaces round-trip through opaque search tokens.
  const textKeyTable: BaseTable = {
    ...table,
    name: "Notes",
    columns: [
      { ...table.columns[0]!, id: "slug", name: "slug", type: "text", sqlType: "TEXT" },
      table.columns[1]!,
    ],
  };
  activeRows = [{ slug: longKey, title: "Long Key Row", __base_storage: "tt" }];
  await screen.rerender(renderNativeWorkbench(textKeyTable, true));
  await act(() => {
    emit("searchcommand", { kind: "query", requestId: 2, query: "long", offset: 0, limit: 50 });
  });
  await vi.waitFor(() => {
    expect(searches.at(-1)).toMatchObject({ requestId: 2, tableName: "Notes" });
  });
  const longKeyItem = (searches.at(-1) as { items: Array<{ id: string; title: string }> })
    .items[0]!;
  expect(longKeyItem.id.length).toBeLessThan(32);
  await act(() => {
    emit("searchcommand", { kind: "select", rowId: longKeyItem.id });
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const longKeyDialog = page.getByRole("dialog").element();
  const longKeyInputs = Array.from(
    longKeyDialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
    (field) => field.value,
  );
  expect(longKeyInputs).toContain("Long Key Row");
  await act(() => {
    emit("back");
  });

  // On keyless tables, a replacement first page arriving before select must still open the tapped row.
  const keylessTable: BaseTable = {
    ...table,
    name: "Keyless",
    columns: [{ ...table.columns[1]!, primaryKey: false }],
  };
  activeRows = [{ title: "Alpha Keyless", __base_storage: "t" }];
  await screen.rerender(renderNativeWorkbench(keylessTable, true));
  await act(() => {
    emit("searchcommand", { kind: "query", requestId: 3, query: "a", offset: 0, limit: 50 });
  });
  await vi.waitFor(() => {
    expect(searches.at(-1)).toMatchObject({ requestId: 3, tableName: "Keyless" });
  });
  const alphaItem = (searches.at(-1) as { items: Array<{ id: string; title: string }> }).items[0]!;
  activeRows = [{ title: "Beta Replacement", __base_storage: "t" }];
  await act(() => {
    emit("searchcommand", { kind: "query", requestId: 4, query: "b", offset: 0, limit: 50 });
  });
  await vi.waitFor(() => {
    expect(searches.at(-1)).toMatchObject({ requestId: 4, tableName: "Keyless" });
  });
  await act(() => {
    emit("searchcommand", { kind: "select", rowId: alphaItem.id });
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const keylessDialog = page.getByRole("dialog").element();
  const keylessText = [
    keylessDialog.textContent ?? "",
    ...Array.from(
      keylessDialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
      (field) => field.value,
    ),
  ].join(" ");
  expect(keylessText).toContain("Alpha Keyless");
  expect(keylessText).not.toContain("Beta Replacement");
  await act(() => {
    emit("back");
  });

  // Restore original table for rapid dock-action checks.
  activeRows = [
    { id: 1, title: "Coffee", __base_storage: "it" },
    { id: 2, title: "Lunch", __base_storage: "it" },
  ];
  await screen.rerender(renderNativeWorkbench(table, true));

  // Two rapid dock actions arriving before React commits must not stack two dialogs.
  await act(() => {
    emit("dockaction", "fields");
    emit("dockaction", "add");
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(document.querySelectorAll('[role="dialog"][data-state="open"]')).toHaveLength(1);
  expect(docks.at(-1)).toEqual({ mode: "hidden" });

  // A follow-up dock tap arriving after commit while the sheet is still open is also ignored.
  await act(() => {
    emit("dockaction", "add");
  });
  expect(document.querySelectorAll('[role="dialog"][data-state="open"]')).toHaveLength(1);

  await act(() => {
    emit("back");
  });
  expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();
  expect(docks.at(-1)).toMatchObject({ mode: "actions", canAdd: true });

  // Entering selection mode transitions the native dock to selection mode with live count.
  await act(() => {
    emit("dockaction", "select");
  });
  expect(docks.at(-1)).toEqual({ mode: "selection", count: 0 });
  await userEvent.click(container.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!);
  expect(docks.at(-1)).toEqual({ mode: "selection", count: 1 });

  await act(() => {
    emit("dockaction", "selection-clear");
  });
  expect(docks.at(-1)).toMatchObject({ mode: "actions", canAdd: true });
});
