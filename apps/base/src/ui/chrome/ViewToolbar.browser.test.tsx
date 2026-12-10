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
import { TableActionsMenu, TableDescriptionInfo } from "./TableHeader";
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

it("keeps view tabs visible inside a 302 px panel even with a long table name", async () => {
  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, { width: "302px", containerType: "inline-size" });
  const noop = () => {};
  const view = table.views[0]!;

  await using screen = await render(
    <BaseLocaleProvider>
      <TooltipProvider>
        <section className="workbench" data-compact="">
          <ViewToolbar
            table={table}
            views={[view]}
            view={view}
            savingView={false}
            canWrite
            writable
            compact
            heading={table.name}
            leading={
              <div className="panel-table-controls">
                <TableSwitcher tables={[table]} active={table} select={noop} create={noop} />
                <TableDescriptionInfo description={table.description} />
                <TableActionsMenu
                  canWrite
                  writable
                  exporting={false}
                  exportCsv={noop}
                  importCsv={noop}
                  showStats={noop}
                  changeStructure={noop}
                  compact
                />
              </div>
            }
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

  const tabs = container.querySelector<HTMLElement>(".view-tabs")!;
  expect(tabs.getBoundingClientRect().width).toBeGreaterThanOrEqual(60);
  await expect.element(screen.getByRole("button", { name: "All entries" })).toBeVisible();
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
  const rows = [
    { id: 1, title: "Coffee", __base_storage: "it" },
    { id: 2, title: "Lunch", __base_storage: "it" },
  ];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const docks: unknown[] = [];
  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("COUNT(*)")) {
      return { rows: [{ count: rows.length }] as unknown as Row[], hasMore: false };
    }
    return { rows: rows as unknown as Row[], hasMore: false, tableVersion: "v1" };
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
  const hadSetDock = Object.hasOwn(sdk.ui, "setDock");
  const previousSetDock = sdk.ui.setDock;
  if (sdk !== (stubSdk as unknown)) {
    (sdk.ui as { setDock?: (dock: unknown) => Promise<void> }).setDock = stubSdk.ui.setDock;
  }
  using _cleanup = {
    [Symbol.dispose]() {
      querySpy?.mockRestore();
      onSpy?.mockRestore();
      if (sdk !== (stubSdk as unknown)) {
        if (hadSetDock) {
          (sdk.ui as { setDock?: unknown }).setDock = previousSetDock;
        } else {
          delete (sdk.ui as { setDock?: unknown }).setDock;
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

  await using screen = await render(
    <BaseLocaleProvider>
      <TooltipProvider>
        <Workbench
          table={table}
          mobileLayout
          nativeHeader
          nativeDock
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
    </BaseLocaleProvider>,
    { container },
  );

  await expect.element(screen.getByText("Coffee")).toBeVisible();
  expect(container.querySelector(".mobile-dock-wrap")).toBeNull();
  expect(container.querySelector(".mobile-dock-fade")).toBeNull();
  expect(docks.at(-1)).toEqual({
    mode: "actions",
    items: [{ id: "group" }, { id: "find" }, { id: "filter" }, { id: "fields" }, { id: "select" }],
    canAdd: true,
  });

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
