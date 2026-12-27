/**
 * [INPUT]: SpaceAppDataPageView rendered with injected in-memory backend callbacks and Atom state (zero vi.mock).
 * [OUTPUT]: Verifies hidden tables stay hidden, row deletion by PK, retention conflict re-preview, and whole-dataset deletion via appData.delete.
 * [POS]: Browser coverage for isolated App dataset management in Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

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
  retentionPolicy: {
    table: "history_items",
    keyColumn: "item_id",
    timeColumn: "last_seen_at",
    timeZone: "UTC",
    keepDays: 30,
    maxRows: 5000,
  },
  tables: [
    { name: "history_items", description: "Main", hidden: false, rowCount: 2 },
    { name: "helper_views", description: "Hidden events", hidden: true, rowCount: 10 },
    { name: "helper_state", description: "Hidden state", hidden: true, rowCount: 1 },
  ],
  authorizedProjectCount: 2,
};

const tablesResponse: ProjectDbTablesResult = [
  {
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

  const backend: SpaceAppDataBackend = {
    summaryAtom: Atom.make<AsyncResult.AsyncResult<AppDataSummary, unknown>>(
      AsyncResult.success(baseSummary),
    ),
    changeAtom: Atom.make<AsyncResult.AsyncResult<AppDataChanged, unknown>>(AsyncResult.initial()),
    canWrite: true,
    canDeleteDataset: true,
    loadTables: async () => tablesResponse,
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
    onBack,
  };

  await using _screen = await render(
    <ToastProvider>
      <SidebarProvider>
        <SpaceAppDataPageView dataId={dataId} environmentId={envId} backend={backend} />
      </SidebarProvider>
    </ToastProvider>,
  );

  // Visible table & rows render; hidden helper tables are never rendered.
  await expect.element(page.getByText("First saved entry")).toBeVisible();
  await expect.element(page.getByText("history_items")).toBeVisible();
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
  await expect
    .element(page.getByText(/Read access for 2 authorized projects will be revoked/i))
    .toBeVisible();
  const confirmBtn = page.getByRole("alertdialog").getByRole("button", { name: "Delete dataset" });
  await userEvent.click(confirmBtn);
  await vi.waitFor(() => {
    expect(deleteDataset).toHaveBeenCalledWith(envId, dataId);
  });
  expect(onBack).toHaveBeenCalledTimes(1);
});
