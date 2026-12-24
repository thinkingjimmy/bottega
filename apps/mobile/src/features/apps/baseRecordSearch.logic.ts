/**
 * [INPUT]: Native Base search session state, query edits, pagination triggers, and bridge responses.
 * [OUTPUT]: Pure state transitions for mobile Base native record search with stale-response and deduplication guards.
 * [POS]: Owns search lifecycle state shared by AppRouteScreen, BaseRecordSearchSheet, and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BaseSearchResultItem, BaseSearchState } from "@t3tools/contracts/bottega";
import { maxBaseSearchItems, maxBaseSearchTextLength } from "@t3tools/contracts/baseRoutes";

export const BASE_SEARCH_PAGE_SIZE = 50;

export type BaseRecordSearchResumeStage = "none" | "opening" | "editing";

export interface BaseRecordSearchSession {
  readonly open: boolean;
  readonly tableName: string;
  readonly query: string;
  readonly matchedQuery: string;
  readonly activeRequestId: number;
  readonly items: readonly BaseSearchResultItem[];
  readonly nextOffset: number;
  readonly hasMore: boolean;
  readonly filtered: boolean;
  readonly canAdd: boolean;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly error: string | null;
  readonly pageError: string | null;
  readonly resumeStage: BaseRecordSearchResumeStage;
  readonly refreshLimit: number;
  readonly savedScrollOffset: number;
}

export function normalizeBaseSearchQuery(query: string): string {
  return query.trim().slice(0, maxBaseSearchTextLength);
}

export function createClosedBaseSearchSession(): BaseRecordSearchSession {
  return {
    open: false,
    tableName: "",
    query: "",
    matchedQuery: "",
    activeRequestId: 0,
    items: [],
    nextOffset: 0,
    hasMore: false,
    filtered: false,
    canAdd: false,
    loading: false,
    loadingMore: false,
    error: null,
    pageError: null,
    resumeStage: "none",
    refreshLimit: BASE_SEARCH_PAGE_SIZE,
    savedScrollOffset: 0,
  };
}

export function openBaseSearchSession(
  current: BaseRecordSearchSession,
  tableName: string,
  requestId = current.activeRequestId + 1,
): BaseRecordSearchSession {
  return {
    open: true,
    tableName,
    query: "",
    matchedQuery: "",
    activeRequestId: requestId,
    items: [],
    nextOffset: 0,
    hasMore: false,
    filtered: false,
    canAdd: false,
    loading: true,
    loadingMore: false,
    error: null,
    pageError: null,
    resumeStage: "none",
    refreshLimit: BASE_SEARCH_PAGE_SIZE,
    savedScrollOffset: 0,
  };
}

export function beginBaseSearchQuery(
  current: BaseRecordSearchSession,
  query: string,
  requestId = current.activeRequestId + 1,
): BaseRecordSearchSession {
  if (!current.open) return current;
  return {
    ...current,
    query,
    activeRequestId: requestId,
    loading: true,
    loadingMore: false,
    error: null,
    pageError: null,
    refreshLimit: BASE_SEARCH_PAGE_SIZE,
    savedScrollOffset: 0,
  };
}

export function beginBaseSearchLoadMore(
  current: BaseRecordSearchSession,
  requestId = current.activeRequestId + 1,
): BaseRecordSearchSession | null {
  if (!current.open || current.loading || current.loadingMore || !current.hasMore) {
    return null;
  }
  return {
    ...current,
    activeRequestId: requestId,
    loadingMore: true,
    error: null,
    pageError: null,
  };
}

export function suspendBaseSearchForRecord(
  current: BaseRecordSearchSession,
  scrollOffset = 0,
): BaseRecordSearchSession {
  if (!current.open) return current;
  return {
    ...current,
    open: false,
    loading: false,
    loadingMore: false,
    error: null,
    pageError: null,
    resumeStage: "opening",
    savedScrollOffset: Math.max(0, scrollOffset),
  };
}

export function syncBaseSearchRecordOverlay(
  current: BaseRecordSearchSession,
  hasOverlay: boolean,
  requestId = current.activeRequestId + 1,
): BaseRecordSearchSession {
  if (current.resumeStage === "opening") {
    return hasOverlay ? { ...current, resumeStage: "editing" } : current;
  }
  if (current.resumeStage === "editing" && !hasOverlay) {
    const hasPendingQuery = normalizeBaseSearchQuery(current.query) !== current.matchedQuery;
    if (hasPendingQuery) {
      return {
        ...current,
        open: true,
        resumeStage: "none",
        items: [],
        nextOffset: 0,
        hasMore: false,
        savedScrollOffset: 0,
        activeRequestId: requestId,
        loading: true,
        loadingMore: false,
        error: null,
        pageError: null,
        refreshLimit: BASE_SEARCH_PAGE_SIZE,
      };
    }
    const canRefreshInPlace = current.nextOffset <= maxBaseSearchItems;
    return {
      ...current,
      open: true,
      resumeStage: "none",
      error: null,
      pageError: null,
      loadingMore: false,
      ...(canRefreshInPlace
        ? {
            activeRequestId: requestId,
            loading: true,
            refreshLimit: Math.max(BASE_SEARCH_PAGE_SIZE, current.nextOffset),
          }
        : {
            loading: false,
          }),
    };
  }
  return current;
}

export function applyBaseSearchResult(
  current: BaseRecordSearchSession,
  result: BaseSearchState,
): BaseRecordSearchSession {
  if (!current.open) return current;
  if (result.requestId !== current.activeRequestId) return current;
  if (current.tableName && result.tableName !== current.tableName) return current;

  if (result.error) {
    if (result.offset === 0) {
      return {
        ...current,
        items: [],
        nextOffset: 0,
        hasMore: false,
        loading: false,
        loadingMore: false,
        error: result.error,
        pageError: null,
        filtered: result.filtered ?? current.filtered,
        canAdd: result.canAdd ?? current.canAdd,
      };
    }
    return {
      ...current,
      loading: false,
      loadingMore: false,
      error: null,
      pageError: result.error,
      filtered: result.filtered ?? current.filtered,
      canAdd: result.canAdd ?? current.canAdd,
    };
  }

  let nextItems: readonly BaseSearchResultItem[];
  if (result.offset === 0) {
    nextItems = result.items;
  } else {
    const seen = new Set(current.items.map((item) => item.id));
    const appended = result.items.filter((item) => !seen.has(item.id));
    nextItems = appended.length > 0 ? [...current.items, ...appended] : current.items;
  }

  return {
    ...current,
    matchedQuery: result.query,
    items: nextItems,
    nextOffset: result.offset + result.items.length,
    hasMore: result.hasMore,
    filtered: result.filtered ?? false,
    canAdd: result.canAdd ?? false,
    loading: false,
    loadingMore: false,
    error: null,
    pageError: null,
  };
}
