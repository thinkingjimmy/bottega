/**
 * [INPUT]: The real Base table, its DOM viewport, rich-media Lightbox/ResilientVideo, and a paged project data fixture.
 * [OUTPUT]: Checks virtual scroll editing, committed-following sequential edits, four-tier row heights, compact multiline protection, rich-media cells, SelectCellMenu, Lightbox download/remove/undo, and ResilientVideo recovery.
 * [POS]: Browser coverage for Base table focus, editing, rich media, layout, and virtual rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render, stubGlobal } from "../../../../web/test/render";
import type { BaseColumn, SqlRow, SqlValue } from "../../core/model/base-values";
import type { TableRowHeight } from "../../core/model/views";
import type { UpdateRowInput, UpdateRowResult } from "../../data/sdk";
import { BaseLocaleProvider, initBaseLocale } from "../i18n/translate";
import "../../base.css";

const column = (id: string, name: string): BaseColumn => ({
  id,
  name,
  type: "text",
  sqlType: "TEXT",
  notNull: true,
  primaryKey: false,
  hidden: false,
  options: [],
});

it("keeps the edited row mounted during a scroll and restores the next cell's focus after saving", async () => {
  const rows = Array.from({ length: 140 }, (_, index) => ({
    id: index + 1,
    name: `Row ${index + 1}`,
    details: `Details ${index + 1}`,
    __base_storage: "itt",
  }));
  const query = async <Row extends SqlRow>(
    _sql: string,
    _params: SqlValue[] = [],
    page?: { limit?: number; offset?: number; withRecordIdentity?: string },
  ) => {
    const offset = page?.offset ?? 0;
    const end = offset + (page?.limit ?? rows.length);
    const slice = rows.slice(offset, end);
    return {
      rows: slice as unknown as Row[],
      hasMore: end < rows.length,
      tableVersion: "v1",
      ...(page?.withRecordIdentity
        ? {
            recordIdentity: {
              tableId: "tbl-expenses",
              tableEpoch: 0,
              rowRevisions: slice.map((item) => `0:${item.id}`),
            },
          }
        : {}),
    };
  };
  using _sdk = stubGlobal("bottega", {
    db: {
      query,
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
      async updateRow(input: UpdateRowInput): Promise<UpdateRowResult> {
        const keyPart = input.key[0];
        const row = keyPart?.storage === "integer" && rows.find(({ id }) => id === keyPart.value);
        if (!row) return { status: "row_not_found" };
        for (const col of input.columns) {
          if (col.column === "name") row.name = String(col.next.value ?? "");
          if (col.column === "details") row.details = String(col.next.value ?? "");
        }
        return {
          status: "updated",
          committed: {
            key: input.key,
            recordRevision: input.recordRevision,
            cells: Object.fromEntries(
              input.columns.map((col) => [
                col.column,
                { storage: "text" as const, value: col.next.value },
              ]),
            ),
          },
        };
      },
    },
  });
  const { TableView } = await import("./TableView");
  await initBaseLocale("en");
  const table = {
    name: "Expenses",
    tableId: "tbl-expenses",
    description: "Expenses",
    rowCount: rows.length,
    columns: [
      { ...column("id", "ID"), type: "number" as const, sqlType: "INTEGER", primaryKey: true },
      column("name", "Name"),
      column("details", "Details"),
    ],
    views: [],
  };
  const noop = () => {};
  function Grid() {
    const [revision, setRevision] = useState(0);
    const next = useRef(0);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={revision}
          view={{ kind: "table", id: "expenses", name: "Expenses", config: {} }}
          writable
          savingView={false}
          overlay={(rows) => rows}
          edit={noop}
          remove={noop}
          refresh={async () => {
            const value = ++next.current;
            setRevision(value);
            return value;
          }}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable: true,
            canWrite: true,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </BaseLocaleProvider>
    );
  }

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "480px",
    height: "280px",
  });
  await using screen = await render(<Grid />, { container });
  await userEvent.click(screen.getByRole("button", { name: "Name: Row 1", exact: true }));
  const name = screen.getByRole("textbox", { name: "Name", exact: true });
  await expect.element(name).toHaveFocus();
  await userEvent.fill(name, "First expense");
  const viewport = screen.getByRole("region", { name: "Expenses" }).element();
  await act(() => {
    viewport.scrollTop = viewport.scrollHeight;
  });
  await expect
    .element(screen.getByRole("button", { name: "Name: Row 102", exact: true }))
    .toBeInTheDocument();
  await expect.element(name).toHaveFocus();
  await expect.element(name).toHaveValue("First expense");

  await userEvent.keyboard("{Tab}");
  const details = screen.getByRole("textbox", { name: "Details" });
  await expect.element(details).toHaveFocus();
  await expect.element(details).toHaveValue("Details 1");
  expect(rows[0]?.name).toBe("First expense");
  expect(rows[101]?.name).toBe("Row 102");
});

it("keeps the first column calculation clickable when the row count merges into the summary bar", async () => {
  const rows = [
    { id: 1, name: "Coffee", amount: 12.9, __base_storage: "itf" },
    { id: 2, name: "Lunch", amount: 26, __base_storage: "iti" },
  ];
  const mockQuery = async <Row extends SqlRow>(sql: string) => {
    if (sql.includes("matched_count")) {
      return {
        rows: [{ matched_count: 2, r0: 12345.67, r1: 2, r2: 0, r3: 2 }] as unknown as Row[],
        hasMore: false,
      };
    }
    return { rows: rows as unknown as Row[], hasMore: false, tableVersion: "v1" };
  };
  using _sdk = stubGlobal("bottega", {
    db: {
      query: mockQuery,
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
    },
  });
  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  await initBaseLocale("en");
  const table = {
    name: "Ledger",
    description: "Daily ledger",
    rowCount: rows.length,
    columns: [
      column("name", "Item"),
      { ...column("amount", "Amount"), type: "number" as const, sqlType: "REAL" },
    ],
    views: [],
  };
  let chosen: { column: string; value: string | null } | undefined;
  const noop = () => {};
  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "520px",
    height: "280px",
  });
  await using screen = await render(
    <BaseLocaleProvider>
      <TableView
        table={table}
        revision={1}
        view={{ kind: "table", id: "all", name: "All", config: {} }}
        writable
        savingView={false}
        overlay={(items) => items}
        edit={noop}
        remove={noop}
        refresh={async () => 1}
        changeSort={noop}
        changeWidth={noop}
        changeCalculation={(col, value) => {
          chosen = { column: col, value };
        }}
        footerRowCount={{ value: rows.length, label: "2 rows" }}
        columnActions={{
          writable: true,
          canWrite: true,
          editField: noop,
          changeStructure: noop,
          addColumn: noop,
        }}
      />
    </BaseLocaleProvider>,
    { container },
  );

  await expect.element(screen.getByText("2 rows")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Item, Calculate", exact: true }));
  await userEvent.click(screen.getByRole("option", { name: /Filled/ }));
  expect(chosen).toEqual({ column: "name", value: "filled" });

  // Keep the merged summary footer flush at the bottom of the container even under horizontal overflow,
  // sync horizontal scrolling from both grid and footer, and avoid bogus scroll under a classic vertical gutter.
  const narrow = document.createElement("div");
  Object.assign(narrow.style, {
    display: "flex",
    flexDirection: "column",
    width: "220px",
    height: "240px",
  });
  await using narrowScreen = await render(
    <BaseLocaleProvider>
      <TableView
        table={table}
        revision={1}
        view={{ kind: "table", id: "all", name: "All", config: {} }}
        writable
        savingView={false}
        overlay={(items) => items}
        edit={noop}
        remove={noop}
        refresh={async () => 1}
        changeSort={noop}
        changeWidth={noop}
        changeCalculation={noop}
        footerRowCount={{ value: rows.length, label: "2 rows" }}
        columnActions={{
          writable: true,
          canWrite: true,
          editField: noop,
          changeStructure: noop,
          addColumn: noop,
        }}
      />
    </BaseLocaleProvider>,
    { container: narrow },
  );
  const viewport = narrow.querySelector<HTMLElement>(".table-viewport")!;
  const summaryBar = narrow.querySelector<HTMLElement>(".table-summary-bar")!;
  expect(viewport.contains(summaryBar)).toBe(false);
  expect(
    Math.abs(summaryBar.getBoundingClientRect().bottom - narrow.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(1);
  viewport.scrollLeft = 60;
  viewport.dispatchEvent(new Event("scroll"));
  expect(summaryBar.scrollLeft).toBe(viewport.scrollLeft);
  summaryBar.scrollLeft = 24;
  summaryBar.dispatchEvent(new Event("scroll"));
  expect(viewport.scrollLeft).toBe(summaryBar.scrollLeft);
  await expect.element(narrowScreen.getByText("2 rows")).toBeVisible();

  // With a classic vertical scrollbar gutter and a table that fits horizontally, the footer must not scroll past 0.
  const classicGutter = document.createElement("div");
  Object.assign(classicGutter.style, {
    display: "flex",
    flexDirection: "column",
    width: "520px",
    height: "220px",
  });
  await using gutterScreen = await render(
    <BaseLocaleProvider>
      <TableView
        table={table}
        revision={1}
        view={{ kind: "table", id: "all", name: "All", config: {} }}
        writable
        savingView={false}
        overlay={(items) => items}
        edit={noop}
        remove={noop}
        refresh={async () => 1}
        changeSort={noop}
        changeWidth={noop}
        changeCalculation={noop}
        footerRowCount={{ value: rows.length, label: "2 rows" }}
        columnActions={{
          writable: true,
          canWrite: true,
          editField: noop,
          changeStructure: noop,
          addColumn: noop,
        }}
      />
    </BaseLocaleProvider>,
    { container: classicGutter },
  );
  const gutterSummaryBar = classicGutter.querySelector<HTMLElement>(".table-summary-bar")!;
  gutterSummaryBar.style.setProperty("--summary-scrollbar-end", "11px");
  gutterSummaryBar.scrollLeft = 11;
  expect(gutterSummaryBar.scrollLeft).toBe(0);
  await expect.element(gutterScreen.getByText("2 rows")).toBeVisible();

  // When the first column is wider than maxFrozenWidth (400 px > 240 px), the grid lets it scroll;
  // the merged footer must also let its first calculation scroll so the second calculation stays clickable.
  let wideChosen: { column: string; value: string | null } | undefined;
  const wideFirst = document.createElement("div");
  Object.assign(wideFirst.style, {
    display: "flex",
    flexDirection: "column",
    width: "302px",
    height: "240px",
  });
  await using wideScreen = await render(
    <BaseLocaleProvider>
      <TableView
        table={table}
        revision={1}
        view={{
          kind: "table",
          id: "all",
          name: "All",
          config: { columnWidths: { name: 400, amount: 112 } },
        }}
        writable
        savingView={false}
        overlay={(items) => items}
        edit={noop}
        remove={noop}
        refresh={async () => 1}
        changeSort={noop}
        changeWidth={noop}
        changeCalculation={(col, value) => {
          wideChosen = { column: col, value };
        }}
        footerRowCount={{ value: rows.length, label: "2 rows" }}
        columnActions={{
          writable: true,
          canWrite: true,
          editField: noop,
          changeStructure: noop,
          addColumn: noop,
        }}
      />
    </BaseLocaleProvider>,
    { container: wideFirst },
  );
  const wideViewport = wideFirst.querySelector<HTMLElement>(".table-viewport")!;
  wideViewport.scrollLeft = wideViewport.scrollWidth;
  wideViewport.dispatchEvent(new Event("scroll"));
  await expect.element(wideScreen.getByText("2 rows")).toBeVisible();
  await userEvent.click(wideScreen.getByRole("button", { name: /^Amount,/ }));
  await userEvent.click(page.getByRole("option", { name: /Average/ }));
  expect(wideChosen).toEqual({ column: "amount", value: "avg" });

  // In a narrow read-only first column, the row count truncates so the calculation value stays unclipped.
  const narrowReadOnlyTable = {
    ...table,
    columns: [table.columns[1]!, table.columns[0]!],
  };
  const narrowReadOnly = document.createElement("div");
  Object.assign(narrowReadOnly.style, {
    display: "flex",
    flexDirection: "column",
    width: "320px",
    height: "220px",
  });
  await using readOnlyScreen = await render(
    <BaseLocaleProvider>
      <TableView
        table={narrowReadOnlyTable}
        revision={1}
        view={{
          kind: "table",
          id: "all",
          name: "All",
          config: { columnWidths: { amount: 112 } },
        }}
        writable={false}
        savingView={false}
        overlay={(items) => items}
        edit={noop}
        remove={noop}
        refresh={async () => 1}
        changeSort={noop}
        changeWidth={noop}
        changeCalculation={noop}
        footerRowCount={{ value: 1234, label: "1,234 rows" }}
        columnActions={{
          writable: false,
          canWrite: false,
          editField: noop,
          changeStructure: noop,
          addColumn: noop,
        }}
      />
    </BaseLocaleProvider>,
    { container: narrowReadOnly },
  );
  await expect.element(readOnlyScreen.getByText("1,234 rows")).toBeVisible();
  await expect.element(readOnlyScreen.getByText("12,345.67")).toBeVisible();
  const leadingCell = narrowReadOnly.querySelector<HTMLElement>(".summary-leading-cell")!;
  const summaryValue = leadingCell.querySelector<HTMLElement>(".summary-value")!;
  const rowCount = leadingCell.querySelector<HTMLElement>(".row-count")!;
  expect(summaryValue.scrollWidth).toBeLessThanOrEqual(summaryValue.clientWidth + 1);
  expect(summaryValue.getBoundingClientRect().right).toBeLessThanOrEqual(
    leadingCell.getBoundingClientRect().right + 1,
  );
  expect(rowCount.scrollWidth).toBeGreaterThan(rowCount.clientWidth);
  expect(rowCount.getBoundingClientRect().right).toBeLessThanOrEqual(
    summaryValue.getBoundingClientRect().left + 1,
  );
});

it("hides mobile checkboxes until selection mode is active, opens calculations in a dialog sheet, and keeps virtualized page scroll aligned at 44 px", async () => {
  const rows = Array.from({ length: 150 }, (_, index) => ({
    id: index + 1,
    name: `Item ${index + 1}`,
    amount: (index + 1) * 10,
    __base_storage: "iti",
  }));
  const queriedOffsets: number[] = [];
  const mockQuery = async <Row extends SqlRow>(
    sql: string,
    _params?: unknown,
    page?: { limit?: number; offset?: number },
  ) => {
    if (sql.includes("matched_count")) {
      return {
        rows: [
          {
            matched_count: rows.length,
            r0: 113250,
            r1: 755,
            r2: 755,
            r3: 10,
            r4: 1500,
            r5: 1490,
            r6: 434.45,
            r7: rows.length,
            r8: 0,
            r9: rows.length,
          },
        ] as unknown as Row[],
        hasMore: false,
      };
    }
    const offset = page?.offset ?? 0;
    const limit = page?.limit ?? rows.length;
    queriedOffsets.push(offset);
    return {
      rows: rows.slice(offset, offset + limit) as unknown as Row[],
      hasMore: offset + limit < rows.length,
      tableVersion: "v1",
    };
  };
  using _sdk = stubGlobal("bottega", {
    db: {
      query: mockQuery,
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
    },
  });
  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  await initBaseLocale("en");
  const table = {
    name: "Ledger",
    description: "Daily ledger",
    rowCount: rows.length,
    columns: [
      column("name", "Item"),
      { ...column("amount", "Amount"), type: "number" as const, sqlType: "REAL" },
    ],
    views: [],
  };
  let chosen: { column: string; value: string | null } | undefined;
  const noop = () => {};
  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "390px",
    height: "480px",
  });
  await using screen = await render(
    <BaseLocaleProvider>
      <section className="workbench" data-mobile="">
        <TableView
          table={table}
          revision={1}
          view={{ kind: "table", id: "all", name: "All", config: {} }}
          writable
          mobile
          selection={{ active: false, selected: {}, toggle: noop, clear: noop }}
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => 1}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={(col, value) => {
            chosen = { column: col, value };
          }}
          columnActions={{
            writable: true,
            canWrite: true,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </section>
    </BaseLocaleProvider>,
    { container },
  );

  expect(container.querySelector('[data-pin="selection"]')).toBeNull();
  const firstRow = container.querySelector<HTMLElement>(".data-row")!;
  expect(Math.round(firstRow.getBoundingClientRect().height)).toBe(44);

  const viewport = container.querySelector<HTMLElement>(".table-viewport")!;
  viewport.scrollTop = 105 * 44;
  viewport.dispatchEvent(new Event("scroll"));
  await expect.element(screen.getByText("Item 106")).toBeVisible();
  expect(queriedOffsets).toContain(100);

  const summary = container.querySelector<HTMLElement>(".table-summary");
  expect(summary?.hasAttribute("data-mobile-attached")).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: /^Amount,/ }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await userEvent.click(page.getByRole("option", { name: /Average/ }));
  expect(chosen).toEqual({ column: "amount", value: "avg" });
});

it("updates group subtotals from a group-scoped calculation picker", async () => {
  const groupedRows = [
    {
      id: 1,
      status: "todo",
      done: 1,
      __base_storage: "iti",
      __base_group: 0,
      __base_group_type: "integer",
      __base_group_count: 2,
    },
    {
      id: 2,
      status: "todo",
      done: 0,
      __base_storage: "iti",
      __base_group: 0,
      __base_group_type: "integer",
      __base_group_count: 2,
    },
    {
      id: 3,
      status: "done",
      done: 1,
      __base_storage: "iti",
      __base_group: 1,
      __base_group_type: "integer",
      __base_group_count: 1,
    },
  ];
  const mockQuery = async <Row extends SqlRow>(sql: string, params: SqlValue[] = []) => {
    if (sql.includes("matched_count")) {
      const scope = params.includes("todo")
        ? { count: 2, checked: 1, unchecked: 1, pctChecked: 50, pctUnchecked: 50 }
        : params.includes("done")
          ? { count: 1, checked: 1, unchecked: 0, pctChecked: 100, pctUnchecked: 0 }
          : { count: 3, checked: 2, unchecked: 1, pctChecked: 66.7, pctUnchecked: 33.3 };
      if (sql.includes("AS r8")) {
        return {
          rows: [
            {
              matched_count: scope.count,
              r0: scope.checked,
              r1: scope.unchecked,
              r2: scope.pctChecked,
              r3: scope.pctUnchecked,
              r4: scope.count,
              r5: 0,
              r6: 100,
              r7: 0,
              r8: scope.count > 1 ? 2 : 1,
            },
          ] as unknown as Row[],
          hasMore: false,
        };
      }
      const value = sql.includes("* 100.0") ? scope.pctChecked : scope.checked;
      return {
        rows: [{ matched_count: scope.count, r0: value }] as unknown as Row[],
        hasMore: false,
      };
    }
    return { rows: groupedRows as unknown as Row[], hasMore: false, tableVersion: "v1" };
  };
  using _sdk = stubGlobal("bottega", {
    db: {
      query: mockQuery,
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
    },
  });
  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  await initBaseLocale("en");
  const table = {
    name: "Tasks",
    description: "Tasks",
    rowCount: groupedRows.length,
    columns: [
      {
        ...column("status", "Status"),
        type: "select" as const,
        options: [
          { value: "todo", label: "To Do" },
          { value: "done", label: "Done" },
        ],
      },
      { ...column("done", "Done"), type: "checkbox" as const, sqlType: "INTEGER" },
    ],
    views: [],
  };
  const noop = () => {};
  function GroupedHarness() {
    const [aggregations, setAggregations] = useState<
      Array<{ column: string; aggregate: "percentChecked" | "checked" | null }>
    >([{ column: "done", aggregate: "percentChecked" }]);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={1}
          view={{
            kind: "table",
            id: "grouped",
            name: "Grouped",
            config: { groupBy: "status", columnAggregations: aggregations },
          }}
          writable
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => 1}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={(col, value) => {
            setAggregations((current) => [
              ...current.filter((entry) => entry.column !== col),
              { column: col, aggregate: value as "percentChecked" | "checked" | null },
            ]);
          }}
          footerRowCount={{ value: groupedRows.length, label: "3 rows" }}
          columnActions={{
            writable: true,
            canWrite: true,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </BaseLocaleProvider>
    );
  }
  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "640px",
    height: "420px",
  });
  await using _screen = await render(<GroupedHarness />, { container });

  const todoSubtotal = container.querySelector<HTMLElement>(
    'tr.group-subtotal[aria-label="Subtotal for To Do"]',
  )!;
  const todoDoneButton = todoSubtotal.querySelector<HTMLButtonElement>(
    'td[data-subtotal-column="done"] .summary-trigger',
  )!;
  await expect.poll(() => todoDoneButton.querySelector(".summary-value")?.textContent).toBe("50%");

  await userEvent.click(todoDoneButton);
  const percentCheckedOption = page.getByRole("option", { name: /Percent checked/ });
  await expect
    .poll(
      () =>
        percentCheckedOption.element().querySelector('[data-calculation-preview="percentChecked"]')
          ?.textContent,
    )
    .toBe("50%");
  await userEvent.click(page.getByRole("option", { name: /Checked/ }).first());
  await expect.poll(() => todoDoneButton.querySelector(".summary-value")?.textContent).toBe("1");

  await userEvent.click(todoDoneButton);
  await userEvent.click(page.getByRole("option", { name: /Clear calculation/ }));
  await expect.poll(() => todoDoneButton.querySelector(".summary-value")).toBeNull();
});

it("follows server committed metadata across primary-key edits and same-cell sequential submits", async () => {
  const rows: Array<{
    id: number;
    status: string;
    revision: string;
    __base_storage: string;
  }> = [
    { id: 1, status: "open", revision: "0:1", __base_storage: "it" },
    { id: 2, status: "open", revision: "0:2", __base_storage: "it" },
  ];

  const mockQuery = async <Row extends SqlRow>(
    _sql: string,
    _params: SqlValue[] = [],
    pageOpt?: { withRecordIdentity?: string },
  ) => ({
    rows: rows.map(({ id, status, __base_storage }) => ({
      id,
      status,
      __base_storage,
    })) as unknown as Row[],
    hasMore: false,
    tableVersion: "v1",
    ...(pageOpt?.withRecordIdentity
      ? {
          recordIdentity: {
            tableId: "tbl-seq",
            tableEpoch: 0,
            rowRevisions: rows.map((r) => r.revision),
          },
        }
      : {}),
  });

  let releaseFirstSave: (() => void) | undefined;
  let holdNextSave = false;
  let revCounter = 10;
  const updateCalls: UpdateRowInput[] = [];
  const mockUpdateRow = async (input: UpdateRowInput): Promise<UpdateRowResult> => {
    updateCalls.push(input);
    if (holdNextSave) {
      holdNextSave = false;
      await new Promise<void>((resolve) => {
        releaseFirstSave = resolve;
      });
    }
    const keyVal = input.key[0]?.value;
    const row = rows.find((entry) => entry.id === keyVal);
    if (!row) return { status: "row_not_found" };
    if (row.revision !== input.recordRevision) return { status: "row_identity_changed" };
    for (const col of input.columns) {
      const liveValue = col.column === "id" ? row.id : row.status;
      if (liveValue !== col.expected.value) return { status: "conflict" };
    }
    for (const col of input.columns) {
      if (col.column === "id") row.id = Number(col.next.value);
      if (col.column === "status") row.status = String(col.next.value ?? "");
    }
    revCounter += 1;
    row.revision = `0:${revCounter}`;
    return {
      status: "updated",
      committed: {
        key: [{ column: "id", storage: "integer", value: row.id }],
        recordRevision: row.revision,
        cells: Object.fromEntries(
          input.columns.map((col) => [
            col.column,
            {
              storage: col.column === "id" ? ("integer" as const) : ("text" as const),
              value: col.column === "id" ? row.id : row.status,
            },
          ]),
        ),
      },
    };
  };

  using _sdk = stubGlobal("bottega", {
    db: {
      query: mockQuery,
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
      updateRow: mockUpdateRow,
    },
  });
  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _updateSpy = vi.spyOn(sdk.db, "updateRow").mockImplementation(mockUpdateRow);

  const table = {
    name: "Queue",
    tableId: "tbl-seq",
    description: "Sequential edits",
    rowCount: rows.length,
    columns: [
      { ...column("id", "ID"), type: "number" as const, sqlType: "INTEGER", primaryKey: true },
      {
        ...column("status", "Status"),
        type: "select" as const,
        options: [
          { value: "open", label: "Open" },
          { value: "review", label: "Review" },
          { value: "done", label: "Done" },
        ],
      },
    ],
    views: [],
  };
  const noop = () => {};
  function Harness() {
    const [revision, setRevision] = useState(0);
    const next = useRef(0);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={revision}
          view={{ kind: "table", id: "queue", name: "Queue", config: {} }}
          writable
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => {
            const value = ++next.current;
            setRevision(value);
            return value;
          }}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable: true,
            canWrite: true,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </BaseLocaleProvider>
    );
  }

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "480px",
    height: "280px",
  });
  await using screen = await render(<Harness />, { container });
  await expect.element(screen.getByRole("button", { name: "ID: 2", exact: true })).toBeVisible();

  const statusTrigger = (rowIndex: number) =>
    container.querySelectorAll<HTMLButtonElement>(
      'tbody button.table-cell-select-trigger[aria-label="Status"]',
    )[rowIndex]!;

  // 1. Primary-key edit 2 -> 9 while a cross-cell select edit is queued on the same row:
  // the queued select edit must adopt committed key=9 & new recordRevision without row_identity_changed.
  holdNextSave = true;
  await userEvent.click(screen.getByRole("button", { name: "ID: 2", exact: true }));
  const idInput = screen.getByRole("textbox", { name: "ID", exact: true });
  await userEvent.fill(idInput, "9");
  await userEvent.click(statusTrigger(1));
  await userEvent.click(page.getByRole("option", { name: "Done" }));
  await expect.poll(() => updateCalls.length).toBe(1);
  expect(updateCalls[0]?.key).toEqual([{ column: "id", storage: "integer", value: 2 }]);

  releaseFirstSave?.();
  await expect.poll(() => updateCalls.length).toBe(2);
  expect(updateCalls[1]?.key).toEqual([{ column: "id", storage: "integer", value: 9 }]);
  expect(updateCalls[1]?.recordRevision).toBe("0:11");
  expect(updateCalls[1]?.columns).toEqual([
    {
      column: "status",
      expected: { storage: "text", value: "open" },
      next: { value: "done" },
      kind: "non_attachment",
    },
  ]);
  await expect.poll(() => rows.find((r) => r.id === 9)?.status).toBe("done");
  expect(container.querySelector('[role="alert"]')).toBeNull();

  // 2. Same-cell sequential submit A -> B -> A -> Tab while the first save is pending:
  // pressing Tab must NOT overwrite the queued "open" submission; both writes reach SQLite and Tab opens the next cell.
  updateCalls.length = 0;
  holdNextSave = true;
  await userEvent.click(statusTrigger(0));
  await userEvent.click(page.getByRole("option", { name: "Review" }));
  await expect.poll(() => updateCalls.length).toBe(1);
  await userEvent.click(statusTrigger(0));
  await userEvent.click(page.getByRole("option", { name: "Open" }));
  statusTrigger(0).focus();
  await userEvent.keyboard("{Tab}");
  releaseFirstSave?.();
  await expect.poll(() => updateCalls.length).toBe(2);
  expect(updateCalls[1]?.columns[0]).toMatchObject({
    column: "status",
    expected: { storage: "text", value: "review" },
    next: { value: "open" },
  });
  await expect.poll(() => rows.find((r) => r.id === 1)?.status).toBe("open");
  await expect.element(screen.getByRole("textbox", { name: "ID", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Escape}");

  // 3. Same-cell sequential submit when a third party writes D ("done") in between conflicts without overwriting D.
  updateCalls.length = 0;
  let step = 0;
  _updateSpy.mockImplementation(async (input) => {
    step += 1;
    if (step === 1) {
      const res = await mockUpdateRow(input);
      // Third party writes "done" immediately after A->B commits (same revision, newer value D).
      rows[0]!.status = "done";
      return res;
    }
    return mockUpdateRow(input);
  });
  holdNextSave = true;
  await userEvent.click(statusTrigger(0));
  await userEvent.click(page.getByRole("option", { name: "Review" }));
  await expect.poll(() => updateCalls.length).toBe(1);
  await userEvent.click(statusTrigger(0));
  await userEvent.click(page.getByRole("option", { name: "Open" }));
  releaseFirstSave?.();
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(rows[0]?.status).toBe("done");
});

it("switches four row heights, preserves multiline text in compact overlay and paste, and keeps mobile rich-media widths within viewport", async () => {
  const rows = [
    {
      id: 1,
      media: "[]",
      status: "open",
      notes: "Line 1\nLine 2\nLine 3",
      tags: JSON.stringify([
        "long-selection-alpha",
        "long-selection-beta",
        "long-selection-gamma",
        "long-selection-delta",
      ]),
      __base_storage: "itttt",
    },
    {
      id: 2,
      media: "[]",
      status: "done",
      notes: "Single line",
      tags: JSON.stringify(["long-selection-alpha"]),
      __base_storage: "itttt",
    },
    {
      id: 3,
      media: "[]",
      status: "open",
      notes: "Hello world",
      tags: JSON.stringify(["long-selection-beta", "long-selection-gamma"]),
      __base_storage: "itttt",
    },
  ];

  const mockQuery = async <Row extends SqlRow>(
    _sql: string,
    _params: SqlValue[] = [],
    pageOpt?: { withRecordIdentity?: string },
  ) => ({
    rows: rows as unknown as Row[],
    hasMore: false,
    tableVersion: "v1",
    ...(pageOpt?.withRecordIdentity
      ? {
          recordIdentity: {
            tableId: "tbl-media",
            tableEpoch: 0,
            rowRevisions: rows.map((r) => `0:${r.id}`),
          },
        }
      : {}),
  });
  const savedNotes: string[] = [];
  const mockUpdateRow = vi.fn(async (input: UpdateRowInput): Promise<UpdateRowResult> => {
    const keyVal = input.key[0]?.value;
    const row = rows.find((entry) => entry.id === keyVal);
    if (!row) return { status: "row_not_found" };
    for (const col of input.columns) {
      if (col.column === "notes") {
        row.notes = String(col.next.value ?? "");
        savedNotes.push(row.notes);
      }
    }
    return {
      status: "updated",
      committed: {
        key: input.key,
        recordRevision: input.recordRevision,
        cells: Object.fromEntries(
          input.columns.map((col) => [
            col.column,
            { storage: "text" as const, value: col.next.value },
          ]),
        ),
      },
    };
  });

  using _sdk = stubGlobal("bottega", {
    db: {
      async query() {
        return { rows: [], hasMore: false };
      },
      async exec() {
        return { changes: 0, lastInsertRowid: 0 };
      },
      async updateRow() {
        return { status: "row_not_found" as const };
      },
    },
  });
  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _updateSpy = vi.spyOn(sdk.db, "updateRow").mockImplementation(mockUpdateRow);

  const table = {
    name: "MediaTable",
    tableId: "tbl-media",
    description: "Media",
    rowCount: rows.length,
    columns: [
      {
        ...column("id", "ID"),
        type: "number" as const,
        sqlType: "INTEGER",
        primaryKey: true,
        hidden: true,
      },
      { ...column("media", "Media"), type: "attachment" as const },
      {
        ...column("status", "Status"),
        type: "select" as const,
        options: [
          { value: "open", label: "Open" },
          { value: "done", label: "Done" },
        ],
      },
      column("notes", "Notes"),
      {
        ...column("tags", "Tags"),
        type: "multiselect" as const,
        options: [
          { value: "long-selection-alpha", label: "Very long selection Alpha", color: "blue" },
          { value: "long-selection-beta", label: "Very long selection Beta", color: "green" },
          { value: "long-selection-gamma", label: "Very long selection Gamma", color: "violet" },
          { value: "long-selection-delta", label: "Very long selection Delta", color: "amber" },
        ],
      },
    ],
    views: [],
  };
  const noop = () => {};

  function DesktopHarness({
    rowHeight,
    writable = true,
  }: {
    rowHeight: TableRowHeight;
    writable?: boolean;
  }) {
    const [revision, setRevision] = useState(0);
    const next = useRef(0);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={revision}
          view={{ kind: "table", id: "media", name: "Media", config: { rowHeight } }}
          writable={writable}
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => {
            const value = ++next.current;
            setRevision(value);
            return value;
          }}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable,
            canWrite: writable,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </BaseLocaleProvider>
    );
  }

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "760px",
    height: "460px",
  });
  await using screen = await render(<DesktopHarness rowHeight="compact" />, { container });
  await expect.element(screen.getByText("Single line")).toBeVisible();

  // Desktop four row-height tiers render exact row heights even with multiple long multiselect pills (writable & read-only).
  for (const [tier, expectedHeight] of [
    ["compact", 40],
    ["medium", 72],
    ["tall", 120],
    ["extraTall", 180],
  ] as const) {
    await screen.rerender(<DesktopHarness rowHeight={tier} />);
    await expect
      .poll(() =>
        Math.round(
          container.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect().height,
        ),
      )
      .toBe(expectedHeight);
  }
  await screen.rerender(<DesktopHarness rowHeight="compact" writable={false} />);
  await expect
    .poll(() =>
      Math.round(container.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect().height),
    )
    .toBe(40);
  await screen.rerender(<DesktopHarness rowHeight="compact" writable />);

  // Non-compact text editing opens inline textarea; Enter inserts newline, IME composition ignores Ctrl+Enter, real Ctrl+Enter saves.
  await screen.rerender(<DesktopHarness rowHeight="tall" />);
  await userEvent.click(screen.getByRole("button", { name: /^Notes: Line 1/ }));
  const tallTextarea = container.querySelector<HTMLTextAreaElement>(
    "textarea.table-cell-textarea",
  )!;
  expect(tallTextarea).not.toBeNull();
  await expect.element(tallTextarea).toHaveFocus();
  await userEvent.keyboard("{Enter}Line 4");
  expect(tallTextarea.value).toBe("Line 1\nLine 2\nLine 3\nLine 4");
  expect(mockUpdateRow).not.toHaveBeenCalled();

  await act(() => {
    tallTextarea.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(mockUpdateRow).not.toHaveBeenCalled();

  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.poll(() => savedNotes.at(-1)).toBe("Line 1\nLine 2\nLine 3\nLine 4");

  // Switching back to compact protects existing newlines with an expanded >=280x118 overlay textarea.
  await screen.rerender(<DesktopHarness rowHeight="compact" />);
  await expect
    .poll(() =>
      Math.round(container.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect().height),
    )
    .toBe(40);
  await userEvent.click(screen.getByRole("button", { name: /^Notes: Line 1/ }));
  const expandedWrap = container.querySelector<HTMLElement>(
    '.table-cell-textarea-wrap[data-expanded="true"]',
  )!;
  expect(expandedWrap).not.toBeNull();
  const expandedRect = expandedWrap.getBoundingClientRect();
  expect(expandedRect.width).toBeGreaterThanOrEqual(279);
  expect(expandedRect.height).toBeGreaterThanOrEqual(117);
  await userEvent.keyboard("!{Control>}{Enter}{/Control}");
  await expect.poll(() => savedNotes.at(-1)).toBe("Line 1\nLine 2\nLine 3\nLine 4!");

  // Pasting multiline text into a single-line compact <input> expands to overlay textarea and preserves newlines.
  await userEvent.click(screen.getByRole("button", { name: "Notes: Single line", exact: true }));
  const singleInput = container.querySelector<HTMLInputElement>("input.table-cell-input")!;
  expect(singleInput).not.toBeNull();
  const clipboard = new DataTransfer();
  clipboard.setData("text/plain", "Pasted 1\nPasted 2");
  await act(() => {
    singleInput.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }),
    );
  });
  await expect
    .poll(() =>
      container.querySelector<HTMLTextAreaElement>(
        '.table-cell-textarea-wrap[data-expanded="true"] textarea',
      ),
    )
    .not.toBeNull();
  const expandedFromPaste = container.querySelector<HTMLTextAreaElement>(
    '.table-cell-textarea-wrap[data-expanded="true"] textarea',
  )!;
  expect(expandedFromPaste.value).toBe("Pasted 1\nPasted 2");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await expect.poll(() => savedNotes.at(-1)).toBe("Pasted 1\nPasted 2");

  // Pressing Shift+Enter in a single-line compact <input> inserts a newline at the caret and expands to overlay textarea.
  await userEvent.click(screen.getByRole("button", { name: "Notes: Hello world", exact: true }));
  const shiftInput = container.querySelector<HTMLInputElement>("input.table-cell-input")!;
  expect(shiftInput).not.toBeNull();
  shiftInput.setSelectionRange(5, 6);
  // IME composition must ignore Shift+Enter and stay a single-line input.
  await act(() => {
    shiftInput.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(container.querySelector('.table-cell-textarea-wrap[data-expanded="true"]')).toBeNull();
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await expect
    .poll(() =>
      container.querySelector<HTMLTextAreaElement>(
        '.table-cell-textarea-wrap[data-expanded="true"] textarea',
      ),
    )
    .not.toBeNull();
  const expandedFromShift = container.querySelector<HTMLTextAreaElement>(
    '.table-cell-textarea-wrap[data-expanded="true"] textarea',
  )!;
  expect(expandedFromShift.value).toBe("Hello\nworld");
  expect(expandedFromShift.selectionStart).toBe(6);
  // Deleting the last newline must keep the expanded textarea mounted so continued typing never selects-all and overwrites text.
  await userEvent.keyboard("{Backspace}-");
  expect(container.querySelector('.table-cell-textarea-wrap[data-expanded="true"] textarea')).toBe(
    expandedFromShift,
  );
  expect(expandedFromShift.value).toBe("Hello-world");
  await userEvent.keyboard("{Enter}!{Control>}{Enter}{/Control}");
  await expect.poll(() => savedNotes.at(-1)).toBe("Hello-\n!world");

  // Mobile rich-media table defaults fit 375px (108+84+176=368) and 390px (112+86+186=384) without overflow.
  const mobileContainer = document.createElement("div");
  Object.assign(mobileContainer.style, {
    display: "flex",
    flexDirection: "column",
    width: "375px",
    height: "480px",
  });
  await using mobileScreen = await render(
    <BaseLocaleProvider>
      <section className="workbench" data-mobile="">
        <TableView
          table={table}
          revision={1}
          view={{ kind: "table", id: "media", name: "Media", config: { rowHeight: "tall" } }}
          writable={false}
          mobile
          selection={{ active: false, selected: {}, toggle: noop, clear: noop }}
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => 1}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable: false,
            canWrite: false,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </section>
    </BaseLocaleProvider>,
    { container: mobileContainer },
  );
  await expect.element(mobileScreen.getByText(/Line 1/)).toBeVisible();
  const colWidths = () =>
    Array.from(mobileContainer.querySelectorAll<HTMLElement>("colgroup col"))
      .slice(0, 3)
      .map((el) => Number.parseInt(el.style.inlineSize, 10));
  await expect.poll(colWidths).toEqual([108, 84, 176]);
  expect(colWidths().reduce((sum, w) => sum + w, 0)).toBeLessThanOrEqual(375);
  expect(
    Math.round(
      mobileContainer.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect().height,
    ),
  ).toBe(120);

  mobileContainer.style.width = "390px";
  await expect.poll(colWidths).toEqual([112, 86, 186]);
  expect(colWidths().reduce((sum, w) => sum + w, 0)).toBeLessThanOrEqual(390);

  // Compact mode keeps the original default widths (zero regression for existing tables).
  await mobileScreen.rerender(
    <BaseLocaleProvider>
      <section className="workbench" data-mobile="">
        <TableView
          table={table}
          revision={1}
          view={{ kind: "table", id: "media", name: "Media", config: { rowHeight: "compact" } }}
          writable={false}
          mobile
          selection={{ active: false, selected: {}, toggle: noop, clear: noop }}
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => 1}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable: false,
            canWrite: false,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </section>
    </BaseLocaleProvider>,
  );
  await expect.poll(colWidths).toEqual([112, 80, 112]);
  expect(
    Math.round(
      mobileContainer.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect().height,
    ),
  ).toBe(44);
});

// Real 2-second 16x16 H.264 MP4 so Chromium loads real metadata and seeks without network errors.
const tinyMp4Base64 =
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAM5bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAmN0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHbbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABhm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUZzdGJsAAAAvnN0c2QAAAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2My4yNC4xMDAgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqssj2AiAAAAwAIAAADACB4kTJAAQAGaOvDyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAArgAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAEAAAgAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAEAAAAAQAAACRzdHN6AAAAAAAAAAAAAAAEAAACjQAAAAwAAAAPAAAAEAAAABRzdGNvAAAAAAAAAAEAAANpAAAAYnVkdGEAAABabWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2My4xNi4xMDAAAAAIZnJlZQAAAsBtZGF0AAACcAYF//9s3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MiBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAABVliIQFP/7s2n4FNwxW+fXTIb3gAYEAAAAIQZo7EFP//vAAAAALQZpPCGTKYQU//vEAAAAMQZpyeEPJlMCCX/7g";
const tinyMp4DataUrl = `data:video/mp4;base64,${tinyMp4Base64}`;

it("renders writable and read-only media thumbnails and colored pills, supports SelectCellMenu search/clear, uploads via server metadata, and runs Lightbox download, remove, and 5s undo", async () => {
  const imgAtt = {
    id: `${"a".repeat(64)}.png`,
    name: "frame-01.png",
    type: "image/png",
    size: 4096,
  };
  const vidAtt = {
    id: `${"b".repeat(64)}.mp4`,
    name: "clip-01.mp4",
    type: "video/mp4",
    size: 120_000,
  };
  const audioAtt = {
    id: `${"c".repeat(64)}.flac`,
    name: "voice-01.flac",
    type: "audio/flac",
    size: 24_000,
  };
  const dupId = `${"e".repeat(64)}.png`;
  const dupFirst = {
    id: dupId,
    name: "duplicate-very-long-filename-for-mobile-toast-overflow-verification-copy-alpha-001.png",
    type: "image/png",
    size: 2048,
  };
  const dupSecond = {
    id: dupId,
    name: "duplicate-copy-beta-002.png",
    type: "image/png",
    size: 2048,
  };
  const uploadedId = `${"d".repeat(64)}.flac`;

  const rows: Array<{
    id: number;
    media: string;
    status: string | null;
    tags: string;
    revision: string;
    __base_storage: string;
  }> = [
    {
      id: 1,
      media: JSON.stringify([imgAtt, vidAtt, audioAtt]),
      status: "open",
      tags: JSON.stringify(["alpha", "beta"]),
      revision: "0:1",
      __base_storage: "ittt",
    },
    {
      id: 2,
      media: "[]",
      status: "review",
      tags: JSON.stringify(["beta"]),
      revision: "0:2",
      __base_storage: "ittt",
    },
    {
      id: 3,
      media: JSON.stringify([dupFirst, dupSecond]),
      status: "done",
      tags: JSON.stringify(["alpha"]),
      revision: "0:3",
      __base_storage: "ittt",
    },
  ];

  let nextRev = 20;
  let simulateRowDeleted = false;
  let concurrentRemovedId: string | undefined;
  let holdNextUpdate: (() => void) | undefined;
  let pendingUpdateGate: Promise<void> | undefined;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const downloadCalls: Array<{ id: string; name?: string; mimeType?: string }> = [];
  const updateCalls: UpdateRowInput[] = [];
  let downloadResponse: "started" | "not_found" = "started";

  const mockQuery = async <Row extends SqlRow>(
    _sql: string,
    _params: SqlValue[] = [],
    pageOpt?: { withRecordIdentity?: string },
  ) => ({
    rows: rows.map(({ id, media, status, tags, __base_storage }) => ({
      id,
      media,
      status,
      tags,
      __base_storage,
    })) as unknown as Row[],
    hasMore: false,
    tableVersion: "v1",
    ...(pageOpt?.withRecordIdentity
      ? {
          recordIdentity: {
            tableId: "tbl-rich",
            tableEpoch: 0,
            rowRevisions: rows.map((entry) => entry.revision),
          },
        }
      : {}),
  });

  const mockUpdateRow = async (input: UpdateRowInput): Promise<UpdateRowResult> => {
    updateCalls.push(input);
    if (pendingUpdateGate) {
      const gate = pendingUpdateGate;
      pendingUpdateGate = undefined;
      await gate;
    }
    if (simulateRowDeleted) return { status: "row_not_found" };
    const keyVal = input.key[0]?.value;
    const row = rows.find((entry) => entry.id === keyVal);
    if (!row) return { status: "row_not_found" };
    if (row.revision !== input.recordRevision) return { status: "row_identity_changed" };
    for (const col of input.columns) {
      if (col.column === "media") {
        let nextMedia = String(col.next.value ?? "[]");
        if (concurrentRemovedId) {
          const parsed = JSON.parse(nextMedia) as Array<{ id: string }>;
          nextMedia = JSON.stringify(parsed.filter((entry) => entry.id !== concurrentRemovedId));
          concurrentRemovedId = undefined;
        }
        row.media = nextMedia;
      }
      if (col.column === "status") {
        row.status = col.next.value === null ? null : String(col.next.value);
      }
    }
    nextRev += 1;
    row.revision = `0:${nextRev}`;
    return {
      status: "updated",
      committed: {
        key: input.key,
        recordRevision: row.revision,
        cells: Object.fromEntries(
          input.columns.map((col) => {
            const committedVal = col.column === "media" ? row.media : col.next.value;
            return [
              col.column,
              {
                storage: committedVal === null ? ("null" as const) : ("text" as const),
                value: committedVal,
              },
            ];
          }),
        ),
      },
    };
  };

  const tinyPngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

  using _sdk = stubGlobal("bottega", {
    db: {
      query: mockQuery,
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
      updateRow: mockUpdateRow,
    },
    files: {
      url: (id: string) =>
        id.endsWith(".png")
          ? tinyPngDataUrl
          : id.endsWith(".mp4")
            ? tinyMp4DataUrl
            : "data:application/octet-stream;base64,",
      accessExpiresAt: 4_000_000_000_000,
      put: async (_blob: Blob, _name: string) => ({
        id: uploadedId,
        url: "data:application/octet-stream;base64,",
        type: "audio/flac",
        size: 9876,
      }),
    },
    ui: {
      downloadAttachment: async (input: { id: string; name?: string; mimeType?: string }) => {
        downloadCalls.push(input);
        return { status: downloadResponse };
      },
    },
    assets: {
      renew: async () => {},
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => set.delete(listener);
    },
  });

  const emit = (event: string, payload?: unknown) => {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  };

  const { TableView } = await import("./TableView");
  const { sdk } = await import("../../data/sdk");
  await initBaseLocale("en");
  using _querySpy = vi.spyOn(sdk.db, "query").mockImplementation(mockQuery);
  using _updateSpy = vi.spyOn(sdk.db, "updateRow").mockImplementation(mockUpdateRow);

  const table = {
    name: "Assets",
    tableId: "tbl-rich",
    description: "Rich media items",
    rowCount: rows.length,
    columns: [
      {
        ...column("id", "ID"),
        type: "number" as const,
        sqlType: "INTEGER",
        primaryKey: true,
        hidden: true,
      },
      { ...column("media", "Media"), type: "attachment" as const },
      {
        ...column("status", "Status"),
        type: "select" as const,
        options: [
          { value: "open", label: "Open", color: "blue" },
          { value: "review", label: "Review", color: "amber" },
          { value: "done", label: "Done", color: "green" },
        ],
      },
      {
        ...column("tags", "Tags"),
        type: "multiselect" as const,
        options: [
          { value: "alpha", label: "Alpha", color: "violet" },
          { value: "beta", label: "Beta", color: "teal" },
        ],
      },
    ],
    views: [],
  };

  const noop = () => {};
  function RichHarness({
    writable,
    revisionOffset = 0,
  }: {
    writable: boolean;
    revisionOffset?: number;
  }) {
    const [revision, setRevision] = useState(0);
    const next = useRef(0);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={revision + revisionOffset}
          view={{
            kind: "table",
            id: "rich",
            name: "Rich",
            config: { rowHeight: "tall", columnWidths: { media: 240, status: 130, tags: 180 } },
          }}
          writable={writable}
          savingView={false}
          overlay={(items) => items}
          edit={noop}
          remove={noop}
          refresh={async () => {
            const value = ++next.current;
            setRevision(value);
            return value;
          }}
          changeSort={noop}
          changeWidth={noop}
          changeCalculation={noop}
          columnActions={{
            writable,
            canWrite: writable,
            editField: noop,
            changeStructure: noop,
            addColumn: noop,
          }}
        />
      </BaseLocaleProvider>
    );
  }

  const container = document.createElement("div");
  Object.assign(container.style, {
    display: "flex",
    flexDirection: "column",
    width: "760px",
    height: "560px",
  });
  await using screen = await render(<RichHarness writable />, { container });

  // Writable cells display colored option pills and media thumbnails.
  await expect.element(screen.getByRole("button", { name: "Preview frame-01.png" })).toBeVisible();
  expect(container.querySelector('.tone-chip[data-tone="blue"]')?.textContent).toBe("Open");
  expect(container.querySelector('.tone-chip[data-tone="violet"]')?.textContent).toBe("Alpha");
  expect(container.querySelector('.tone-chip[data-tone="teal"]')?.textContent).toBe("Beta");

  // SelectCellMenu supports search filtering, choosing a value, and clearing selection.
  const firstStatusTrigger = container.querySelector<HTMLButtonElement>(
    'tbody button.table-cell-select-trigger[aria-label="Status"]',
  )!;
  await userEvent.click(firstStatusTrigger);
  const searchBox = page.getByPlaceholder("Filter options…");
  await expect.element(searchBox).toBeVisible();
  await userEvent.fill(searchBox, "Don");
  await expect.element(page.getByRole("option", { name: "Done" })).toBeVisible();
  await userEvent.click(page.getByRole("option", { name: "Done" }));
  await expect.poll(() => rows[0]?.status).toBe("done");

  await userEvent.click(firstStatusTrigger);
  await userEvent.click(page.getByRole("button", { name: "Clear selection" }));
  await expect.poll(() => rows[0]?.status).toBeNull();

  // Empty attachment cell renders dashed "+" button and uploads using server-returned type & size.
  const emptyCell = container.querySelector<HTMLElement>('.media-cell[data-empty="true"]')!;
  const fileInput = emptyCell.querySelector<HTMLInputElement>('input[type="file"]')!;
  const uploadFile = new File(["flac-bytes"], "master.flac", { type: "application/octet-stream" });
  const dt = new DataTransfer();
  dt.items.add(uploadFile);
  Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true });
  await act(() => {
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect
    .poll(() => JSON.parse(rows[1]!.media))
    .toEqual([{ id: uploadedId, name: "master.flac", type: "audio/flac", size: 9876 }]);

  // Open Lightbox on row 1, switch attachments, verify focused video keeps ArrowRight, remove middle item + Undo restores exact order.
  await userEvent.click(screen.getByRole("button", { name: "Preview frame-01.png" }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await expect.element(page.getByText("1 / 3 · 4.0 KB")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Next attachment" }));
  await expect.element(page.getByRole("heading", { name: "clip-01.mp4" })).toBeVisible();

  // Arrow keys while the native <video> player has focus stay with the player instead of switching slides.
  const lbVideo = document.querySelector<HTMLVideoElement>(".lb-video")!;
  lbVideo.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(page.getByRole("heading", { name: "clip-01.mp4" })).toBeVisible();

  // Move focus back to the Lightbox container so ArrowRight switches to audio and ArrowLeft returns to middle video.
  document.querySelector<HTMLElement>('[data-slot="lightbox-content"]')!.focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(page.getByRole("heading", { name: "voice-01.flac" })).toBeVisible();

  // Download passes through sdk.ui.downloadAttachment with explicit status feedback.
  await userEvent.click(page.getByRole("button", { name: "Download" }));
  await expect
    .poll(() => downloadCalls.at(-1))
    .toEqual({
      id: audioAtt.id,
      name: "voice-01.flac",
      mimeType: "audio/flac",
    });
  await expect.element(page.getByText("Download started.")).toBeVisible();

  // Return to the middle item (clip-01.mp4), remove it, and confirm Undo restores the exact [img, vid, audio] order.
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(page.getByRole("heading", { name: "clip-01.mp4" })).toBeVisible();
  updateCalls.length = 0;
  await userEvent.click(page.getByRole("button", { name: "Remove" }));
  await expect.poll(() => JSON.parse(rows[0]!.media)).toEqual([imgAtt, audioAtt]);
  await expect.element(page.getByRole("button", { name: "Undo" })).toBeVisible();
  const revAfterRemove = rows[0]!.revision;

  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.poll(() => JSON.parse(rows[0]!.media)).toEqual([imgAtt, vidAtt, audioAtt]);
  expect(updateCalls.at(-1)?.recordRevision).toBe(revAfterRemove);

  // Live permissionschange(false) hides Remove immediately while Lightbox is open.
  await act(() => {
    emit("permissionschange", false);
  });
  expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
  await act(() => {
    emit("permissionschange", true);
  });
  await expect.element(page.getByRole("button", { name: "Remove" })).toBeVisible();

  // Concurrent removal reflected in saved.committed.cells updates Lightbox without stale items.
  concurrentRemovedId = audioAtt.id;
  await userEvent.click(page.getByRole("button", { name: "Remove" }));
  await expect.poll(() => JSON.parse(rows[0]!.media)).toEqual([imgAtt]);
  await expect.element(page.getByRole("heading", { name: "frame-01.png" })).toBeVisible();
  expect(document.querySelector(".lb-strip")).toBeNull();

  // If the row is deleted before clicking Undo, guardrail errors instead of recreating the row.
  simulateRowDeleted = true;
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(page.getByText("This record was deleted in another session.")).toBeVisible();
  simulateRowDeleted = false;

  // Closing Lightbox while a removal write is in flight keeps it closed when the write settles.
  pendingUpdateGate = new Promise<void>((resolve) => {
    holdNextUpdate = resolve;
  });
  await userEvent.click(page.getByRole("button", { name: "Remove" }));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();
  await act(async () => {
    holdNextUpdate?.();
  });
  await expect.poll(() => JSON.parse(rows[0]!.media)).toEqual([]);
  expect(document.querySelector('[data-slot="lightbox-content"]')).toBeNull();

  // Duplicate file IDs: removing one occurrence deletes only that entry, Undo restores both in order, and long names keep Undo on-screen.
  await userEvent.click(screen.getByRole("button", { name: `Preview ${dupFirst.name}` }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Remove" }));
  await expect.poll(() => JSON.parse(rows[2]!.media)).toEqual([dupSecond]);
  const undoBtn = page.getByRole("button", { name: "Undo" });
  await expect.element(undoBtn).toBeVisible();
  expect(undoBtn.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  await userEvent.click(undoBtn);
  await expect.poll(() => JSON.parse(rows[2]!.media)).toEqual([dupFirst, dupSecond]);

  // Close Lightbox via Escape.
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();

  // Read-only mode renders thumbnails & colored pills identically, hides "+" and Remove, keeps Download & host back close.
  rows[0]!.media = JSON.stringify([imgAtt, vidAtt, audioAtt]);
  rows[0]!.status = "open";
  await screen.rerender(<RichHarness writable={false} revisionOffset={100} />);
  await expect.element(screen.getByRole("button", { name: "Preview frame-01.png" })).toBeVisible();
  await expect
    .poll(() => container.querySelector('.tone-chip[data-tone="blue"]')?.textContent)
    .toBe("Open");
  expect(container.querySelector('.tone-chip[data-tone="amber"]')?.textContent).toBe("Review");
  expect(container.querySelector('.tone-chip[data-tone="violet"]')?.textContent).toBe("Alpha");
  expect(container.querySelector('button[aria-label="Add attachment"]')).toBeNull();

  downloadResponse = "not_found";
  await userEvent.click(screen.getByRole("button", { name: "Preview frame-01.png" }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Download" }));
  await expect.element(page.getByText("This file could not be found.")).toBeVisible();

  await act(() => {
    emit("back");
  });
  await expect.poll(() => document.querySelector('[data-slot="lightbox-content"]')).toBeNull();
});

it("keeps ResilientVideo playing across fileaccesschange and recovers via seeking expiry, error renew, and 1200 ms stall watchdog", async () => {
  const mp4Bytes = Uint8Array.from(atob(tinyMp4Base64), (ch) => ch.charCodeAt(0));
  const createdUrls: string[] = [];
  const grantUrl = () => {
    const url = URL.createObjectURL(new Blob([mp4Bytes], { type: "video/mp4" }));
    createdUrls.push(url);
    return url;
  };
  using _revokeUrls = {
    [Symbol.dispose]() {
      for (const url of createdUrls) URL.revokeObjectURL(url);
    },
  };

  const baseNow = 1_700_000_000_000;
  let fakeNow = baseNow;
  const setClock = (nextNow: number) => {
    fakeNow = nextNow;
    vi.setSystemTime(fakeNow);
  };
  vi.useFakeTimers({ toFake: ["Date"], now: baseNow });
  using _restoreClock = {
    [Symbol.dispose]() {
      vi.useRealTimers();
    },
  };

  const urlG1 = grantUrl();
  const urlProactive = grantUrl();
  const urlG2 = grantUrl();
  const urlG3 = grantUrl();
  const urlG4 = grantUrl();

  let activeUrl = urlG1;
  let expiresAt = baseNow + 120_000;
  let renewCalls = 0;
  let failRenew = false;
  const renewUrls = [urlG2, urlG3, urlG4];
  let renewSuccesses = 0;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  using _sdk = stubGlobal("bottega", {
    db: {
      query: async () => ({ rows: [], hasMore: false }),
      exec: async () => ({ changes: 0, lastInsertRowid: 0 }),
    },
    files: {
      url: () => activeUrl,
      get accessExpiresAt() {
        return expiresAt;
      },
    },
    assets: {
      renew: async () => {
        renewCalls += 1;
        if (failRenew) {
          throw new Error("renew failed");
        }
        activeUrl = renewUrls[renewSuccesses] ?? grantUrl();
        renewSuccesses += 1;
        expiresAt = fakeNow + 120_000;
      },
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => set.delete(listener);
    },
  });

  const emit = (event: string) => {
    for (const listener of listeners.get(event) ?? []) listener(undefined);
  };

  const { ResilientVideo } = await import("../media/ResilientVideo");
  await initBaseLocale("en");

  const videoAttachment = {
    id: `${"f".repeat(64)}.mp4`,
    name: "sample.mp4",
    type: "video/mp4",
    size: mp4Bytes.byteLength,
  };

  await using screen = await render(
    <BaseLocaleProvider>
      <ResilientVideo attachment={videoAttachment} />
    </BaseLocaleProvider>,
  );

  const video = screen.container.querySelector("video")!;
  await expect.poll(() => video.readyState).toBeGreaterThanOrEqual(1);
  expect(video.getAttribute("src")).toBe(urlG1);

  // Treat seeks as unbuffered so range-seek recovery paths execute deterministically against the real MP4.
  const emptyRanges = { length: 0, start: () => 0, end: () => 0 } as unknown as TimeRanges;
  Object.defineProperty(video, "buffered", { get: () => emptyRanges, configurable: true });

  // 1. fileaccesschange caches the newer URL without hot-swapping the active <video>.src.
  activeUrl = urlProactive;
  expiresAt = baseNow + 120_000;
  await act(() => {
    emit("fileaccesschange");
  });
  expect(video.getAttribute("src")).toBe(urlG1);
  expect(renewCalls).toBe(0);

  // 2. Layer 1: seeking an unbuffered position switches to the cached newer URL without calling renew().
  await act(() => {
    video.currentTime = 0.8;
  });
  await expect.poll(() => video.getAttribute("src")).toBe(urlProactive);
  await expect.poll(() => video.readyState).toBeGreaterThanOrEqual(1);
  expect(renewCalls).toBe(0);

  // Advance fake clock across urlProactive's active expiry threshold (expiresAt - 30s) -> proactive renew().
  setClock(baseNow + 95_000);
  await act(() => {
    video.currentTime = 1.2;
  });
  await expect.poll(() => renewCalls).toBe(1);
  await expect.poll(() => video.getAttribute("src")).toBe(urlG2);
  await expect.poll(() => video.readyState).toBeGreaterThanOrEqual(1);
  // Restoring currentTime on loadedmetadata must not trigger recursive renewal.
  expect(renewCalls).toBe(1);

  // Failed proactive renewal must not reload the expiring URL or loop infinitely on a seek, and caps at 3 attempts.
  setClock(baseNow + 95_000 + 95_000);
  failRenew = true;
  await act(() => {
    video.currentTime = 0.4;
  });
  await expect.poll(() => renewCalls).toBe(2);
  expect(video.getAttribute("src")).toBe(urlG2);
  await act(() => {
    video.currentTime = 0.9;
  });
  await expect.poll(() => renewCalls).toBe(3);
  await act(() => {
    video.currentTime = 1.4;
  });
  await expect.poll(() => renewCalls).toBe(4);
  await expect.element(screen.getByRole("alert")).toBeVisible();

  // Manual Retry recovers cleanly once renewal succeeds again.
  failRenew = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await expect.poll(() => renewCalls).toBe(5);
  const recoveredVideo = screen.container.querySelector("video")!;
  Object.defineProperty(recoveredVideo, "buffered", { get: () => emptyRanges, configurable: true });
  await expect.poll(() => recoveredVideo.getAttribute("src")).toBe(urlG3);
  await act(() => {
    recoveredVideo.dispatchEvent(new Event("canplay"));
  });

  // 3. Layer 2: media error triggers renew + reload.
  await act(() => {
    recoveredVideo.dispatchEvent(new Event("error"));
  });
  await expect.poll(() => renewCalls).toBe(6);
  await expect.poll(() => recoveredVideo.getAttribute("src")).toBe(urlG4);
  await act(() => {
    recoveredVideo.dispatchEvent(new Event("canplay"));
  });

  // 4. Layer 3: 1200 ms unbuffered stall watchdog triggers renew + reload (iOS AVFoundation 401 fallback),
  //    and rearms even if a proactive seeking renewal fails after waiting.
  const urlG5 = grantUrl();
  const urlG6 = grantUrl();
  renewUrls.push(urlG5, urlG6);
  vi.useFakeTimers({ now: baseNow + 200_000 });
  Object.defineProperty(recoveredVideo, "paused", { value: false, configurable: true });
  Object.defineProperty(recoveredVideo, "readyState", { value: 1, configurable: true });
  await act(() => {
    recoveredVideo.dispatchEvent(new Event("waiting"));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_200);
  });
  await expect.poll(() => renewCalls).toBe(7);
  await expect.poll(() => recoveredVideo.getAttribute("src")).toBe(urlG5);

  // waiting -> seeking -> rejected proactive renewal must rearm the 1200 ms watchdog instead of hanging.
  setClock(baseNow + 400_000);
  failRenew = true;
  await act(() => {
    recoveredVideo.dispatchEvent(new Event("waiting"));
    recoveredVideo.dispatchEvent(new Event("seeking"));
  });
  await expect.poll(() => renewCalls).toBe(8);
  failRenew = false;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_200);
  });
  await expect.poll(() => renewCalls).toBe(9);
  await expect.poll(() => recoveredVideo.getAttribute("src")).toBe(urlG6);
});
