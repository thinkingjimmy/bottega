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
import type { SqlRow, SqlValue } from "../../core/model/base-values";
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

  // Unfocused Base merged header dims cleanly, delivers the final false when gaining focus,
  // and never leaves local hover stuck after focus or host-hover handoff.
  const hoverReports: boolean[] = [];
  const renderMergedHeader = (headerUnfocused: boolean, headerHoveredByHost: boolean) => (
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
            headerUnfocused={headerUnfocused}
            headerHoveredByHost={headerHoveredByHost}
            onHeaderHover={(hovered) => hoverReports.push(hovered)}
          />
          <div data-testid="base-body-sink" style={{ height: "120px" }} />
        </section>
      </TooltipProvider>
    </BaseLocaleProvider>
  );

  const row = () => container.querySelector<HTMLElement>(".desktop-table-bar .table-header-row")!;
  const expectRowOpacity = async (expected: number) => {
    await vi.waitFor(() => {
      for (const anim of document.getAnimations()) anim.finish();
      expect(Number.parseFloat(getComputedStyle(row()).opacity)).toBeCloseTo(expected, 2);
    });
  };

  try {
    document.documentElement.setAttribute("data-header-unfocused", "true");
    await screen.rerender(renderMergedHeader(true, false));
    (document.activeElement as HTMLElement | null)?.blur?.();
    await userEvent.hover(screen.getByTestId("base-body-sink"));
    await expectRowOpacity(0.45);

    // Hover header -> focus card -> move into body -> unfocus card: final false must be reported and row must re-dim.
    await userEvent.hover(bar);
    await expectRowOpacity(1);
    expect(hoverReports).toEqual([true]);

    document.documentElement.removeAttribute("data-header-unfocused");
    await screen.rerender(renderMergedHeader(false, false));
    expect(hoverReports).toEqual([true, false]);

    await userEvent.hover(screen.getByTestId("base-body-sink"));
    document.documentElement.setAttribute("data-header-unfocused", "true");
    await screen.rerender(renderMergedHeader(true, false));
    await expectRowOpacity(0.45);

    // Horizontal exit onto host overlay cancelled by headerHoveredByHost must not keep data-local-hover stuck once host hover ends.
    await userEvent.hover(bar);
    expect(bar.getAttribute("data-local-hover")).toBe("true");
    const barRect = bar.getBoundingClientRect();
    bar.dispatchEvent(
      new PointerEvent("pointerout", {
        bubbles: true,
        clientX: barRect.right + 10,
        clientY: barRect.top + 10,
      }),
    );
    document.documentElement.setAttribute("data-header-hovered", "true");
    await screen.rerender(renderMergedHeader(true, true));
    expect(bar.getAttribute("data-local-hover")).toBeNull();
    expect(hoverReports.at(-1)).toBe(false);

    await userEvent.hover(screen.getByTestId("base-body-sink"));
    document.documentElement.removeAttribute("data-header-hovered");
    await screen.rerender(renderMergedHeader(true, false));
    await expectRowOpacity(0.45);
  } finally {
    document.documentElement.removeAttribute("data-header-unfocused");
    document.documentElement.removeAttribute("data-header-hovered");
  }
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

