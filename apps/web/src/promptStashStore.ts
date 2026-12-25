// bottega: Local staging and the host use the same finished prompt format.
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { MAX_STASH_ENTRIES } from "@t3tools/contracts/bottega";
import { StashedPrompt } from "@t3tools/contracts/composerContext";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import { create } from "zustand";

// bottega: Recover orphaned images and normalize legacy preparing entries.
import { recoverStashImages } from "./bottega/composer/stashImagePreparation";
import type { PersistedComposerImageAttachment } from "@t3tools/contracts/bottega";
import { removeInlineContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { createMemoryStorage, type StateStorage } from "./lib/storage";

export const PROMPT_STASH_STORAGE_KEY = "t3code:prompt-stash:v2";
const LEGACY_PROMPT_STASH_STORAGE_KEY = "t3code:prompt-stash:v1";
const PROMPT_STASH_STORAGE_VERSION = 2;

// A sanity bound; storage quota is the real limit and reports its own failure.
// bottega: Both storage layers enforce the same entry limit.
export { MAX_STASH_ENTRIES };
// Share localStorage's ~5MB quota with drafts; record oversized attachments in droppedImageNames.
export const MAX_STASH_ENTRY_ATTACHMENT_CHARS = 2_700_000;

const StashEntrySchema = Schema.Struct({
  // bottega: Device-only fields keep an unfinished or offline prompt safe until its host accepts it.
  ...StashedPrompt.fields,
  environmentId: Schema.optionalKey(EnvironmentId),
  secretEnvironmentId: Schema.optionalKey(EnvironmentId),
  sharingWith: Schema.optionalKey(EnvironmentId),
  restoreRequestId: Schema.optionalKey(Schema.String),
  preparing: Schema.optionalKey(Schema.Boolean), // Older entries used one flag for both operations.
  pendingQueueMove: Schema.optionalKey(Schema.Boolean),
  pendingImageCount: Schema.optionalKey(Schema.Number),
});
export type PromptStashEntry = typeof StashEntrySchema.Type;

const PersistedPromptStashState = Schema.Struct({
  entries: Schema.Array(StashEntrySchema),
});
type PersistedPromptStashState = typeof PersistedPromptStashState.Type;

const decodePersistedPromptStashState = Schema.decodeUnknownSync(PersistedPromptStashState);

export function partitionStashAttachments(
  attachments: ReadonlyArray<PersistedComposerImageAttachment>,
): {
  kept: PersistedComposerImageAttachment[];
  droppedNames: string[];
} {
  const kept: PersistedComposerImageAttachment[] = [];
  const droppedNames: string[] = [];
  let usedChars = 0;
  for (const attachment of attachments) {
    if (usedChars + attachment.dataUrl.length > MAX_STASH_ENTRY_ATTACHMENT_CHARS) {
      droppedNames.push(attachment.name);
      continue;
    }
    usedChars += attachment.dataUrl.length;
    kept.push(attachment);
  }
  return { kept, droppedNames };
}

// Accessing localStorage itself can throw SecurityError before get/set.
function resolveBaseStorage(): { storage: StateStorage; durable: boolean } {
  try {
    if (typeof localStorage !== "undefined") {
      return { storage: localStorage, durable: true };
    }
  } catch {}
  return { storage: createMemoryStorage(), durable: false };
}

const { storage: baseStashStorage, durable: storageIsDurable } = resolveBaseStorage();

const unpersistedFinalizedEntryIds = new Set<string>();
// Locally synthesized orphan entries stay in memory only so they never overwrite storage.
const orphanedEntries = new Map<string, PromptStashEntry>();

// A Web Lock is released when its tab closes or crashes, so other tabs can tell an image that
// is still being encoded from one whose encoder is gone. The lock is requested asynchronously,
// so a tab that gets it first, or has no locks (plain-HTTP LAN origins), asks over a channel
// and takes silence as the encoder being gone.
const encodingLocks = typeof navigator === "undefined" ? undefined : navigator.locks;
const encodingLockName = (entryId: string) => `${PROMPT_STASH_STORAGE_KEY}:encoding:${entryId}`;
const encodingChannel =
  typeof BroadcastChannel === "undefined"
    ? undefined
    : new BroadcastChannel(PROMPT_STASH_STORAGE_KEY);
const ENCODING_REPLY_TIMEOUT_MS = 1_000;
type EncodingMessage = { ask: string } | { encoding: string };
const releaseOwnEncoding = new Map<string, () => void>();
const watchedEncodingEntryIds = new Set<string>();
const answeredEncodingEntryIds = new Set<string>();

function postEncodingMessage(message: EncodingMessage): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is scoped to the origin
  encodingChannel?.postMessage(message);
}

