/**
 * [INPUT]: SpaceAppDataPageView rendered with injected in-memory backend callbacks and Atom state (zero vi.mock).
 * [OUTPUT]: Verifies hidden tables stay hidden, row deletion by PK, retention conflicts, and whole-dataset deletion from a table.
 * [POS]: Browser coverage for isolated App dataset management in Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  AppDataId,
  type AppDataChanged,
  type AppDataSummary,
  type ProjectDbApplyRetentionResult,
  type ProjectDbPreviewRetentionResult,
  type ProjectDbQueryResult,
  type ProjectDbTablesResult,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ToastProvider } from "../../components/ui/toast";
import { SpaceAppDataPageView, type SpaceAppDataBackend } from "./SpaceAppDataPage";

const envId = EnvironmentId.make("env-1");
const dataId = AppDataId.make("data-isolated-reader");

const baseSummary: AppDataSummary = {
  dataId,
  appId: "reader-app",
  name: "Reading Archive",
  description: "Isolated browsing archive",
  timeZone: "UTC",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-27T08:00:00.000Z",
  quotaBytes: 268_435_456,
  sizeBytes: 32_768,
  dataVersion: 5,
  schemaVersion: 1,
  retentionPolicy: {
    table: "history_items",
    keyColumn: "item_id",
    timeColumn: "last_seen_at",
    timeZone: "UTC",
    keepDays: 30,
    maxRows: 5000,
  },
  tables: [
    {
      tableId: "tbl_history01",
      name: "history_items",
      description: "Main",
      hidden: false,
      rowCount: 2,
    },
    { name: "helper_views", description: "Hidden events", hidden: true, rowCount: 10 },
    { name: "helper_state", description: "Hidden state", hidden: true, rowCount: 1 },
  ],
  authorizedProjectCount: 2,
};

const tablesResponse: ProjectDbTablesResult = [
  {
    tableId: "tbl_history01",
    name: "history_items",
    description: "Main",
    hidden: false,
    rowCount: 2,
    columns: [
      { name: "item_id", type: "TEXT", notNull: true, primaryKey: true },
      { name: "title", type: "TEXT", notNull: true, primaryKey: false },
      { name: "url", type: "TEXT", notNull: true, primaryKey: false },
      { name: "last_seen_at", type: "TEXT", notNull: true, primaryKey: false },
    ],
  },
  {
    name: "helper_views",
    description: "Hidden events",
    hidden: true,
    rowCount: 10,
    columns: [{ name: "id", type: "INTEGER", notNull: true, primaryKey: true }],
  },
];

const rowsResponse: ProjectDbQueryResult = {
  rows: [
    {
      item_id: "item-1",
      title: "First saved entry",
      url: "https://example.com/posts/1",
      last_seen_at: "2026-12-27T07:30:00.000Z",
    },
    {
      item_id: "item-2",
      title: "Second saved entry",
      url: "https://example.com/posts/2",
      last_seen_at: "2026-12-26T12:00:00.000Z",
    },
  ],
  hasMore: false,
};

it("hides helper tables, deletes rows by PK, recovers from retention conflict, and deletes whole dataset via appData.delete", async () => {
  let previewCalls = 0;
  let applyCalls = 0;
  const execSql = vi.fn(async () => ({ changes: 1, lastInsertRowid: 0 }));
  const applyRetentionPolicy = vi.fn(async () => {
    applyCalls += 1;
    if (applyCalls === 1) {
      return {
        status: "conflict",
        rowsDeleted: 0,
        eventRowsDeleted: 0,
        dataVersion: 6,
        dayKey: "2026-12-27",
        cutoffUtc: "2026-11-28T00:00:00.000Z",
      } satisfies ProjectDbApplyRetentionResult;
    }
    return {
      status: "applied",
      rowsDeleted: 2,
      eventRowsDeleted: 3,
      dataVersion: 7,
      dayKey: "2026-12-27",
      cutoffUtc: "2026-11-28T00:00:00.000Z",
    } satisfies ProjectDbApplyRetentionResult;
  });
  const deleteDataset = vi.fn(async () => {});
  const onBack = vi.fn();
  const onBackToSpace = vi.fn();
  const notes = {
    tableId: "tbl_notes01",
    name: "notes",
    description: "Saved notes",
    hidden: false,
    rowCount: 3,
  };

  const backend: SpaceAppDataBackend = {
    summaryAtom: Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
      AsyncResult.success({ ...baseSummary, tables: [...baseSummary.tables, notes] }),
    ),
    changeAtom: Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(AsyncResult.initial()),
    canWrite: true,
    canDeleteDataset: true,
    loadTables: async () => [...tablesResponse, { ...notes, columns: [] }],
    queryRows: async () => rowsResponse,
    execSql,
    previewRetentionPolicy: async () => {
      previewCalls += 1;
      return {
        rowsToDelete: previewCalls === 1 ? 1 : 2,
        eventRowsToDelete: 3,
        dataVersion: previewCalls === 1 ? 5 : 6,
        dayKey: "2026-12-27",
        cutoffUtc: "2026-11-28T00:00:00.000Z",
      } satisfies ProjectDbPreviewRetentionResult;
    },
    applyRetentionPolicy,
    deleteDataset,
  };

  await using _screen = await render(
    <ToastProvider>
      <SidebarProvider>
        <SpaceAppDataPageView
          dataId={dataId}
          environmentId={envId}
          initialTableId="tbl_history01"
          backend={backend}
          onBack={onBack}
          onBackToSpace={onBackToSpace}
        />
      </SidebarProvider>
    </ToastProvider>,
  );

  // Management stays on the selected table, even though deletion affects both visible tables.
  await expect.element(page.getByText("First saved entry")).toBeVisible();
  await expect.element(page.getByText("history_items")).toBeVisible();
  expect(document.body.textContent).not.toContain(notes.name);
  expect(document.body.textContent).not.toContain("helper_views");
  expect(document.body.textContent).not.toContain("helper_state");

  // Delete single row invokes execSql with exact primary key parameter.
  const deleteButtons = page.getByRole("button", { name: "Delete row" });
  await userEvent.click(deleteButtons.first());
  expect(execSql).toHaveBeenCalledWith(
    envId,
    expect.objectContaining({
      dataId,
      sql: 'DELETE FROM "history_items" WHERE "item_id" = ?',
      params: ["item-1"],
    }),
  );

  // Open Retention dialog -> first apply hits conflict -> shows notice & re-previews -> second apply succeeds with fresh version 6.
  await userEvent.click(page.getByRole("button", { name: "Retention" }));
  await expect.element(page.getByText(/Will delete 1 rows and 3 events/i)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Apply policy" }));
  await expect.element(page.getByText(/Data changed while you were previewing/i)).toBeVisible();
  await expect.element(page.getByText(/Will delete 2 rows and 3 events/i)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Apply policy" }));
  await vi.waitFor(() => {
    expect(applyCalls).toBe(2);
  });
  expect(applyRetentionPolicy).toHaveBeenLastCalledWith(
    envId,
    expect.objectContaining({
      dataId,
      expectedDataVersion: 6,
      expectedDayKey: "2026-12-27",
    }),
  );

  // Whole-dataset delete warns about authorized projects and calls deleteDataset (never trashTable).
  await userEvent.click(page.getByRole("button", { name: "Delete dataset" }));
  await expect.element(page.getByRole("alertdialog").getByText(/^5 rows ·/)).toBeVisible();
  await expect
    .element(page.getByText(/Read access for 2 authorized projects will be revoked/i))
    .toBeVisible();
  const confirmBtn = page.getByRole("alertdialog").getByRole("button", { name: "Delete dataset" });
  await userEvent.click(confirmBtn);
  await vi.waitFor(() => {
    expect(deleteDataset).toHaveBeenCalledWith(envId, dataId);
  });
  expect(onBackToSpace).toHaveBeenCalledTimes(1);
  expect(onBack).not.toHaveBeenCalled();
});

it("clears stale rows and disables delete when switching tables while the second query is pending, and refreshes on repeated same-table writes (F4, F19)", async () => {
  const twoTables: ProjectDbTablesResult = [
    {
      name: "history_items",
      description: "History",
      hidden: false,
      rowCount: 1,
      columns: [
        { name: "id", type: "INTEGER", notNull: true, primaryKey: true },
        { name: "title", type: "TEXT", notNull: true, primaryKey: false },
      ],
    },
    {
      name: "saved_notes",
      description: "Notes",
      hidden: false,
      rowCount: 1,
      columns: [
        { name: "id", type: "INTEGER", notNull: true, primaryKey: true },
        { name: "title", type: "TEXT", notNull: true, primaryKey: false },
      ],
    },
  ];

  const pendingSecondTable = Promise.withResolvers<ProjectDbQueryResult>();
  let historyQueryCount = 0;
  const execSql = vi.fn(async () => ({ changes: 1, lastInsertRowid: 0 }));
  const changeAtom = Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(
    AsyncResult.initial(),
  );

  const backend: SpaceAppDataBackend = {
    summaryAtom: Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
      AsyncResult.success({
        ...baseSummary,
        tables: [
          { name: "history_items", description: "History", hidden: false, rowCount: 1 },
          { name: "saved_notes", description: "Notes", hidden: false, rowCount: 1 },
        ],
      }),
    ),
    changeAtom,
    canWrite: true,
    canDeleteDataset: true,
    loadTables: async () => twoTables,
    queryRows: async (_envId, input) => {
      if (input.sql.includes('"saved_notes"')) {
        return pendingSecondTable.promise;
      }
      historyQueryCount += 1;
      return {
        rows: [{ id: 1, title: `History row v${historyQueryCount}` }],
        hasMore: false,
      };
    },
    execSql,
    previewRetentionPolicy: async () => ({
      rowsToDelete: 0,
      eventRowsToDelete: 0,
      dataVersion: 5,
      dayKey: "2026-12-27",
      cutoffUtc: null,
    }),
    applyRetentionPolicy: async () => ({
      status: "applied",
      rowsDeleted: 0,
      eventRowsDeleted: 0,
      dataVersion: 6,
      dayKey: "2026-12-27",
      cutoffUtc: null,
    }),
    deleteDataset: async () => {},
  };

  const registry = AtomRegistry.make();
  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceAppDataPageView
            dataId={dataId}
            environmentId={envId}
            backend={backend}
            onBack={() => {}}
          />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByText("History row v1")).toBeVisible();

  // F19: Two consecutive writes to the same table with incrementing revisions trigger fresh queries both times.
  registry.set(
    changeAtom,
    AsyncResult.success({
      dataId,
      tables: ["history_items"],
      schemaChanged: false,
      revision: 1,
      source: "app",
      at: "2026-12-27T08:01:00.000Z",
    }),
  );
  await expect.element(page.getByText("History row v2")).toBeVisible();

  registry.set(
    changeAtom,
    AsyncResult.success({
      dataId,
      tables: ["history_items"],
      schemaChanged: false,
      revision: 2,
      source: "app",
      at: "2026-12-27T08:01:00.000Z",
    }),
  );
  await expect.element(page.getByText("History row v3")).toBeVisible();

  // F4: Switch to saved_notes while its query remains unresolved -> old history_items rows disappear & Clear data is disabled.
  await userEvent.click(page.getByRole("tab", { name: /saved_notes/i }));
  await expect.element(page.getByText("Loading rows…")).toBeVisible();
  expect(document.body.textContent).not.toContain("History row v3");
  expect(screen.container.querySelectorAll('button[aria-label="Delete row"]').length).toBe(0);
  await expect.element(page.getByRole("button", { name: "Clear data" })).toBeDisabled();

  // Once saved_notes resolves, its row renders and Delete row targets saved_notes (never history_items).
  pendingSecondTable.resolve({
    rows: [{ id: 1, title: "Saved note row" }],
    hasMore: false,
  });
  await expect.element(page.getByText("Saved note row")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Delete row" }).first());
  expect(execSql).toHaveBeenCalledWith(
    envId,
    expect.objectContaining({
      dataId,
      sql: 'DELETE FROM "saved_notes" WHERE "id" = ?',
      params: [1],
      expectedChanges: 1,
    }),
  );
});

it("displays query errors immediately instead of spinning forever while keeping mutations disabled (F34)", async () => {
  let connected = false;
  const backend: SpaceAppDataBackend = {
    summaryAtom: Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
      AsyncResult.success(baseSummary),
    ),
    changeAtom: Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(AsyncResult.initial()),
    canWrite: true,
    canDeleteDataset: true,
    loadTables: async () => tablesResponse,
    queryRows: async () => {
      if (!connected) throw new Error("Simulated SQLite read failure");
      return rowsResponse;
    },
    execSql: async () => ({ changes: 0, lastInsertRowid: 0 }),
    previewRetentionPolicy: async () => ({
      rowsToDelete: 0,
      eventRowsToDelete: 0,
      dataVersion: 5,
      dayKey: "2026-12-27",
      cutoffUtc: null,
    }),
    applyRetentionPolicy: async () => ({
      status: "applied",
      rowsDeleted: 0,
      eventRowsDeleted: 0,
      dataVersion: 6,
      dayKey: "2026-12-27",
      cutoffUtc: null,
    }),
    deleteDataset: async () => {},
  };

  await using _screen = await render(
    <ToastProvider>
      <SidebarProvider>
        <SpaceAppDataPageView
          dataId={dataId}
          environmentId={envId}
          backend={backend}
          onBack={() => {}}
        />
      </SidebarProvider>
    </ToastProvider>,
  );

  await expect.element(page.getByRole("alert")).toHaveTextContent("Simulated SQLite read failure");
  await expect.element(page.getByRole("button", { name: "Clear data" })).toBeDisabled();
  connected = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByText("First saved entry")).toBeVisible();
});

it.each([
  ["x-reader", "Likes"],
  ["reader-app", "x_likes"],
])("keeps the selected table's title and physical query separate for %s", async (appId, title) => {
  const likes = { ...baseSummary.tables[0]!, tableId: "tbl_likes01", name: "x_likes" };
  const read = vi.fn<SpaceAppDataBackend["queryRows"]>(async () => rowsResponse);
  const unavailable = async () => {
    throw new Error("Unexpected management action");
  };
  const backend: SpaceAppDataBackend = {
    summaryAtom: Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
      AsyncResult.success({ ...baseSummary, appId, tables: [...baseSummary.tables, likes] }),
    ),
    changeAtom: Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(AsyncResult.initial()),
    canWrite: true,
    canDeleteDataset: false,
    loadTables: async () => [...tablesResponse, { ...tablesResponse[0]!, ...likes }],
    queryRows: read,
    execSql: unavailable,
    previewRetentionPolicy: unavailable,
    applyRetentionPolicy: unavailable,
    deleteDataset: unavailable,
  };
  const surface = (inline: boolean) => (
    <ToastProvider>
      <SidebarProvider>
        <SpaceAppDataPageView
          dataId={dataId}
          environmentId={envId}
          initialTableId={likes.tableId}
          inBase={inline}
          backend={backend}
          onBack={() => {}}
        />
      </SidebarProvider>
    </ToastProvider>
  );
  await using screen = await render(surface(true));
  await expect.element(page.getByText(title, { exact: true })).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  expect(page.getByRole("table").elements()).toHaveLength(0);
  if (appId === "x-reader") {
    expect(page.getByRole("button", { name: "Delete row" }).elements()).toHaveLength(0);
  } else {
    await userEvent.click(page.getByRole("button", { name: "Delete row" }));
    await expect.element(page.getByRole("dialog").getByText("First saved entry")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(page.getByRole("table").elements()).toHaveLength(0);

    // The same primary key can identify a different row by the time the dialog reopens.
    const pending = Promise.withResolvers<ProjectDbQueryResult>();
    read.mockReturnValueOnce(pending.promise);
    await userEvent.click(page.getByRole("button", { name: "Delete row" }));
    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    expect(dialog.getByRole("button", { name: "Delete row" }).elements()).toHaveLength(0);
    pending.resolve({
      rows: [{ ...rowsResponse.rows[0], title: "Replacement entry" }],
      hasMore: false,
    });
    await expect.element(dialog.getByText("Replacement entry")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
  }
  await screen.rerender(surface(false));
  await expect.element(page.getByText("First saved entry")).toBeVisible();
  await expect.element(page.getByText(title, { exact: true })).toBeVisible();
  for (const name of ["Delete row", "Clear data"]) {
    expect(page.getByRole("button", { name }).elements().length > 0).toBe(appId !== "x-reader");
  }
  expect(read).toHaveBeenCalledWith(
    envId,
    expect.objectContaining({
      sql: expect.stringContaining('FROM "x_likes"'),
    }),
    expect.any(AbortSignal),
  );
});
