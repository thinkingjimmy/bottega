/**
 * [INPUT]: Newly created Space Design artifact identifiers and selected Design mode/style options.
 * [OUTPUT]: Session-scoped storage and first-conversation composer seeding for Space New Design options.
 * [POS]: Bridges Space New Design dialog selections into the artifact's first Ask Agent composer draft without altering blank creation RPCs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BottegaDesignOptions, type OpenArtifactId } from "@t3tools/contracts/bottega";
import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";

const STORAGE_KEY = "bottega:space-design-defaults:v1";
const isDesignOptions = Schema.is(BottegaDesignOptions);
const memoryStore = new Map<string, BottegaDesignOptions>();

function artifactKey(environmentId: EnvironmentId, artifactId: typeof OpenArtifactId.Type): string {
  return `${environmentId}:${artifactId}`;
}

function readSessionMap(): Record<string, BottegaDesignOptions> {
  if (typeof sessionStorage === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, BottegaDesignOptions> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isDesignOptions(value)) {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeSessionMap(entries: Record<string, BottegaDesignOptions>): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (Object.keys(entries).length === 0) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota or private-mode restrictions; memoryStore still serves the tab.
  }
}

export function savePendingSpaceDesignOptions(
  environmentId: EnvironmentId,
  artifactId: typeof OpenArtifactId.Type,
  options: BottegaDesignOptions | null,
): void {
  const key = artifactKey(environmentId, artifactId);
  const stored = readSessionMap();
  if (!options) {
    memoryStore.delete(key);
    delete stored[key];
    writeSessionMap(stored);
    return;
  }
  const normalized = { ...options };
  memoryStore.set(key, normalized);
  stored[key] = normalized;
  writeSessionMap(stored);
}

export function consumePendingSpaceDesignOptions(
  environmentId: EnvironmentId,
  artifactId: typeof OpenArtifactId.Type,
): BottegaDesignOptions | null {
  const key = artifactKey(environmentId, artifactId);
  const fromMemory = memoryStore.get(key);
  memoryStore.delete(key);
  const stored = readSessionMap();
  const fromStorage = stored[key];
  if (fromStorage !== undefined) {
    delete stored[key];
    writeSessionMap(stored);
  }
  return fromMemory ?? fromStorage ?? null;
}

export function seedSpaceArtifactDesignDraft(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly designOptions: BottegaDesignOptions;
  readonly chipLabel: string;
  readonly skillId?: "design-options" | "open-artifact-create-slides" | undefined;
}): boolean {
  const threadRef = scopeThreadRef(input.environmentId, input.threadId);
  const store = useComposerDraftStore.getState();
  const existing = store.getComposerDraft(threadRef);
  if (composerDraftHasUserContent(existing)) return false;
  const skillId = input.skillId ?? "design-options";
  const reference = formatComposerContextReference({
    kind: "bottega-skill",
    contextId: toKindScopedComposerContextId("bottega-skill", skillId),
    label: input.chipLabel,
  });
  store.setPrompt(threadRef, `${reference} `);
  store.setDesignOptions(threadRef, input.designOptions);
  return true;
}
