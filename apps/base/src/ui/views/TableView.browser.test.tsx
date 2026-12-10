/**
 * [INPUT]: The real Base table, its DOM viewport, and a paged project data fixture.
 * [OUTPUT]: Checks that an open editor survives virtual scrolling and Tab commits to the original record.
 * [POS]: Browser coverage for Base table focus and virtual rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render, stubGlobal } from "../../../../web/test/render";
import type { BaseColumn, SqlRow, SqlValue } from "../../core/model/base-values";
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
    page?: { limit?: number; offset?: number },
  ) => {
    const offset = page?.offset ?? 0;
    const end = offset + (page?.limit ?? rows.length);
    return {
      rows: rows.slice(offset, end) as unknown as Row[],
      hasMore: end < rows.length,
      tableVersion: "v1",
    };
  };
  using _sdk = stubGlobal("bottega", {
    db: {
      query,
      async exec(_sql: string, params: SqlValue[]) {
        const [value, storage, key] = params;
        const row = storage === "integer" && rows.find(({ id }) => id === key);
        if (!row) return { changes: 0, lastInsertRowid: 0 };
        row.name = String(value);
        return { changes: 1, lastInsertRowid: row.id };
      },
    },
  });
  const { TableView } = await import("./TableView");
  await initBaseLocale("en");
  const table = {
    name: "Expenses",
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