function beginOwnEncoding(entryId: string): void {
  const held = new Promise<void>((resolve) => releaseOwnEncoding.set(entryId, resolve));
  encodingLocks?.request(encodingLockName(entryId), () => held).catch(() => {});
}

function endOwnEncoding(entryId: string): void {
  releaseOwnEncoding.get(entryId)?.();
  releaseOwnEncoding.delete(entryId);
}

// Settles once the encoding tab stops encoding or dies; storage then says which one happened.
function watchOtherTabEncoding(entryId: string): void {
  if (watchedEncodingEntryIds.has(entryId)) return;
  watchedEncodingEntryIds.add(entryId);
  const encoderIsSilent = () =>
    new Promise<boolean>((resolve) => {
      answeredEncodingEntryIds.delete(entryId);
      postEncodingMessage({ ask: entryId });
      setTimeout(() => resolve(!answeredEncodingEntryIds.has(entryId)), ENCODING_REPLY_TIMEOUT_MS);
    });
  const check = () => {
    const silent: Promise<boolean> = encodingLocks
      ? encodingLocks.request(encodingLockName(entryId), encoderIsSilent).catch(encoderIsSilent)
      : encoderIsSilent();
    void silent.then((gone) => {
      if (!gone) return check();
      watchedEncodingEntryIds.delete(entryId);
      usePromptStashStore.setState((state) => ({
        entries: latestEntries(state.entries, entryId),
      }));
    });
  };
  check();
}

// Clear the composer only after a durable write; debounce cannot confirm durability.
function persistEntries(entries: ReadonlyArray<PromptStashEntry>): {
  written: boolean;
  durable: boolean;
} {
  const persisted =
    orphanedEntries.size === 0
      ? entries
      : entries.map((entry) => orphanedEntries.get(entry.id) ?? entry);
  try {
    baseStashStorage.setItem(
      PROMPT_STASH_STORAGE_KEY,
      JSON.stringify({
        version: PROMPT_STASH_STORAGE_VERSION,
        state: { entries: persisted },
      }),
    );
    unpersistedFinalizedEntryIds.clear();
    return { written: true, durable: storageIsDurable };
  } catch (error) {
    console.error("[PROMPT-STASH] Could not persist stash (storage quota?).", error);
    return { written: false, durable: false };
  }
}

function readStoredEntries(): ReadonlyArray<PromptStashEntry> | null {
  try {
    const raw = baseStashStorage.getItem(PROMPT_STASH_STORAGE_KEY);
    if (raw === null) return [];
    if (typeof raw !== "string" || raw.length === 0) return null;
    const parsed: unknown = JSON.parse(raw);
    const state = (parsed as { state?: unknown } | null)?.state;
    if (!state) return null;
    return decodePersistedPromptStashState(state).entries;
  } catch {
    return null;
  }
}

/**
 * Starts each write from storage so other tabs' stashes, takes and finalized images survive.
 * Local encoding and failed finalize writes retain ownership while the stored entry exists.
 * Another tab's pending image stays pending until that tab stops encoding (`abandonedEntryId`).
 */
