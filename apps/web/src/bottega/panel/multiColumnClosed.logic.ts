/**
 * [INPUT]: Closed panel/browser entries from useClosedViewStore, closed terminal records, workspace scope thread keys, and active panel surfaces.
 * [OUTPUT]: Terminal history and newest-first, scoped projection of reopenable tools and outputs for MultiColumnClosedMenu.
 * [POS]: State and projection layer for the Multi-column top-right Closed dropdown (non-thread section).
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import type { ClosedViewEntry } from "~/closedViewStore";
import { randomUUID } from "~/lib/utils";
import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

import {
  closedResourceKey,
  closedViewHost,
  scopedClosedViews,
  snapshotArtifactId,
} from "./closedViewHistory";
export { closedArtifactIdentityKey } from "./closedViewHistory";
import { previewHostLabel } from "./multiColumnDeck.logic";
import { sameCheckoutTarget } from "./multiColumnStore.logic";

export interface ClosedTerminalEntry {
  readonly id: string;
  readonly kind: "terminal";
  readonly threadRef: ScopedThreadRef;
  readonly label: string;
  readonly closedAt: number;
}

interface MultiColumnClosedTerminalState {
  readonly terminals: readonly ClosedTerminalEntry[];
  readonly rememberTerminal: (threadRef: ScopedThreadRef, label: string, now?: number) => string;
  readonly removeTerminal: (id: string) => void;
  readonly removeTerminalsForThreads: (keys: ReadonlySet<string>) => void;
}

export const RECENT_CLOSED_CARD_COUNT = 20;

export const useMultiColumnClosedTerminalStore = create<MultiColumnClosedTerminalState>()(
  (set) => ({
    terminals: [],
    rememberTerminal: (threadRef, label, now = Date.now()) => {
      const id = randomUUID();
      const scopeKey = scopedThreadKey(threadRef);
      const trimmedLabel = label.trim();
      set((state) => ({
        terminals: [
          { id, kind: "terminal" as const, threadRef, label: trimmedLabel, closedAt: now },
          ...state.terminals.filter(
            (entry) =>
              !(scopedThreadKey(entry.threadRef) === scopeKey && entry.label === trimmedLabel),
          ),
        ],
      }));
      return id;
    },
    removeTerminal: (id) =>
      set((state) => ({
        terminals: state.terminals.filter((entry) => entry.id !== id),
      })),
    removeTerminalsForThreads: (keys) =>
      set((state) => ({
        terminals: state.terminals.filter((entry) => !keys.has(scopedThreadKey(entry.threadRef))),
      })),
  }),
);

export function __resetMultiColumnClosedTerminalStoreForTests(): void {
  useMultiColumnClosedTerminalStore.setState({ terminals: [] });
}

export type MultiColumnClosedNonThreadCategory =
  | "artifact"
  | "browser"
  | "terminal"
  | "device"
  | "app"
  | "files"
  | "diff"
  | "pull-requests"
  | "issues"
  | "subagents"
  | "chat";

export type MultiColumnClosedStatusKind =
  | "artifact-closed"
  | "browser-closed"
  | "terminal-closed"
  | "device-stopped"
  | "closed";

export type MultiColumnClosedNonThreadItem =
  | {
      readonly id: string;
      readonly source: "closed-view";
      readonly category: MultiColumnClosedNonThreadCategory;
      readonly statusKind: MultiColumnClosedStatusKind;
      readonly threadRef: ScopedThreadRef;
      readonly entry: ClosedViewEntry;
      readonly artifactId: string | null;
      readonly hostLabel: string | null;
    }
  | {
      readonly id: string;
      readonly source: "closed-terminal";
      readonly category: "terminal";
      readonly statusKind: "terminal-closed";
      readonly threadRef: ScopedThreadRef;
      readonly entry: ClosedTerminalEntry;
      readonly artifactId: null;
      readonly hostLabel: null;
    };

function isSurfaceCurrentlyRetained(
  panel: ThreadRightPanelState | undefined,
  surface: RightPanelSurface,
  host: ScopedThreadRef,
): boolean {
  if (!panel) return false;
  return panel.surfaces.some(
    (candidate) =>
      candidate.id === surface.id &&
      (candidate.kind !== "diff" ||
        surface.kind !== "diff" ||
        sameCheckoutTarget(candidate.targetThreadRef, surface.targetThreadRef, host)),
  );
}

function classifyClosedViewEntry(entry: ClosedViewEntry): {
  readonly category: MultiColumnClosedNonThreadCategory;
  readonly statusKind: MultiColumnClosedStatusKind;
  readonly artifactId: string | null;
  readonly hostLabel: string | null;
} | null {
  if (entry.kind === "browser") {
    const nav = entry.snapshot.navStatus;
    const url = "url" in nav ? nav.url : null;
    if (entry.snapshot.artifactItemId !== undefined) {
      return {
        category: "artifact",
        statusKind: "artifact-closed",
        artifactId: snapshotArtifactId(entry.snapshot),
        hostLabel: null,
      };
    }
    return {
      category: "browser",
      statusKind: "browser-closed",
      artifactId: null,
      hostLabel: url ? previewHostLabel(url) : null,
    };
  }

  const { surface } = entry;
  switch (surface.kind) {
    case "workflow-run":
      return null;
    case "preview":
      return {
        category: "browser",
        statusKind: "browser-closed",
        artifactId: null,
        hostLabel: null,
      };
    case "device":
      return {
        category: "device",
        statusKind: "device-stopped",
        artifactId: null,
        hostLabel: null,
      };
    case "app":
      return {
        category: "app",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "files":
    case "file":
      return {
        category: "files",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "diff":
      return {
        category: "diff",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "pull-requests":
    case "pull-request":
      return {
        category: "pull-requests",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "issue":
      return {
        category: "issues",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "subagents":
      return {
        category: "subagents",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
    case "thread":
    case "linked-thread":
      return {
        category: "chat",
        statusKind: "closed",
        artifactId: null,
        hostLabel: null,
      };
  }
}

export function closedEntryIdsInScope(input: {
  readonly closedViews: readonly ClosedViewEntry[];
  readonly scopeThreadKeys: ReadonlySet<string>;
  readonly entry: ClosedViewEntry;
}): readonly string[] {
  const { closedViews, scopeThreadKeys, entry } = input;
  if (scopeThreadKeys.size === 1) return [entry.id];
  const key = closedResourceKey(entry);
  return scopedClosedViews(closedViews, scopeThreadKeys)
    .filter((view) => closedResourceKey(view) === key)
    .map((view) => view.id);
}

export function deriveMultiColumnClosedNonThreadItems(input: {
  readonly closedViews: readonly ClosedViewEntry[];
  readonly closedTerminals: readonly ClosedTerminalEntry[];
  readonly scopeThreadKeys: ReadonlySet<string>;
  readonly groupMemberThreadKeys?: ReadonlySet<string> | undefined;
  readonly panelsByThreadKey: Readonly<Record<string, ThreadRightPanelState | undefined>>;
  readonly openArtifactKeys?: ReadonlySet<string> | undefined;
}): readonly MultiColumnClosedNonThreadItem[] {
  const {
    closedViews,
    closedTerminals,
    scopeThreadKeys,
    groupMemberThreadKeys,
    panelsByThreadKey,
    openArtifactKeys,
  } = input;

  const items: MultiColumnClosedNonThreadItem[] = [];
  const seenKeys = new Set<string>();

  for (const entry of scopedClosedViews(closedViews, scopeThreadKeys)) {
    const ownerKey = scopedThreadKey(entry.threadRef);
    const hostRef = closedViewHost(entry);
    const hostKey = scopedThreadKey(hostRef);

    if (entry.kind === "panel-tab") {
      if (entry.surface.kind === "thread" && groupMemberThreadKeys) {
        const ref = scopeThreadRef(
          entry.surface.environmentId ?? entry.threadRef.environmentId,
          entry.surface.threadId,
        );
        if (groupMemberThreadKeys.has(scopedThreadKey(ref))) continue;
      }
      if (entry.surface.kind === "linked-thread" && groupMemberThreadKeys) {
        const ref = scopeThreadRef(entry.surface.environmentId, entry.surface.threadId);
        if (groupMemberThreadKeys.has(scopedThreadKey(ref))) continue;
      }
      if (isSurfaceCurrentlyRetained(panelsByThreadKey[ownerKey], entry.surface, hostRef)) continue;
    } else if (entry.kind === "browser") {
      const hasOpenPreviewTab = (panelKey: string) =>
        panelsByThreadKey[panelKey]?.surfaces.some(
          (surface) => surface.kind === "preview" && surface.resourceId === entry.snapshot.tabId,
        ) ?? false;
      if (hasOpenPreviewTab(hostKey) || hasOpenPreviewTab(ownerKey)) {
        continue;
      }
      if (
        entry.snapshot.artifactItemId !== undefined &&
        openArtifactKeys?.has(closedResourceKey(entry))
      ) {
        continue;
      }
    }

    const classified = classifyClosedViewEntry(entry);
    if (!classified) continue;

    const dedupeKey = closedResourceKey(entry);
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    items.push({
      id: `view:${entry.id}`,
      source: "closed-view",
      category: classified.category,
      statusKind: classified.statusKind,
      threadRef: hostRef,
      entry,
      artifactId: classified.artifactId,
      hostLabel: classified.hostLabel,
    });
  }

  for (const terminal of closedTerminals) {
    const ownerKey = scopedThreadKey(terminal.threadRef);
    if (!scopeThreadKeys.has(ownerKey)) continue;
    const panel = panelsByThreadKey[ownerKey];
    if (panel?.surfaces.some((surface) => surface.kind === "terminal")) continue;
    const dedupeKey = `terminal:${ownerKey}:${terminal.label}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    items.push({
      id: `terminal:${terminal.id}`,
      source: "closed-terminal",
      category: "terminal",
      statusKind: "terminal-closed",
      threadRef: terminal.threadRef,
      entry: terminal,
      artifactId: null,
      hostLabel: null,
    });
  }

  return items.sort((a, b) => (b.entry.closedAt ?? 0) - (a.entry.closedAt ?? 0));
}
