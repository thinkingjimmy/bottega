/**
 * [INPUT]: The real Base table, its DOM viewport, and a paged project data fixture.
 * [OUTPUT]: Checks that an open editor survives virtual scrolling and Tab commits to the original record.
 * [POS]: Browser coverage for Base table focus and virtual rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useRef, useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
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
