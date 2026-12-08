/**
 * [INPUT]: A pending stash image count and the browser tab doing the encoding.
 * [OUTPUT]: A recoverable prompt when the encoder finishes or its tab closes.
 * [POS]: Coordinates prompt stash recovery across tabs that share browser storage.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { PromptStashEntry } from "~/promptStashStore";

const waiting = new Set<string>();

export function withStashImageEncoder<T>(id: string, work: () => T | Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`bottega:stash-images:${id}`, work) : Promise.resolve(work());
}

export function recoverStashImages(entry: PromptStashEntry): PromptStashEntry {
  if (!entry.pendingImageCount) {
    return entry.preparing ? { ...entry, pendingQueueMove: true, preparing: false } : entry;
  }
  return {
    ...entry,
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
  if (!entry.pendingImageCount || !globalThis.navigator?.locks) return recoverStashImages(entry);
  if (!waiting.has(entry.id)) {
    waiting.add(entry.id);
    void withStashImageEncoder(entry.id, () => {
      waiting.delete(entry.id);
      recover(entry.id);
    });
  }
  return entry;
}
