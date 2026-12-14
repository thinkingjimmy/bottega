/**
 * [INPUT]: A pending stash image count and the browser tab doing the encoding.
 * [OUTPUT]: A recoverable prompt when the encoder finishes or its tab closes.
 * [POS]: Coordinates prompt stash recovery across tabs that share browser storage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { removeInlineContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import type { PromptStashEntry } from "~/promptStashStore";

const waiting = new Set<string>();

const encoderName = (id: string) => `bottega:stash-images:${id}`;

export async function withStashImageEncoder<T>(id: string, work: () => Promise<T>): Promise<T> {
  const name = encoderName(id);
  if (globalThis.navigator?.locks) return navigator.locks.request(name, work);
  if (!globalThis.indexedDB) return work();
  // On HTTP, an open IndexedDB connection holds off deletion until the encoder or its tab closes.
  const connection = await new Promise<IDBDatabase | null>((resolve) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  try {
    return await work();
  } finally {
    if (connection) {
      connection.close();
      indexedDB.deleteDatabase(name);
    }
  }
}

export function recoverStashImages(entry: PromptStashEntry): PromptStashEntry {
  if (!entry.pendingImageCount) {
    return entry.preparing ? { ...entry, pendingQueueMove: true, preparing: false } : entry;
  }
  let prompt = entry.prompt;
  for (const { kind, contextId } of collectComposerContextReferences(entry.prompt)) {
    if (kind === "image") prompt = removeInlineContextReference(prompt, contextId).prompt;
  }
  return {
    ...entry,
    prompt,
    pendingImageCount: 0,
    preparing: false,
    unreadableImageNames: [
      ...(entry.unreadableImageNames ?? []),
      ...Array.from(
        { length: entry.pendingImageCount },
        (_, index) => `image ${index + 1} (not saved before reload)`,
      ),
    ],
  };
}

export function readStashImagePreparation(entry: PromptStashEntry, recover: (id: string) => void) {
  const locks = globalThis.navigator?.locks;
  if (!entry.pendingImageCount || (!locks && !globalThis.indexedDB))
    return recoverStashImages(entry);
  if (waiting.has(entry.id)) return entry;
  waiting.add(entry.id);
  const finished = () => {
    waiting.delete(entry.id);
    recover(entry.id);
  };
  const name = encoderName(entry.id);
  if (locks) {
    void locks.request(name, finished);
  } else {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = finished;
    request.onerror = () => waiting.delete(entry.id);
  }
  return entry;
}
