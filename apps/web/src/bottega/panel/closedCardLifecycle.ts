/**
 * [INPUT]: Committed panel changes and successful resource deletions.
 * [OUTPUT]: Removal of reopened cards and deleted targets from their scoped histories.
 * [POS]: Connects panel and resource lifecycle events to the Closed menu and reopen shortcut.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { useClosedViewStore, type ClosedViewEntry } from "~/closedViewStore";
import { readThreadPreviewState } from "~/previewStateStore";
import type { ThreadRightPanelState } from "~/rightPanelStore";

import { closedTargetKey, closedViewHost, snapshotArtifactId } from "./closedViewHistory";
import { sameCheckoutTarget } from "./multiColumnStore.logic";
import { useMultiColumnClosedTerminalStore } from "./multiColumnClosed.logic";

export function forgetClosedViews(matches: (entry: ClosedViewEntry) => boolean) {
  const current = useClosedViewStore.getState().entries;
  const entries = current.filter((entry) => !matches(entry));
  if (entries.length !== current.length) useClosedViewStore.setState({ entries });
}

export function forgetDeletedArtifact(environmentId: EnvironmentId, id: string) {
  forgetClosedViews(
    (entry) =>
      entry.kind === "browser" &&
      entry.threadRef.environmentId === environmentId &&
      snapshotArtifactId(entry.snapshot) === id,
  );
}

export function forgetDeletedThreads(refs: readonly ScopedThreadRef[]) {
  if (refs.length === 0) return;
  const keys = new Set(refs.map(scopedThreadKey));
  useMultiColumnClosedTerminalStore.getState().removeTerminalsForThreads(keys);
  forgetClosedViews((entry) => {
    if (
      keys.has(scopedThreadKey(closedViewHost(entry))) ||
      keys.has(scopedThreadKey(entry.threadRef))
    )
      return true;
    if (entry.kind === "browser") {
      const sourceId = entry.snapshot.artifactThreadId;
      return (
        sourceId !== undefined &&
        keys.has(scopedThreadKey(scopeThreadRef(entry.threadRef.environmentId, sourceId)))
      );
    }
    const { surface } = entry;
    if (surface.kind === "thread" || surface.kind === "linked-thread") {
      const target = scopeThreadRef(
        surface.environmentId ?? entry.threadRef.environmentId,
        surface.threadId,
      );
      return keys.has(scopedThreadKey(target));
    }
    return (
      "targetThreadRef" in surface &&
      surface.targetThreadRef !== undefined &&
      keys.has(scopedThreadKey(surface.targetThreadRef))
    );
  });
}

type Panels = Readonly<Record<string, ThreadRightPanelState>>;

// A link, Add, or the file picker can reopen a resource without going through Closed.
export function forgetReopenedCards(next: Panels, previous: Panels) {
  if (next === previous) return;
  if (!useClosedViewStore.getState().entries.length) return;
  const reopened = new Set<string>();
  for (const [hostKey, panel] of Object.entries(next)) {
    const before = previous[hostKey]?.surfaces;
    if (panel.surfaces === before) continue;
    const host = parseScopedThreadKey(hostKey);
    if (!host) continue;
    for (const surface of panel.surfaces) {
      // A new shell is not a restore of every previously closed terminal.
      if (surface.kind === "terminal") continue;
      const existing = before?.find((item) => item.id === surface.id);
      if (
        existing &&
        (surface.kind !== "diff" ||
          existing.kind !== "diff" ||
          sameCheckoutTarget(surface.targetThreadRef, existing.targetThreadRef, host))
      )
        continue;
      if (surface.kind === "preview" && surface.resourceId !== null) {
        const owner = surface.targetThreadRef ?? host;
        const snapshot = readThreadPreviewState(owner).sessions[surface.resourceId];
        if (snapshot)
          reopened.add(
            closedTargetKey({
              kind: "browser",
              threadRef: owner,
              panelHostThreadRef: host,
              snapshot,
            }),
          );
      } else {
        reopened.add(closedTargetKey({ kind: "panel-tab", threadRef: host, surface }));
      }
    }
  }
  if (reopened.size) forgetClosedViews((entry) => reopened.has(closedTargetKey(entry)));
}
