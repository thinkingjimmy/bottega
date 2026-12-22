/**
 * [INPUT]: The real Base table, its DOM viewport, and a paged project data fixture.
 * [OUTPUT]: Checks virtual scroll editing, committed-following sequential edits, four-tier row heights, compact multiline protection, and mobile rich-media column widths.
 * [POS]: Browser coverage for Base table focus, editing, layout, and virtual rows.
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
          mobileSelection={{ active: false, selected: {}, toggle: noop }}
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

  // 1. Primary-key edit 2 -> 9 while a cross-cell select edit is queued on the same row:
  // the queued select edit must adopt committed key=9 & new recordRevision without row_identity_changed.
  holdNextSave = true;
  await userEvent.click(screen.getByRole("button", { name: "ID: 2", exact: true }));
  const idInput = screen.getByRole("textbox", { name: "ID", exact: true });
  await userEvent.fill(idInput, "9");
  const row2Select = container.querySelectorAll<HTMLSelectElement>(
    'tbody select[aria-label="Status"]',
  )[1]!;
  await userEvent.selectOptions(row2Select, "done");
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
  const row1Select = container.querySelectorAll<HTMLSelectElement>(
    'tbody select[aria-label="Status"]',
  )[0]!;
  await userEvent.selectOptions(row1Select, "review");
  await expect.poll(() => updateCalls.length).toBe(1);
  await userEvent.selectOptions(row1Select, "open");
  row1Select.focus();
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
  await userEvent.selectOptions(row1Select, "review");
  await expect.poll(() => updateCalls.length).toBe(1);
  await userEvent.selectOptions(row1Select, "open");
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
      __base_storage: "ittt",
    },
    {
      id: 2,
      media: "[]",
      status: "done",
      notes: "Single line",
      __base_storage: "ittt",
    },
    {
      id: 3,
      media: "[]",
      status: "open",
      notes: "Hello world",
      __base_storage: "ittt",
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
    ],
    views: [],
  };
  const noop = () => {};

  function DesktopHarness({ rowHeight }: { rowHeight: TableRowHeight }) {
    const [revision, setRevision] = useState(0);
    const next = useRef(0);
    return (
      <BaseLocaleProvider>
        <TableView
          table={table}
          revision={revision}
          view={{ kind: "table", id: "media", name: "Media", config: { rowHeight } }}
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
    width: "760px",
    height: "460px",
  });
  await using screen = await render(<DesktopHarness rowHeight="compact" />, { container });
  await expect.element(screen.getByText("Single line")).toBeVisible();

  // Desktop four row-height tiers render exact row heights.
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
          mobileSelection={{ active: false, selected: {}, toggle: noop }}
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
          mobileSelection={{ active: false, selected: {}, toggle: noop }}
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
