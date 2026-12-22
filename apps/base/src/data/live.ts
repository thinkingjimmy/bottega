/**
 * [INPUT]: SDK change notifications, catalog readers, and view queries.
 * [OUTPUT]: Live catalog, cancellable view data, and incremental pages.
 * [POS]: Keeps the last rendered snapshot on screen while reads are in flight.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readCatalog, fieldsTable, viewsTable, type BaseTable } from "./catalog";
import { sdk } from "./sdk";

type Catalog = { tables?: BaseTable[]; revision: number; error?: unknown };

function catalogStore() {
  let snapshot: Catalog = { revision: 0 };
  let inFlight: Promise<number> | undefined;
  let metadataDirty = true;
  let dirty = false;
  let stopSubscription: (() => void) | undefined;
  const listeners = new Set<(snapshot: Catalog) => void>();

  async function load() {
    while (dirty) {
      const metadata = metadataDirty;
      dirty = false;
      metadataDirty = false;
      try {
        const tables = await readCatalog(snapshot.tables, metadata);
        snapshot = { tables, revision: snapshot.revision + 1 };
      } catch (error) {
        metadataDirty ||= metadata;
        snapshot = { ...snapshot, error };
      }
      for (const listen of listeners) listen(snapshot);
    }
    return snapshot.revision;
  }

  function refresh(metadata = false) {
    dirty = true;
    metadataDirty ||= metadata;
    return (inFlight ??= load().finally(() => {
      inFlight = undefined;
    }));
  }

  function ensureStarted() {
    if (stopSubscription) return;
    stopSubscription = sdk.db.subscribe([], ({ tables, schemaChanged }) => {
      void refresh(schemaChanged || tables.includes(fieldsTable) || tables.includes(viewsTable));
    });
    void refresh(true);
  }

  return {
    refresh,
    warm: ensureStarted,
    current: () => snapshot,
    start(listener: (snapshot: Catalog) => void) {
      listeners.add(listener);
      ensureStarted();
      listener(snapshot);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stopSubscription?.();
          stopSubscription = undefined;
        }
      };
    },
  };
}

type CatalogStore = ReturnType<typeof catalogStore>;
let pendingInitialCatalogStore: CatalogStore | undefined;

export function warmInitialCatalog() {
  if (pendingInitialCatalogStore) return;
  const store = catalogStore();
  store.warm();
  pendingInitialCatalogStore = store;
}

function claimInitialCatalogStore(): CatalogStore {
  if (pendingInitialCatalogStore) {
    const store = pendingInitialCatalogStore;
    pendingInitialCatalogStore = undefined;
    return store;
  }
  return catalogStore();
}

export function useCatalog() {
  const [store] = useState(claimInitialCatalogStore);
  const [snapshot, setSnapshot] = useState(store.current);
  useEffect(() => store.start(setSnapshot), [store]);
  return { ...snapshot, refresh: store.refresh };
}

type Resource<T> = { key: string; revision: number; data?: T; error?: unknown };

export function useResource<T>(
  key: string,
  revision: number,
  read: (dependency: string) => Promise<T>,
  dependency = "",
) {
  const [result, setResult] = useState<Resource<T>>();
  const load = useEffectEvent(read);

  useEffect(() => {
    let active = true;
    void load(dependency).then(
      (data) => {
        if (active) setResult({ key, data, revision });
      },
      (error: unknown) => {
        if (active)
          setResult((previous) => ({
            ...(previous?.key === key ? previous : {}),
            key,
            revision,
            error,
          }));
      },
    );
    return () => {
      active = false;
    };
  }, [key, revision, dependency]);

  return result?.key === key ? result : undefined;
}

const emptyRows: never[] = [];
type Page<T> = { rows: T[]; more: boolean };

export function usePages<T>(
  key: string,
  revision: number,
  limit: number,
  read: (offset: number) => Promise<Page<T>>,
  visiblePage?: number,
) {
  const [requested, setRequested] = useState({ key, pages: 1 });
  const pages = requested.key === key ? requested.pages : 1;
  const cache = useRef({
    key: "",
    entries: new Map<number, { revision: number; pending: Promise<Page<T>> }>(),
  });
  const response = useResource(
    key,
    revision,
    async (cursor) => {
      const [requestedSize, visible] = cursor.split("/");
      const requestedPages = Number(requestedSize);
      const center = visible === "" ? undefined : Number(visible);
      if (cache.current.key !== key) cache.current = { key, entries: new Map() };
      const scope = cache.current;
      const rows: T[] = [];
      let more = true;
      for (let page = 0; page < requestedPages && more; page += 1) {
        let entry = scope.entries.get(page);
        const active = center === undefined || Math.abs(page - center) <= 1;
        if (!entry || (active && entry.revision !== revision)) {
          const fresh = { revision, pending: read(page * limit) };
          scope.entries.set(page, fresh);
          fresh.pending = fresh.pending.catch((error: unknown) => {
            if (scope.entries.get(page) === fresh) scope.entries.delete(page);
            throw error;
          });
          entry = fresh;
        }
        const result = await entry.pending;
        rows.push(...result.rows);
        more = result.more;
        if (cache.current !== scope) break;
      }
      return { rows, more, pages: requestedPages };
    },
    `${pages}/${visiblePage ?? ""}`,
  );
  const data = response?.data;
  const busy = !response?.error && (!data || data.pages < pages);
  return {
    rows: data?.rows ?? emptyRows,
    revision: response?.revision ?? -1,
    error: response?.error,
    more: data?.more ?? false,
    busy,
    loadMore: () => {
      if (data?.more && !busy) setRequested({ key, pages: pages + 1 });
    },
  };
}