it("persists desktop row height and gallery sort across ViewEditor and column resize, and keeps read-only changes session-local", async () => {
  const rows = [
    { id: 1, title: "Bravo", media: "[]", __base_storage: "itt" },
    { id: 2, title: "Alpha", media: "[]", __base_storage: "itt" },
  ];
  const queriedSql: string[] = [];
  const execCalls: Array<{ sql: string; params: SqlValue[] }> = [];

  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    queriedSql.push(sql);
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: rows.length }] as unknown as Row[], hasMore: false };
    }
    if (sql.includes("matched_count")) {
      return {
        rows: [{ matched_count: rows.length, r0: 2, r1: 0, r2: 2 }] as unknown as Row[],
        hasMore: false,
      };
    }
    return {
      rows: rows as unknown as Row[],
      hasMore: false,
      tableVersion: "v1",
      recordIdentity: {
        tableId: "tbl-views",
        tableEpoch: 0,
        rowRevisions: rows.map((r) => `0:${r.id}`),
      },
    };
  };
  let liveTable: BaseTable = {
    name: "Catalog",
    tableId: "tbl-views",
    description: "Catalog items",
    rowCount: rows.length,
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
      {
        id: "media",
        name: "Media",
        type: "attachment",
        sqlType: "TEXT",
        notNull: false,
        primaryKey: false,
        hidden: false,
        options: [],
      },
    ],
    views: [
      {
        kind: "table",
        id: "grid",
        name: "Grid",
        config: { mediaAspect: "16:9", orderColumn: "id" },
      },
      {
        kind: "gallery",
        id: "wall",
        name: "Wall",
        config: { image: "media", title: "title" },
      },
    ],
  };

  const mockExec = async (sql: string, params: SqlValue[] = []) => {
    execCalls.push({ sql, params });
    if (sql.includes("INSERT INTO _base_views")) {
      const [id, _tableName, name, kind, configJson] = params;
      const parsedConfig = JSON.parse(String(configJson)) as Record<string, unknown>;
      liveTable = {
        ...liveTable,
        views: liveTable.views.map((v) =>
          v.id === id
            ? ({
                ...v,
                name: String(name),
                kind: kind as typeof v.kind,
                config: {
                  ...parsedConfig,
                  ...(v.kind === "table" && v.config.columnWidths
                    ? { columnWidths: v.config.columnWidths }
                    : {}),
                },
              } as typeof v)
            : v,
        ),
      };
    } else if (sql.includes("json_patch(config, json_object('columnWidths'")) {
      const [column, width, id] = params;
      liveTable = {
        ...liveTable,
        views: liveTable.views.map((v) =>
          v.id === id && v.kind === "table"
            ? {
                ...v,
                config: {
                  ...v.config,
                  columnWidths: { ...v.config.columnWidths, [String(column)]: Number(width) },
                },
              }
            : v,
        ),
      };
    }
    return { changes: 1, lastInsertRowid: 0 };
  };

  const stubSdk = {
    context: { locale: "en", theme: "light", route: "", canWrite: true },
    ui: {
      routeChanged: async () => {},
      togglePin: async () => {},
    },
    db: {
      query: mockQuery,
      exec: mockExec,
    },
    on: () => () => {},
  };
  using _sdk = stubGlobal("bottega", stubSdk);
  const { Workbench } = await import("../Workbench");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _execSpy = vi.spyOn(sdk.db, "exec").mockImplementation(mockExec);

  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "760px",
    height: "480px",
    display: "flex",
    flexDirection: "column",
  });
  const noop = () => {};
  let currentViewId = "grid";
  let currentRevision = 1;
  const renderBench = (canWrite: boolean) => (
    <BaseLocaleProvider>
      <TooltipProvider>
        <Workbench
          table={liveTable}
          switcher={null}
          changeStructure={noop}
          importCsv={noop}
          revision={currentRevision}
          refresh={async () => {
            currentRevision += 1;
            return currentRevision;
          }}
          targetView={currentViewId}
          targetRecord={undefined}
          selectRecord={() => false}
          choose={(id) => {
            currentViewId = id;
          }}
          canWrite={canWrite}
          theme="light"
        />
      </TooltipProvider>
    </BaseLocaleProvider>
  );

  await using screen = await render(renderBench(true), { container });
  await expect.element(screen.getByText("Bravo")).toBeVisible();

  // 1. Desktop row height switch persists rowHeight="tall" into _base_views.
  await userEvent.click(screen.getByRole("button", { name: "Row height" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: /Tall/ }));
  await expect.poll(() => execCalls.length).toBe(1);
  expect(JSON.parse(String(execCalls[0]?.params[4]))).toMatchObject({
    rowHeight: "tall",
    mediaAspect: "16:9",
    orderColumn: "id",
  });
  await screen.rerender(renderBench(true));
  expect(container.querySelector(".table-content")?.getAttribute("data-row-height")).toBe("tall");

  // 2. Renaming the table view via ViewEditor preserves rowHeight, mediaAspect, and orderColumn.
  await userEvent.click(screen.getByRole("button", { name: "View actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Edit view" }));
  const viewNameInput = page.getByRole("dialog").getByLabelText("View name");
  await userEvent.fill(viewNameInput, "Renamed Grid");
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Save" }));
  await expect.poll(() => execCalls.length).toBe(2);
  expect(JSON.parse(String(execCalls[1]?.params[4]))).toMatchObject({
    rowHeight: "tall",
    mediaAspect: "16:9",
    orderColumn: "id",
  });
  await screen.rerender(renderBench(true));

  // 3. Column resize (via keyboard on resize handle) preserves rowHeight.
  const resizeHandle = container.querySelector<HTMLElement>('[aria-label="Resize Title"]')!;
  resizeHandle.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => execCalls.length).toBe(3);
  await screen.rerender(renderBench(true));
  expect(liveTable.views[0]?.kind === "table" && liveTable.views[0].config.rowHeight).toBe("tall");
  expect(
    liveTable.views[0]?.kind === "table" && liveTable.views[0].config.columnWidths?.title,
  ).toBeGreaterThan(0);

  // 4. Gallery independent sorting persists and survives ViewEditor rename.
  currentViewId = "wall";
  await screen.rerender(renderBench(true));
  await userEvent.click(screen.getByRole("button", { name: "Sort by" }));
  await userEvent.click(page.getByRole("menuitem", { name: /Title/ }));
  await expect.poll(() => execCalls.length).toBe(4);
  expect(JSON.parse(String(execCalls[3]?.params[4]))).toMatchObject({
    sort: [{ column: "title", dir: "asc" }],
  });
  await screen.rerender(renderBench(true));
  await expect
    .poll(() => queriedSql.some((sql) => sql.includes('ORDER BY "title" ASC')))
    .toBe(true);

  await userEvent.click(screen.getByRole("button", { name: "View actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Edit view" }));
  const galleryNameInput = page.getByRole("dialog").getByLabelText("View name");
  await userEvent.fill(galleryNameInput, "Sorted Wall");
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Save" }));
  await expect.poll(() => execCalls.length).toBe(5);
  expect(JSON.parse(String(execCalls[4]?.params[4]))).toMatchObject({
    sort: [{ column: "title", dir: "asc" }],
  });

  // 5. Read-only mode changes row height in-session via overrides without calling sdk.db.exec.
  currentViewId = "grid";
  execCalls.length = 0;
  await screen.rerender(renderBench(false));
  await userEvent.click(screen.getByRole("button", { name: "Row height" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: /Extra tall/ }));
  expect(container.querySelector(".table-content")?.getAttribute("data-row-height")).toBe(
    "extraTall",
  );
  expect(execCalls).toHaveLength(0);
});

