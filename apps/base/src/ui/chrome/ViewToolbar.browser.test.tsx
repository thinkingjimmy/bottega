/**
 * [INPUT]: Compact ViewToolbar with a long table name inside the 302 px content width of a 320 px inset right panel.
 * [OUTPUT]: Checks that the active view tab remains visible and clickable instead of collapsing to 0 px.
 * [POS]: Browser coverage for narrow right-panel toolbar budgeting.
 * [PROTOCOL]: Update this header when making changes.
 */

import "../../base.css";
import { expect, it } from "vite-plus/test";
import { render } from "../../../../web/test/render";
import { TooltipProvider } from "../../components/overlays/tooltip";
import type { BaseTable } from "../../data/catalog";
import { BaseLocaleProvider, initBaseLocale } from "../i18n/translate";
import { TableActionsMenu, TableDescriptionInfo } from "./TableHeader";
import { TableSwitcher } from "./TablePicker";
import { ViewToolbar } from "./ViewToolbar";

const table: BaseTable = {
  name: "VeryLongMonthlyHouseholdExpensesAndReimbursements2026",
  groupLabel: "Finance",
  description: "Tracks all monthly expenses.",
  rowCount: 2,
  columns: [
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
  views: [],
};

it("keeps view tabs visible inside a 302 px panel even with a long table name", async () => {
  await initBaseLocale("en");
  const container = document.createElement("div");
  Object.assign(container.style, { width: "302px", containerType: "inline-size" });
  const noop = () => {};
  const view = { kind: "table" as const, id: "all", name: "All entries", config: {} };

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