function latestEntries(
  memory: ReadonlyArray<PromptStashEntry>,
  abandonedEntryId?: string,
): ReadonlyArray<PromptStashEntry> {
  const stored = readStoredEntries();
  if (!stored) return memory;
  const storedIds = new Set(stored.map((entry) => entry.id));
  for (const id of unpersistedFinalizedEntryIds) {
    if (!storedIds.has(id)) unpersistedFinalizedEntryIds.delete(id);
  }
  for (const id of orphanedEntries.keys()) {
    if (!storedIds.has(id)) orphanedEntries.delete(id);
  }
  for (const id of releaseOwnEncoding.keys()) {
    if (!storedIds.has(id)) endOwnEncoding(id);
  }
  const memoryById = new Map(memory.map((entry) => [entry.id, entry]));
  return stored.map((entry) => {
    if (!entry.pendingImageCount) orphanedEntries.delete(entry.id);
    else if (orphanedEntries.has(entry.id)) orphanedEntries.set(entry.id, entry);
    const local = memoryById.get(entry.id);
    if (
      local &&
      (releaseOwnEncoding.has(entry.id) ||
        unpersistedFinalizedEntryIds.has(entry.id) ||
        (entry.pendingImageCount && !local.pendingImageCount))
    ) {
      // bottega: Image data can belong to this tab, but a confirmed queue move is final for every tab.
      return local.pendingQueueMove && entry.pendingQueueMove === false
        ? { ...local, pendingQueueMove: false }
        : local;
    }
    if (entry.id === abandonedEntryId && entry.pendingImageCount) {
      orphanedEntries.set(entry.id, entry);
      return recoverStashImages(entry);
    }
    // bottega: Older entries saved before pendingQueueMove existed still normalize once loaded.
    return !entry.pendingImageCount && entry.preparing ? recoverStashImages(entry) : entry;
  });
}

interface PromptStashStoreState {
  entries: ReadonlyArray<PromptStashEntry>;
  stashEntry: (entry: PromptStashEntry) => {
    /** True when the stash already holds MAX_STASH_ENTRIES; nothing was written. */
    full: boolean;
    /** False when the write failed outright (e.g. quota or a full stash); nothing was kept. */
    written: boolean;
    /** False for failed writes or in-memory fallback; the entry will not survive reload. */
    durable: boolean;
  };
  /** durable=false means removal was not persisted and reload would restore the entry. */
  takeEntry: (entryId: string) => { entry: PromptStashEntry | null; durable: boolean };
  finishQueueMove: (entryId: string) => void;
  /** attached=false means the entry disappeared while encoding, so images could not be saved. */
  finalizeEntryImages: (
    entryId: string,
    images: {
      sourceImageIds: ReadonlyArray<string>;
      attachments: ReadonlyArray<PersistedComposerImageAttachment>;
      droppedImageNames: ReadonlyArray<string>;
      unreadableImageNames: ReadonlyArray<string>;
    },
  ) => { attached: boolean; durable: boolean };
}

export const usePromptStashStore = create<PromptStashStoreState>()((set, get) => ({
  entries: [],
  stashEntry: (entry) => {
    const currentEntries = latestEntries(get().entries);
    // Never discard a stashed prompt to make room; the user decides what to remove.
    if (currentEntries.length >= MAX_STASH_ENTRIES) {
      return { full: true, written: false, durable: false };
    }
    const nextEntries = [entry, ...currentEntries];
    // Before the write: another tab can ask about the entry the moment storage shows it.
    if (entry.pendingImageCount) beginOwnEncoding(entry.id);
    const { written, durable } = persistEntries(nextEntries);
    // Failed writes must not duplicate the intact composer.
    if (!written) {
      endOwnEncoding(entry.id);
      return { full: false, written: false, durable: false };
    }
    set(() => ({ entries: nextEntries }));
    return { full: false, written: true, durable };
  },
  takeEntry: (entryId) => {
    const entries = latestEntries(get().entries);
    const entry = entries.find((candidate) => candidate.id === entryId) ?? null;
    if (!entry) return { entry: null, durable: true };
    const nextEntries = entries.filter((candidate) => candidate.id !== entryId);
    const { durable } = persistEntries(nextEntries);
    unpersistedFinalizedEntryIds.delete(entryId);
    orphanedEntries.delete(entryId);
    endOwnEncoding(entryId);
    set(() => ({ entries: nextEntries }));
    return { entry, durable };
  },
  // bottega: A confirmed queue cancellation and a completed image encode are independent milestones.
  finishQueueMove: (entryId) => {
    const orphaned = orphanedEntries.get(entryId);
    if (orphaned) orphanedEntries.set(entryId, { ...orphaned, pendingQueueMove: false });
    updatePreparingEntry(entryId, { pendingQueueMove: false });
  },
  finalizeEntryImages: (entryId, images) =>
    updatePreparingEntry(entryId, (existing) => {
      // Also after a rejected write: other tabs must not wait on a save that is not running.
      endOwnEncoding(entryId);
      orphanedEntries.delete(entryId);
      const keptImageIds = new Set(images.attachments.map((image) => image.id));
      let prompt = existing.prompt;
      for (const id of images.sourceImageIds) {
        if (keptImageIds.has(id)) continue;
        prompt = removeInlineContextReference(
          prompt,
          toKindScopedComposerContextId("image", id),
        ).prompt;
      }
      return {
        prompt,
        attachments: images.attachments,
        droppedImageNames: images.droppedImageNames,
        unreadableImageNames: images.unreadableImageNames,
        pendingImageCount: 0,
      };
    }),
}));

