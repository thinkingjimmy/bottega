/**
 * [INPUT]: Base record search session transitions, pagination results, and out-of-order bridge responses.
 * [OUTPUT]: Verifies stale-request rejection, table-mismatch filtering, deduplicated pagination, and error handling.
 * [POS]: Unit tests for native mobile Base record search state logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { maxBaseSearchTextLength } from "@t3tools/contracts/baseRoutes";
import { expect, it } from "vite-plus/test";
import {
  applyBaseSearchResult,
  beginBaseSearchLoadMore,
  beginBaseSearchQuery,
  createClosedBaseSearchSession,
  normalizeBaseSearchQuery,
  openBaseSearchSession,
  suspendBaseSearchForRecord,
  syncBaseSearchRecordOverlay,
} from "./baseRecordSearch.logic";

it("tracks queries, rejects stale/wrong-table responses, advances raw page offsets, handles errors, and restores after record view", () => {
  const closed = createClosedBaseSearchSession();
  const longTableName = `Table_${"x".repeat(260)}`;
  const opened = openBaseSearchSession(closed, longTableName);
  expect(opened).toMatchObject({
    open: true,
    tableName: longTableName,
    activeRequestId: 1,
    nextOffset: 0,
    loading: true,
  });

  // Wrong table response is ignored, while lossless table names over 200 chars match.
  const wrongTable = applyBaseSearchResult(opened, {
    requestId: 1,
    tableName: longTableName.slice(0, 200),
    query: "",
    offset: 0,
    items: [{ id: "99", title: "Wrong" }],
    hasMore: false,
  });
  expect(wrongTable).toBe(opened);

  // Page 1 response populates items and advances nextOffset by raw page count.
  const page1 = applyBaseSearchResult(opened, {
    requestId: 1,
    tableName: longTableName,
    query: "",
    offset: 0,
    items: [
      { id: "k:1:0", title: "Coffee", subtitle: "Category: Food", meta: "#1" },
      { id: "k:1:1", title: "Lunch", subtitle: "Category: Food", meta: "#2" },
    ],
    hasMore: true,
    filtered: true,
    canAdd: true,
  });
  expect(page1).toMatchObject({
    loading: false,
    nextOffset: 2,
    hasMore: true,
    filtered: true,
    canAdd: true,
    items: [
      { id: "k:1:0", title: "Coffee", subtitle: "Category: Food", meta: "#1" },
      { id: "k:1:1", title: "Lunch", subtitle: "Category: Food", meta: "#2" },
    ],
  });

  // Failed pagination preserves existing rows and surfaces a retryable pageError.
  const failingPage2 = beginBaseSearchLoadMore(page1)!;
  expect(failingPage2.loadingMore).toBe(true);
  expect(beginBaseSearchLoadMore(failingPage2)).toBeNull();
  const page2Error = applyBaseSearchResult(failingPage2, {
    requestId: failingPage2.activeRequestId,
    tableName: longTableName,
    query: "",
    offset: 2,
    items: [],
    hasMore: false,
    error: "Temporary read lock",
  });
  expect(page2Error).toMatchObject({
    items: page1.items,
    nextOffset: 2,
    hasMore: true,
    error: null,
    pageError: "Temporary read lock",
    loadingMore: false,
  });

  // Retrying page 2 deduplicates overlapping rows while advancing nextOffset from the raw page.
  const retryPage2 = beginBaseSearchLoadMore(page2Error)!;
  expect(retryPage2.pageError).toBeNull();
  const page2 = applyBaseSearchResult(retryPage2, {
    requestId: retryPage2.activeRequestId,
    tableName: longTableName,
    query: "",
    offset: 2,
    items: [
      { id: "k:1:1", title: "Lunch", subtitle: "Category: Food", meta: "#2" },
      { id: "k:1:2", title: "Dinner", subtitle: "Category: Food", meta: "#3" },
    ],
    hasMore: true,
    filtered: true,
    canAdd: true,
  });
  expect(page2.items.map((item) => item.id)).toEqual(["k:1:0", "k:1:1", "k:1:2"]);
  expect(page2.nextOffset).toBe(4);
  expect(page2.hasMore).toBe(true);

  // Suspending for a record hides the sheet, preserves results and scroll offset, and restores when the record closes.
  const suspended = suspendBaseSearchForRecord(page2, 240);
  expect(suspended).toMatchObject({
    open: false,
    resumeStage: "opening",
    items: page2.items,
    nextOffset: 4,
    savedScrollOffset: 240,
  });
  const editingRecord = syncBaseSearchRecordOverlay(suspended, true);
  expect(editingRecord).toMatchObject({ open: false, resumeStage: "editing" });
  const restored = syncBaseSearchRecordOverlay(editingRecord, false);
  expect(restored).toMatchObject({
    open: true,
    resumeStage: "none",
    items: page2.items,
    nextOffset: 4,
    savedScrollOffset: 240,
    loading: true,
    refreshLimit: 50,
  });

  // Suspending while a new query is pending restarts that query at offset 0 on return instead of pairing old rows with the new query.
  const pendingOver100 = { ...page2, nextOffset: 150 };
  const pendingNewQuery = beginBaseSearchQuery(pendingOver100, "tea");
  const suspendedPending = suspendBaseSearchForRecord(pendingNewQuery, 420);
  const restoredPending = syncBaseSearchRecordOverlay(
    syncBaseSearchRecordOverlay(suspendedPending, true),
    false,
  );
  expect(restoredPending).toMatchObject({
    open: true,
    query: "tea",
    items: [],
    nextOffset: 0,
    hasMore: false,
    savedScrollOffset: 0,
    loading: true,
    refreshLimit: 50,
  });

  // Query normalization clamps once so page 1 and page 2 always query the same string.
  const pasted = `  ${"q".repeat(maxBaseSearchTextLength + 40)}  `;
  expect(normalizeBaseSearchQuery(pasted)).toBe("q".repeat(maxBaseSearchTextLength));

  // Typing and firing a replacement query rejects stale responses and clears stale rows on failure.
  const queried = beginBaseSearchQuery(restored, "cof");
  const stale = applyBaseSearchResult(queried, {
    requestId: retryPage2.activeRequestId,
    tableName: longTableName,
    query: "",
    offset: 0,
    items: [],
    hasMore: false,
  });
  expect(stale).toBe(queried);

  const errored = applyBaseSearchResult(queried, {
    requestId: queried.activeRequestId,
    tableName: longTableName,
    query: "cof",
    offset: 0,
    items: [],
    hasMore: false,
    error: "Database busy",
  });
  expect(errored).toMatchObject({
    items: [],
    nextOffset: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: "Database busy",
    pageError: null,
  });
});
