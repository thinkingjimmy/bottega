/**
 * [INPUT]: Browser IndexedDB APIs and the shared client-runtime HTML render cache engine.
 * [OUTPUT]: Singleton persistent + in-memory cache (`htmlRenderCache`) for immutable HTML renders.
 * [POS]: Storage-only layer imported by connection cleanup and the HTML render loader without cycles.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  createHtmlRenderCache,
  type HtmlRenderCacheMeta,
  type HtmlRenderStorage,
} from "@t3tools/client-runtime/bottega/html-render-cache";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { htmlRenderNeedsIndependentCsp } from "@t3tools/shared/bottega/htmlRenderCsp";

const DATABASE_NAME = "bottega:html-renders";
const DATABASE_VERSION = 1;
const META_STORE_NAME = "meta";
const DOCUMENT_STORE_NAME = "documents";
const ENVIRONMENT_INDEX_NAME = "by-environment";

let database: Promise<IDBDatabase> | undefined;
let connection: IDBDatabase | undefined;

function forget(db: IDBDatabase) {
  if (connection !== db) return;
  connection = undefined;
  database = undefined;
}

function openDatabase(): Promise<IDBDatabase> {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      database = undefined;
      reject(new Error("IndexedDB is unavailable."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.addEventListener("upgradeneeded", () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE_NAME)) {
        const metaStore = db.createObjectStore(META_STORE_NAME);
        metaStore.createIndex(ENVIRONMENT_INDEX_NAME, "environmentId", { unique: false });
      }
      if (!db.objectStoreNames.contains(DOCUMENT_STORE_NAME)) {
        db.createObjectStore(DOCUMENT_STORE_NAME);
      }
    });
    request.addEventListener("success", () => {
      const db = request.result;
      db.addEventListener("close", () => forget(db));
      // Another tab upgrading or deleting the cache waits on this connection.
      db.addEventListener("versionchange", () => {
        forget(db);
        db.close();
      });
      connection = db;
      database = Promise.resolve(db);
      resolve(db);
    });
    request.addEventListener("error", () => {
      database = undefined;
      reject(request.error);
    });
    request.addEventListener("blocked", () =>
      reject(new Error("HTML render cache is blocked by another tab.")),
    );
  }));
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
}

function requestValue<A>(request: IDBRequest<A>): Promise<A> {
  return new Promise<A>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

async function withTransaction<A>(
  stores: ReadonlyArray<string>,
  mode: IDBTransactionMode,
  use: (transaction: IDBTransaction) => Promise<A> | A,
  retry = true,
): Promise<A> {
  const db = await openDatabase();
  let transaction: IDBTransaction;
  try {
    transaction = db.transaction([...stores], mode);
  } catch (error) {
    // Browsers can close an IndexedDB connection without firing a close event.
    if (error instanceof DOMException && error.name === "InvalidStateError") {
      forget(db);
      if (retry) return withTransaction(stores, mode, use, false);
    }
    throw error;
  }
  const done = completed(transaction);
  // Observe the transaction completion promise even if `use(transaction)` throws or rejects.
  let result: A;
  try {
    result = await use(transaction);
  } catch (error) {
    await done.catch(() => {});
    throw error;
  }
  await done;
  return result;
}

function isCacheMeta(value: unknown): value is HtmlRenderCacheMeta {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as HtmlRenderCacheMeta).key === "string" &&
    typeof (value as HtmlRenderCacheMeta).environmentId === "string" &&
    typeof (value as HtmlRenderCacheMeta).attachmentId === "string" &&
    typeof (value as HtmlRenderCacheMeta).sizeBytes === "number" &&
    typeof (value as HtmlRenderCacheMeta).lastAccessedAt === "number"
  );
}

const indexedDbHtmlRenderStorage: HtmlRenderStorage = {
  get: async (key) => {
    try {
      return await withTransaction([DOCUMENT_STORE_NAME], "readonly", async (tx) => {
        const value: unknown = await requestValue(tx.objectStore(DOCUMENT_STORE_NAME).get(key));
        return typeof value === "string" ? value : null;
      });
    } catch {
      return null;
    }
  },
  listMeta: async () => {
    try {
      return await withTransaction([META_STORE_NAME], "readonly", async (tx) => {
        const rows: unknown = await requestValue(tx.objectStore(META_STORE_NAME).getAll());
        return Array.isArray(rows) ? rows.filter(isCacheMeta) : [];
      });
    } catch {
      return [];
    }
  },
  put: async (key, meta, html) => {
    await withTransaction([META_STORE_NAME, DOCUMENT_STORE_NAME], "readwrite", (tx) => {
      tx.objectStore(META_STORE_NAME).put(meta, key);
      tx.objectStore(DOCUMENT_STORE_NAME).put(html, key);
    });
  },
  touch: async (key, lastAccessedAt) => {
    await withTransaction([META_STORE_NAME], "readwrite", async (tx) => {
      const store = tx.objectStore(META_STORE_NAME);
      const existing: unknown = await requestValue(store.get(key));
      if (!isCacheMeta(existing)) return;
      store.put({ ...existing, lastAccessedAt } satisfies HtmlRenderCacheMeta, key);
    });
  },
  remove: async (keys) => {
    if (keys.length === 0) return;
    await withTransaction([META_STORE_NAME, DOCUMENT_STORE_NAME], "readwrite", (tx) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      const documentStore = tx.objectStore(DOCUMENT_STORE_NAME);
      for (const key of keys) {
        metaStore.delete(key);
        documentStore.delete(key);
      }
    });
  },
  removeByEnvironment: async (environmentId: EnvironmentId) => {
    await withTransaction([META_STORE_NAME, DOCUMENT_STORE_NAME], "readwrite", async (tx) => {
      const metaStore = tx.objectStore(META_STORE_NAME);
      const documentStore = tx.objectStore(DOCUMENT_STORE_NAME);
      const keys = await requestValue(
        metaStore.index(ENVIRONMENT_INDEX_NAME).getAllKeys(IDBKeyRange.only(environmentId)),
      );
      for (const key of keys) {
        metaStore.delete(key);
        documentStore.delete(key);
      }
    });
  },
};

export const htmlRenderCache = createHtmlRenderCache({
  storage: indexedDbHtmlRenderStorage,
  canCacheHtml: (html) => !htmlRenderNeedsIndependentCsp(html),
});