function updatePreparingEntry(
  entryId: string,
  update: Partial<PromptStashEntry> | ((existing: PromptStashEntry) => Partial<PromptStashEntry>),
) {
  const entries = latestEntries(usePromptStashStore.getState().entries);
  const index = entries.findIndex((entry) => entry.id === entryId);
  if (index === -1) return { attached: false, durable: true };
  const existing = entries[index]!;
  const next = [...entries];
  next[index] = { ...existing, ...(typeof update === "function" ? update(existing) : update) };
  const { written, durable } = persistEntries(next);
  if (!written) unpersistedFinalizedEntryIds.add(entryId);
  usePromptStashStore.setState({ entries: next });
  return { attached: true, durable };
}

{
  try {
    baseStashStorage.removeItem(LEGACY_PROMPT_STASH_STORAGE_KEY);
  } catch {}
  usePromptStashStore.subscribe(({ entries }) => {
    for (const entry of entries) {
      if (entry.pendingImageCount && !releaseOwnEncoding.has(entry.id)) {
        watchOtherTabEncoding(entry.id);
      }
    }
  });
  usePromptStashStore.setState({ entries: latestEntries([]) });
  encodingChannel?.addEventListener("message", ({ data }: MessageEvent<EncodingMessage>) => {
    if ("encoding" in data) answeredEncodingEntryIds.add(data.encoding);
    else if (releaseOwnEncoding.has(data.ask)) postEncodingMessage({ encoding: data.ask });
  });
  // Storage events fire only for other tabs' writes; a null key means storage was cleared.
  if (storageIsDurable && typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key !== PROMPT_STASH_STORAGE_KEY && event.key !== null) return;
      usePromptStashStore.setState((state) => ({ entries: latestEntries(state.entries) }));
    });
  }
}

export function writePromptStashStorageForTest(raw: string): void {
  baseStashStorage.setItem(PROMPT_STASH_STORAGE_KEY, raw);
  usePromptStashStore.setState({ entries: latestEntries([]) });
}

// bottega: Record the destination before sending so a retry or a take always reaches the same host.
export function claimLocalStashForHost(id: string, environmentId: EnvironmentId) {
  const entries = latestEntries(usePromptStashStore.getState().entries);
  const entry = entries.find((item) => item.id === id);
  if (!entry || entry.pendingQueueMove || entry.pendingImageCount || entry.restoreRequestId)
    return null;
  if (entry.sharingWith) return entry.sharingWith === environmentId ? entry : null;
  orphanedEntries.delete(id);
  const claimed = { ...entry, sharingWith: environmentId };
  const next = entries.map((item) => (item.id === id ? claimed : item));
  if (!persistEntries(next).written) return null;
  usePromptStashStore.setState({ entries: next });
  return claimed;
}

// bottega: A second tab may already have handed this entry to the host.
export function readLocalStashEntry(id: string) {
  return latestEntries(usePromptStashStore.getState().entries).find((entry) => entry.id === id);
}

// bottega: Keep a restorable copy until the host confirms the take and the draft can accept it.
export function holdStashForRestore(
  entry: PromptStashEntry,
  owner: EnvironmentId,
  requestId: string,
) {
  const entries = latestEntries(usePromptStashStore.getState().entries);
  const existing = entries.find((item) => item.id === entry.id);
  if (existing?.restoreRequestId) return existing;
  const held = { ...entry, sharingWith: owner, restoreRequestId: requestId };
  const next = [held, ...entries.filter((item) => item.id !== entry.id)];
  if (!persistEntries(next).written) return null;
  usePromptStashStore.setState({ entries: next });
  return held;
}
