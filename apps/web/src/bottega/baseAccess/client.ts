/**
 * [INPUT]: Live authenticated environment connections and per-origin IndexedDB.
 * [OUTPUT]: Pinned Base clients, private view storage and draft selection references.
 * [POS]: Web and desktop host. Neither the frame nor a provider sees a device key.
 * [PROTOCOL]: Update this header when making changes.
 */
import { connectBase } from "@t3tools/client-runtime/bottega/base-client";
import {
  referenceSelection,
  BaseProblem,
  type BaseEndpoint,
  type DeviceStore,
} from "@t3tools/client-runtime/bottega/base-access";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BaseSourceRef } from "@t3tools/contracts/bottega";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import { useComposerDraftStore } from "~/composerDraftStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readPreparedConnection } from "~/state/session";
import { baseAccess, runAppCommand } from "../apps/appRpc";

const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("bottega-base", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("settings");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
export const webBaseStore: DeviceStore = {
  exclusive: <T>(key: string, work: () => Promise<T>) =>
    navigator.locks.request("bottega:base:" + key, work),
  async read(key) {
    const db = await database();
    try {
      return await new Promise<string | null>((resolve, reject) => {
        const read = db.transaction("settings").objectStore("settings").get(key);
        read.onsuccess = () => resolve(read.result ?? null);
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  },
  async write(key, value) {
    const db = await database();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(value, key);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  },
};
const connecting = new Map<string, Promise<BaseEndpoint>>();
export function baseClient(environmentId: EnvironmentId, code?: string) {
  const connection = readPreparedConnection(environmentId);
  if (!connection) return Promise.reject<BaseEndpoint>(new BaseProblem({ code: "offline" }));
  const address = new URL(connection.httpBaseUrl);
  const trusted = address.protocol === "https:" || isLocalLoopbackHost(address.hostname);
  const key = JSON.stringify([environmentId, address.origin, code !== undefined]);
  const open = connecting.get(key);
  if (open) return open;
  const next = connectBase(
    environmentId,
    trusted,
    (input) => runAppCommand(appAtomRegistry, baseAccess, { environmentId, input }),
    webBaseStore,
    code,
  )
    .then((endpoint) => ({
      ...endpoint,
      routes: [
        ...new Set([
          ...endpoint.routes,
          ...(isLocalLoopbackHost(address.hostname) ? [] : [address.origin]),
        ]),
      ].slice(0, 8),
    }))
    .finally(() => connecting.delete(key));
  connecting.set(key, next);
  return next;
}
export async function attachSelection(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  source: BaseSourceRef,
  tableId: string,
  selectionId: string,
  label: string,
  pro: BaseEndpoint,
) {
  const mini = await baseClient(environmentId);
  const link = await referenceSelection(mini, threadId, source, tableId, selectionId, label, pro);
  const target = scopeThreadRef(environmentId, threadId);
  const drafts = useComposerDraftStore.getState();
  const text = drafts.getComposerDraft(target)?.prompt ?? "";
  drafts.setPrompt(target, [text, link, ""].join(" ").trimStart());
}