it("exposes mobile 4-tier row height in fields sheet, gallery sort in mobile dock, and multiline RowEditor/RowDetails", async () => {
  const rows = [{ id: 1, title: "Line A\nLine B", media: "[]", __base_storage: "itt" }];
  const docks: unknown[] = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const execCalls: Array<{ sql: string; params: SqlValue[] }> = [];

  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: rows.length }] as unknown as Row[], hasMore: false };
    }
    return {
      rows: rows as unknown as Row[],
      hasMore: false,
      tableVersion: "v1",
      recordIdentity: {
        tableId: "tbl-mob",
        tableEpoch: 0,
        rowRevisions: ["0:1"],
        records: [{ key: "item-1", revision: 1 }],
      },
    };
  };
  const mockExec = async (sql: string, params: SqlValue[] = []) => {
    execCalls.push({ sql, params });
    return { changes: 1, lastInsertRowid: 0 };
  };
  const mockOn = (event: string, listener: (...args: unknown[]) => void) => {
    const group = listeners.get(event) ?? new Set();
    group.add(listener);
    listeners.set(event, group);
    return () => group.delete(listener);
  };
  const emit = (event: string, payload?: unknown) => {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  };
  const stubSdk = {
    context: { locale: "en", theme: "light", route: "", canWrite: true },
    ui: {
      routeChanged: async () => {},
      setHeader: async () => {},
      setDock: async (dock: unknown) => {
        docks.push(dock);
      },
      togglePin: async () => {},
    },
    db: {
      query: mockQuery,
      exec: mockExec,
    },
    on: mockOn,
  };
  using _sdk = stubGlobal("bottega", stubSdk);
  const { Workbench } = await import("../Workbench");
  const { RowDetails, RowEditor } = await import("../editors/RowEditor");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _execSpy = vi.spyOn(sdk.db, "exec").mockImplementation(mockExec);
  using _onSpy = vi.spyOn(sdk, "on").mockImplementation(mockOn as typeof sdk.on);
  const hadSetDock = Object.hasOwn(sdk.ui, "setDock");
  const previousSetDock = sdk.ui.setDock;
  (sdk.ui as { setDock?: (dock: unknown) => Promise<void> }).setDock = async (dock) => {
    docks.push(dock);
  };
  using _restoreDock = {
    [Symbol.dispose]() {
      if (hadSetDock) {
        (sdk.ui as { setDock?: unknown }).setDock = previousSetDock;
      } else {
        delete (sdk.ui as { setDock?: unknown }).setDock;
      }
    },
  };

  const questions: unknown[] = [];
  const previousAskBase = sdk.ui.askBase;
  sdk.ui.askBase = async (question) => {
    questions.push(question);
  };
  using _restoreAsk = {
    [Symbol.dispose]() {
      if (previousAskBase) sdk.ui.askBase = previousAskBase;
      else delete sdk.ui.askBase;
    },
  };

  const mobileTable: BaseTable = {
    name: "Items",
    tableId: "tbl-mob",
    description: "Mobile test",
    rowCount: 1,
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
      {
        id: "media",
        name: "Media",
        type: "attachment",
        sqlType: "TEXT",
        notNull: false,
        primaryKey: false,
        hidden: false,
        options: [],
      },
    ],
    views: [
      { kind: "table", id: "grid", name: "Grid", config: {} },
      { kind: "gallery", id: "wall", name: "Wall", config: { image: "media", title: "title" } },
    ],
  };

  const container = document.createElement("div");
  Object.assign(container.style, {
    width: "390px",
    height: "560px",
    position: "relative",
    display: "flex",
    flexDirection: "column",
  });
  const noop = () => {};
  const renderMobile = (targetView: string, nativeDock = false) => (
    <BaseLocaleProvider>
      <TooltipProvider>
        <Workbench
          table={mobileTable}
          mobileLayout
          nativeHeader
          nativeDock={nativeDock}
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

  await using screen = await render(renderMobile("grid", false), { container });
  await expect.element(screen.getByText(/Line A/)).toBeVisible();
  expect(container.querySelectorAll(".mobile-dock-bar")).toHaveLength(1);

  await userEvent.click(screen.getByRole("button", { name: "Select rows" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Select row 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Ask agent" }));
  expect(questions).toEqual([
    {
      tableId: "tbl-mob",
      query: { fields: ["title", "media"] },
      records: [{ key: "item-1", revision: 1 }],
    },
  ]);
  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await userEvent.click(screen.getByRole("button", { name: "Ask agent" }));
  expect(questions[1]).toEqual({ tableId: "tbl-mob", query: { fields: ["title", "media"] } });

  // Mobile fields sheet embeds the 4-button >=44px row-height radiogroup at the top.
  await userEvent.click(screen.getByRole("button", { name: "Fields" }));
  const radioGroup = page.getByRole("radiogroup", { name: "Row height" }).element();
  const radios = Array.from(radioGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  expect(radios).toHaveLength(4);
  for (const radio of radios) {
    expect(radio.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
  await userEvent.click(page.getByRole("radio", { name: /Tall.*120px/ }));
  await expect.poll(() => execCalls.length).toBe(1);
  expect(JSON.parse(String(execCalls[0]?.params[4]))).toMatchObject({ rowHeight: "tall" });
  await userEvent.keyboard("{Escape}");

  // Gallery exposes the sort slot in the mobile native dock without modifying baseRoutes.ts.
  await screen.rerender(renderMobile("wall", true));
  await expect
    .poll(() => {
      const last = docks.at(-1) as { mode?: string; items?: Array<{ id: string }> } | undefined;
      return last?.mode === "actions" && last.items?.some((item) => item.id === "sort");
    })
    .toBe(true);
  await act(() => {
    emit("dockaction", "sort");
  });
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Title" }));
  await expect.poll(() => execCalls.length).toBe(2);
  expect(JSON.parse(String(execCalls[1]?.params[4]))).toMatchObject({
    sort: [{ column: "title", dir: "asc" }],
  });

  // RowEditor uses adaptive <textarea> for non-binary text and RowDetails preserves pre-wrap.
  const savedForm: SqlRow[] = [];
  {
    await using _editorScreen = await render(
      <BaseLocaleProvider>
        <RowEditor
          columns={mobileTable.columns}
          onSave={async (values) => {
            savedForm.push(values);
          }}
          onClose={noop}
        />
      </BaseLocaleProvider>,
    );
    const editorDialog = page.getByRole("dialog");
    await expect.element(editorDialog).toBeVisible();
    const formTextarea = editorDialog.getByLabelText("Title").element();
    expect(formTextarea.tagName).toBe("TEXTAREA");
    await userEvent.type(formTextarea, "First line{Enter}Second line");
    await userEvent.click(editorDialog.getByRole("button", { name: "Save" }));
    await expect.poll(() => savedForm.at(-1)).toEqual({ title: "First line\nSecond line" });
  }

  // RowEditor keeps binary BLOB fields on a single-line Base64 <input> even though RowEditor maps binary columns to text.
  {
    const blobColumn = {
      id: "payload",
      name: "Payload",
      type: "text" as const,
      sqlType: "BLOB",
      notNull: false,
      primaryKey: false,
      hidden: false,
      options: [],
    };
    await using _binaryScreen = await render(
      <BaseLocaleProvider>
        <RowEditor
          columns={[...mobileTable.columns, blobColumn]}
          row={{
            id: "1",
            values: { id: 1, title: "Plain", media: "[]", payload: "AQID" },
            key: [{ column: "id", storage: "integer", value: 1 }],
            snapshot: [
              { column: "id", storage: "integer", value: 1 },
              { column: "title", storage: "text", value: "Plain" },
              { column: "media", storage: "text", value: "[]" },
              { column: "payload", storage: "blob", value: "AQID" },
            ],
          }}
          onSave={async () => {}}
          onClose={noop}
        />
      </BaseLocaleProvider>,
    );
    const binaryDialog = page.getByRole("dialog");
    await expect.element(binaryDialog).toBeVisible();
    const payloadControl = binaryDialog.getByLabelText("Payload").element();
    expect(payloadControl.tagName).toBe("INPUT");
    expect(binaryDialog.getByLabelText("Title").element().tagName).toBe("TEXTAREA");
    await expect.element(binaryDialog.getByText("Enter the binary value in Base64.")).toBeVisible();
  }

  await using _detailsScreen = await render(
    <BaseLocaleProvider>
      <RowDetails
        columns={mobileTable.columns}
        row={{
          id: "1",
          values: { id: 1, title: "Line A\nLine B", media: "[]" },
          key: [{ column: "id", storage: "integer", value: 1 }],
          snapshot: [
            { column: "id", storage: "integer", value: 1 },
            { column: "title", storage: "text", value: "Line A\nLine B" },
            { column: "media", storage: "text", value: "[]" },
          ],
        }}
        onClose={noop}
      />
    </BaseLocaleProvider>,
  );
  const detailsDialog = page.getByRole("dialog");
  await expect.element(detailsDialog).toBeVisible();
  const dd = detailsDialog.getByText(/Line A/).element();
  expect(window.getComputedStyle(dd).whiteSpace).toBe("pre-wrap");
});
