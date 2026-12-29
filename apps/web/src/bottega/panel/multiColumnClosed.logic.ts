/**
 * [INPUT]: Closed panel/browser entries from useClosedViewStore, closed terminal records, workspace scope thread keys, and active panel surfaces.
 * [OUTPUT]: Lightweight closed-terminal store and pure projection of deduplicated, reopenable closed non-thread cards for MultiColumnClosedMenu.
 * [POS]: State and projection layer for the Multi-column top-right Closed dropdown (non-thread section).
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { parseOpenArtifactLink } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import type { ClosedViewEntry } from "~/closedViewStore";
import { randomUUID } from "~/lib/utils";
import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

import { previewHostLabel } from "./multiColumnDeck.logic";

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
  readonly removeTerminalsForThread: (threadRef: ScopedThreadRef) => void;
}

const MAX_CLOSED_TERMINALS = 20;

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
        ].slice(0, MAX_CLOSED_TERMINALS),
      }));
      return id;
    },
    removeTerminal: (id) =>
      set((state) => ({
        terminals: state.terminals.filter((entry) => entry.id !== id),
      })),
    removeTerminalsForThread: (threadRef) => {
      const scopeKey = scopedThreadKey(threadRef);
      set((state) => ({
        terminals: state.terminals.filter((entry) => scopedThreadKey(entry.threadRef) !== scopeKey),
      }));
    },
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
): boolean {
  if (!panel) return false;
  return panel.surfaces.some((candidate) => candidate.id === surface.id);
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
    const artifactId =
      entry.snapshot.artifactItemId !== undefined && url !== null
        ? parseOpenArtifactLink(url)
        : null;
    if (entry.snapshot.artifactItemId !== undefined) {
      return {
        category: "artifact",
        statusKind: "artifact-closed",
        artifactId,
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

export function closedArtifactIdentityKey(
  environmentId: ScopedThreadRef["environmentId"],
  url: string,
): string {
  const artifactId = parseOpenArtifactLink(url);
  return artifactId !== null
    ? `${environmentId}:artifact:${artifactId}`
    : `${environmentId}:url:${url}`;
}

export function closedArtifactEntryIdsInScope(input: {
  readonly closedViews: readonly ClosedViewEntry[];
  readonly scopeThreadKeys: ReadonlySet<string>;
  readonly entry: ClosedViewEntry;
}): readonly string[] {
  const { closedViews, scopeThreadKeys, entry } = input;
  if (
    entry.kind !== "browser" ||
    entry.snapshot.artifactItemId === undefined ||
    !("url" in entry.snapshot.navStatus)
  ) {
    return [entry.id];
  }
  const targetKey = closedArtifactIdentityKey(
    entry.threadRef.environmentId,
    entry.snapshot.navStatus.url,
  );
  const ids: string[] = [entry.id];
  for (const candidate of closedViews) {
    if (candidate.id === entry.id) continue;
    if (
      candidate.kind !== "browser" ||
      candidate.snapshot.artifactItemId === undefined ||
      !("url" in candidate.snapshot.navStatus)
    ) {
      continue;
    }
    const hostKey = scopedThreadKey(candidate.panelHostThreadRef ?? candidate.threadRef);
    if (!scopeThreadKeys.has(hostKey)) continue;
    if (
      closedArtifactIdentityKey(
        candidate.threadRef.environmentId,
        candidate.snapshot.navStatus.url,
      ) === targetKey
    ) {
      ids.push(candidate.id);
    }
  }
  return ids;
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

  for (const entry of closedViews) {
    const ownerKey = scopedThreadKey(entry.threadRef);
    const hostRef =
      entry.kind === "browser" ? (entry.panelHostThreadRef ?? entry.threadRef) : entry.threadRef;
    const hostKey = scopedThreadKey(hostRef);
    if (!scopeThreadKeys.has(hostKey)) continue;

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
      if (isSurfaceCurrentlyRetained(panelsByThreadKey[ownerKey], entry.surface)) continue;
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
        "url" in entry.snapshot.navStatus &&
        openArtifactKeys?.has(
          closedArtifactIdentityKey(entry.threadRef.environmentId, entry.snapshot.navStatus.url),
        )
      ) {
        continue;
      }
    }

    const classified = classifyClosedViewEntry(entry);
    if (!classified) continue;

    const dedupeKey =
      entry.kind === "browser"
        ? entry.snapshot.artifactItemId !== undefined && "url" in entry.snapshot.navStatus
          ? `artifact:${closedArtifactIdentityKey(entry.threadRef.environmentId, entry.snapshot.navStatus.url)}`
          : `browser:${hostKey}:${"url" in entry.snapshot.navStatus ? entry.snapshot.navStatus.url : entry.snapshot.tabId}`
        : `surface:${ownerKey}:${entry.surface.id}`;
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

  return items;
}
