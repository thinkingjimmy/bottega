/**
 * [INPUT]: Active thread ref, preview state, and rightPanelStore mutations.
 * [OUTPUT]: Per-card Diff and Browser toggle handlers for Labs Multi-column mode so toggles never close unrelated cards.
 * [POS]: Bottega action helper called from useRightPanelActions when Multi-column workspace layout is active.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { setActivePreviewTab, type ThreadPreviewState } from "~/previewStateStore";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

import { canRevealMultiColumnCard, deriveMultiColumnDeck } from "./multiColumnDeck.logic";

export function toggleMultiColumnDiff(
  threadRef: ScopedThreadRef,
  onDiffPanelOpen: (() => void) | undefined,
): void {
  const store = useRightPanelStore.getState();
  const state = selectThreadRightPanelState(store.byThreadKey, threadRef);
  const minimized = new Set(state.minimizedSurfaceIds ?? []);
  const diffSurface = state.surfaces.find((surface) => surface.kind === "diff");
  if (state.isOpen && diffSurface && !minimized.has(diffSurface.id)) {
    store.minimizeSurfaces(threadRef, [diffSurface.id]);
    return;
  }
  onDiffPanelOpen?.();
  store.open(threadRef, "diff");
}

export function toggleMultiColumnPreview(input: {
  readonly threadRef: ScopedThreadRef;
  readonly previewState: ThreadPreviewState;
  readonly canOperatePreview: boolean;
  readonly createBrowserSurface: () => void;
}): void {
  const { threadRef, previewState, canOperatePreview, createBrowserSurface } = input;
  const store = useRightPanelStore.getState();
  const state = selectThreadRightPanelState(store.byThreadKey, threadRef);
  const deck = deriveMultiColumnDeck({
    surfaces: state.surfaces,
    minimizedSurfaceIds: state.minimizedSurfaceIds ?? [],
    activeSurfaceId: state.activeSurfaceId,
    rightPanelOpen: state.isOpen,
    previewSessions: previewState.sessions,
  });

  const visibleBrowsers = deck.visibleCards.filter((card) => card.category === "browser");
  if (visibleBrowsers.length > 0) {
    const activeBrowser =
      visibleBrowsers.find(
        (card) => state.activeSurfaceId !== null && card.surfaceIds.includes(state.activeSurfaceId),
      ) ?? visibleBrowsers.at(-1)!;
    store.minimizeSurfaces(threadRef, activeBrowser.surfaceIds);
    return;
  }

  // Reopen a collapsed workspace that already retains a browser instead of creating a duplicate one.
  if (!state.isOpen && deck.openCards.some((card) => card.category === "browser")) {
    store.show(threadRef);
    dockFloatingPreviewInPanel(threadRef);
    return;
  }

  if (!canOperatePreview) return;
  if (!canRevealMultiColumnCard(deck, "browser").allowed) return;

  const minimizedBrowser = deck.allMinimizedCards.find((card) => card.category === "browser");
  if (minimizedBrowser) {
    store.restoreSurfaces(threadRef, minimizedBrowser.surfaceIds, minimizedBrowser.surface.id);
    dockFloatingPreviewInPanel(threadRef);
    if (minimizedBrowser.surface.kind === "preview" && minimizedBrowser.surface.resourceId) {
      setActivePreviewTab(threadRef, minimizedBrowser.surface.resourceId);
    }
    return;
  }

  createBrowserSurface();
}
