/**
 * [INPUT]: Right-panel surfaces, minimized surface IDs, per-container child selections, preview snapshots, group-mode metadata, and thread metadata.
 * [OUTPUT]: Pure multi-column card deck derivation (including group-thread classification and persistent group shelf), container-card grouping, shared add/restore quotas, retained App tracking, and unified column/surface reorder mapping.
 * [POS]: Owns the state projection and quota rules for the Labs Multi-column workspace layout.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, PreviewSessionSnapshot, ScopedThreadRef } from "@t3tools/contracts";

import type { RightPanelSurface } from "~/rightPanelStore";

export type MultiColumnCardCategory =
  | "chat"
  | "group-thread"
  | "subagent"
  | "artifact"
  | "browser"
  | "app"
  | "files"
  | "diff"
  | "terminal"
  | "device"
  | "subagents"
  | "pull-requests"
  | "issues"
  | "workflow-run";

export interface MultiColumnCard {
  readonly id: string;
  readonly category: MultiColumnCardCategory;
  /** Primary surface rendered inside this card. */
  readonly surface: RightPanelSurface;
  /** All surfaces currently grouped inside this card (multiple for container cards like Files). */
  readonly surfaces: readonly RightPanelSurface[];
  /** All rightPanelStore surface IDs owned by this card. */
  readonly surfaceIds: readonly string[];
  /** Whether the card represents a singleton container (Files, Diff, Terminal, etc.). */
  readonly container: boolean;
}

export interface MultiColumnMountedCard {
  readonly card: MultiColumnCard;
  readonly hidden: boolean;
  /** True when parked hidden from another thread in the same project for instant cross-thread switching. */
  readonly parked?: boolean | undefined;
  /** Owning thread reference for parked cross-thread App cards. */
  readonly threadRef?: ScopedThreadRef | undefined;
}

export interface MultiColumnDeck {
  /** Cards currently displayed in the card stage (or the active sheet card in narrow mode). */
  readonly visibleCards: readonly MultiColumnCard[];
  /** Minimized cards currently shown in the top shelf (empty when collapsed or in narrow sheet mode). */
  readonly minimizedCards: readonly MultiColumnCard[];
  /** Non-minimized cards retained in the store (counts toward quotas even while the workspace is collapsed). */
  readonly openCards: readonly MultiColumnCard[];
  /** All minimized cards retained in the store (even while collapsed). */
  readonly allMinimizedCards: readonly MultiColumnCard[];
  /** Every open and minimized card in surface order (used by the narrow-screen sheet tab strip). */
  readonly allCards: readonly MultiColumnCard[];
  /** Visible cards plus hidden App cards in stable surface order so App iframes never detach or move in the DOM. */
  readonly mountedCards: readonly MultiColumnMountedCard[];
  /** True when the workspace is collapsed (`rightPanelOpen === false`) while cards remain retained. */
  readonly collapsedWithRetained: boolean;
  readonly retainedCount: number;
  readonly shelfActive: boolean;
}

export interface MultiColumnQuota {
  readonly visibleCount: number;
  readonly minimizedCount: number;
  /** Null means unlimited (e.g. Side Chat). */
  readonly limit: number | null;
  readonly canAddNew: boolean;
}

export interface MultiColumnSingletonStatus {
  readonly state: "none" | "visible" | "minimized";
  readonly card: MultiColumnCard | null;
}

export interface MultiColumnAddMenuState {
  readonly chat: MultiColumnQuota;
  readonly artifact: MultiColumnQuota;
  readonly browser: MultiColumnQuota;
  readonly app: MultiColumnQuota;
  readonly device: MultiColumnQuota;
  readonly files: MultiColumnSingletonStatus;
  readonly diff: MultiColumnSingletonStatus;
  readonly terminal: MultiColumnSingletonStatus;
  readonly subagents: MultiColumnSingletonStatus;
  readonly pullRequests: MultiColumnSingletonStatus;
}

const MULTI_COLUMN_CARD_LIMITS: Partial<Record<MultiColumnCardCategory, number | null>> = {
  chat: null,
  "group-thread": null,
  artifact: 2,
  browser: 2,
  app: 2,
  device: 1,
};

export const EMPTY_MULTI_COLUMN_DECK: MultiColumnDeck = {
  visibleCards: [],
  minimizedCards: [],
  openCards: [],
  allMinimizedCards: [],
  allCards: [],
  mountedCards: [],
  collapsedWithRetained: false,
  retainedCount: 0,
  shelfActive: false,
};

function isArtifactPreviewSurface(
  surface: RightPanelSurface,
  previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>,
): boolean {
  if (surface.kind !== "preview" || !surface.resourceId) return false;
  return previewSessions[surface.resourceId]?.artifactItemId !== undefined;
}

function classifyMultiColumnSurface(
  surface: RightPanelSurface,
  previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>,
  sideChatThreadIds?: ReadonlySet<string>,
  groupMemberThreadKeys?: ReadonlySet<string>,
  activeEnvironmentId?: EnvironmentId,
): {
  readonly cardId: string;
  readonly category: MultiColumnCardCategory;
  readonly container: boolean;
} {
  switch (surface.kind) {
    case "files":
    case "file":
      return { cardId: "container:files", category: "files", container: true };
    case "diff":
      return { cardId: "diff", category: "diff", container: true };
    case "terminal":
      return { cardId: "container:terminal", category: "terminal", container: true };
    case "subagents":
      return { cardId: "subagents", category: "subagents", container: true };
    case "pull-requests":
    case "pull-request":
      return { cardId: "container:pull-requests", category: "pull-requests", container: true };
    case "issue":
      return { cardId: "container:issues", category: "issues", container: true };
    case "preview": {
      const artifact = isArtifactPreviewSurface(surface, previewSessions);
      return {
        cardId: surface.id,
        category: artifact ? "artifact" : "browser",
        container: false,
      };
    }
    case "thread": {
      const targetEnvId = surface.environmentId ?? activeEnvironmentId;
      const isGroupMember =
        surface.groupPeer === true ||
        (groupMemberThreadKeys !== undefined &&
          targetEnvId !== undefined &&
          groupMemberThreadKeys.has(
            scopedThreadKey(scopeThreadRef(targetEnvId, surface.threadId)),
          ));
      if (isGroupMember) {
        return {
          cardId: surface.id,
          category: "group-thread",
          container: false,
        };
      }
      const isSideChat = sideChatThreadIds ? sideChatThreadIds.has(surface.threadId) : true;
      return {
        cardId: surface.id,
        category: isSideChat ? "chat" : "subagent",
        container: false,
      };
    }
    case "linked-thread":
      return { cardId: surface.id, category: "chat", container: false };
    case "app":
      return { cardId: surface.id, category: "app", container: false };
    case "device":
      return { cardId: surface.id, category: "device", container: false };
    case "workflow-run":
      return { cardId: surface.id, category: "workflow-run", container: false };
  }
}

/**
 * Projects flat rightPanelStore surfaces into ordered visible cards, top-shelf minimized cards,
 * retained open cards, and hidden App cards that must stay mounted to preserve unsaved drafts.
 */
export function deriveMultiColumnDeck(input: {
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  readonly minimizedSurfaceIds: ReadonlyArray<string>;
  readonly activeSurfaceId: string | null;
  readonly rightPanelOpen?: boolean | undefined;
  readonly compactSheet?: boolean | undefined;
  readonly groupMode?: boolean | undefined;
  readonly groupMemberThreadKeys?: ReadonlySet<string> | undefined;
  readonly activeEnvironmentId?: EnvironmentId | undefined;
  readonly selectedSurfaceIdByContainer?: Readonly<Record<string, string>> | undefined;
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly sideChatThreadIds?: ReadonlySet<string> | undefined;
}): MultiColumnDeck {
  const {
    surfaces,
    minimizedSurfaceIds,
    activeSurfaceId,
    rightPanelOpen = true,
    compactSheet = false,
    groupMode = false,
    groupMemberThreadKeys,
    activeEnvironmentId,
    selectedSurfaceIdByContainer,
    previewSessions,
    sideChatThreadIds,
  } = input;
  if (surfaces.length === 0) {
    return groupMode && !compactSheet
      ? { ...EMPTY_MULTI_COLUMN_DECK, shelfActive: true }
      : EMPTY_MULTI_COLUMN_DECK;
  }

  const minimizedIndexById = new Map<string, number>();
  minimizedSurfaceIds.forEach((id, index) => {
    if (!minimizedIndexById.has(id)) minimizedIndexById.set(id, index);
  });

  const groups = new Map<
    string,
    {
      readonly id: string;
      readonly category: MultiColumnCardCategory;
      readonly container: boolean;
      readonly entries: RightPanelSurface[];
    }
  >();

  for (const surface of surfaces) {
    const info = classifyMultiColumnSurface(
      surface,
      previewSessions,
      sideChatThreadIds,
      groupMemberThreadKeys,
      activeEnvironmentId,
    );
    const existing = groups.get(info.cardId);
    if (existing) {
      existing.entries.push(surface);
    } else {
      groups.set(info.cardId, {
        id: info.cardId,
        category: info.category,
        container: info.container,
        entries: [surface],
      });
    }
  }

  const allCards: MultiColumnCard[] = [];
  const openCards: MultiColumnCard[] = [];
  const minimizedWithOrder: Array<{ readonly order: number; readonly card: MultiColumnCard }> = [];
  const mountedCards: MultiColumnMountedCard[] = [];

  for (const group of groups.values()) {
    const surfaceIds = group.entries.map((entry) => entry.id);
    const visibleEntries = group.entries.filter((entry) => !minimizedIndexById.has(entry.id));
    const isMinimized = visibleEntries.length === 0;
    const pool = compactSheet || isMinimized ? group.entries : visibleEntries;
    const preferredId = selectedSurfaceIdByContainer?.[group.id];
    const representative =
      pool.find((entry) => entry.id === activeSurfaceId) ??
      (preferredId ? pool.find((entry) => entry.id === preferredId) : undefined) ??
      pool.at(-1) ??
      group.entries[0]!;

    const card: MultiColumnCard = {
      id: group.id,
      category: group.category,
      surface: representative,
      surfaces: group.entries,
      surfaceIds,
      container: group.container,
    };
    allCards.push(card);

    if (isMinimized) {
      const order = Math.min(
        ...surfaceIds.map((id) => minimizedIndexById.get(id) ?? Number.MAX_SAFE_INTEGER),
      );
      minimizedWithOrder.push({ order, card });
      if (!compactSheet && card.category === "app") {
        mountedCards.push({ card, hidden: true });
      }
    } else {
      openCards.push(card);
      if (!compactSheet) {
        if (rightPanelOpen) {
          mountedCards.push({ card, hidden: false });
        } else if (card.category === "app") {
          mountedCards.push({ card, hidden: true });
        }
      }
    }
  }

  minimizedWithOrder.sort((left, right) => left.order - right.order);
  const allMinimizedCards = minimizedWithOrder.map((entry) => entry.card);
  const retainedCount = openCards.length + allMinimizedCards.length;

  if (compactSheet) {
    const activeSheetCard =
      allCards.find(
        (card) => activeSurfaceId !== null && card.surfaceIds.includes(activeSurfaceId),
      ) ??
      allCards.at(-1) ??
      null;
    const sheetMountedCards: MultiColumnMountedCard[] = [];
    for (const card of allCards) {
      if (rightPanelOpen && activeSheetCard && card.id === activeSheetCard.id) {
        sheetMountedCards.push({ card, hidden: false });
      } else if (card.category === "app") {
        sheetMountedCards.push({ card, hidden: true });
      }
    }
    return {
      visibleCards: rightPanelOpen && activeSheetCard ? [activeSheetCard] : [],
      minimizedCards: [],
      openCards,
      allMinimizedCards,
      allCards,
      mountedCards: sheetMountedCards,
      collapsedWithRetained: !rightPanelOpen && retainedCount > 0,
      retainedCount,
      shelfActive: false,
    };
  }

  const visibleCards = rightPanelOpen ? openCards : [];
  // In group mode, off-canvas group member threads live in the left-side group status chips,
  // never in the right-side minimized tool dock.
  const minimizedCards = rightPanelOpen
    ? groupMode
      ? allMinimizedCards.filter((card) => card.category !== "group-thread")
      : allMinimizedCards
    : [];

  return {
    visibleCards,
    minimizedCards,
    openCards,
    allMinimizedCards,
    allCards,
    mountedCards,
    collapsedWithRetained: !rightPanelOpen && retainedCount > 0,
    retainedCount,
    shelfActive: groupMode ? true : rightPanelOpen && retainedCount > 0,
  };
}

/**
 * Shared quota decision applied identically to + Add and to restoring minimized cards.
 * Counts retained open cards even while the workspace is collapsed so reopening cannot exceed limits.
 */
export function canRevealMultiColumnCard(
  deck: MultiColumnDeck,
  category: MultiColumnCardCategory,
): {
  readonly allowed: boolean;
  readonly visibleCount: number;
  readonly limit: number | null;
} {
  const limit = MULTI_COLUMN_CARD_LIMITS[category] ?? null;
  const visibleCount = deck.openCards.filter((card) => card.category === category).length;
  return {
    allowed: limit === null || visibleCount < limit,
    visibleCount,
    limit,
  };
}

function buildQuota(
  deck: MultiColumnDeck,
  category: MultiColumnCardCategory,
  enforceQuotas: boolean,
): MultiColumnQuota {
  const check = canRevealMultiColumnCard(deck, category);
  const minimizedCount = deck.allMinimizedCards.filter((card) => card.category === category).length;
  if (!enforceQuotas) {
    return {
      visibleCount: check.visibleCount,
      minimizedCount,
      limit: null,
      canAddNew: true,
    };
  }
  return {
    visibleCount: check.visibleCount,
    minimizedCount,
    limit: check.limit,
    canAddNew: check.allowed,
  };
}

function buildSingletonStatus(
  deck: MultiColumnDeck,
  category: MultiColumnCardCategory,
): MultiColumnSingletonStatus {
  const open = deck.openCards.find((card) => card.category === category);
  if (open) return { state: "visible", card: open };
  const minimized = deck.allMinimizedCards.find((card) => card.category === category);
  if (minimized) return { state: "minimized", card: minimized };
  return { state: "none", card: null };
}

function buildSurfaceKindSingletonStatus(
  deck: MultiColumnDeck,
  category: MultiColumnCardCategory,
  surfaceKind: RightPanelSurface["kind"],
): MultiColumnSingletonStatus {
  const matches = (card: MultiColumnCard) =>
    card.category === category && card.surfaces.some((surface) => surface.kind === surfaceKind);
  const open = deck.openCards.find(matches);
  if (open) return { state: "visible", card: open };
  const minimized = deck.allMinimizedCards.find(matches);
  if (minimized) return { state: "minimized", card: minimized };
  return { state: "none", card: null };
}

export function resolveAddMenuState(
  deck: MultiColumnDeck,
  options?: { readonly enforceQuotas?: boolean | undefined },
): MultiColumnAddMenuState {
  const enforceQuotas = options?.enforceQuotas ?? true;
  return {
    chat: buildQuota(deck, "chat", enforceQuotas),
    artifact: buildQuota(deck, "artifact", enforceQuotas),
    browser: buildQuota(deck, "browser", enforceQuotas),
    app: buildQuota(deck, "app", enforceQuotas),
    device: buildQuota(deck, "device", enforceQuotas),
    files: buildSingletonStatus(deck, "files"),
    diff: buildSingletonStatus(deck, "diff"),
    terminal: buildSingletonStatus(deck, "terminal"),
    subagents: buildSingletonStatus(deck, "subagents"),
    pullRequests: buildSurfaceKindSingletonStatus(deck, "pull-requests", "pull-requests"),
  };
}

/**
 * Derives the new flat rightPanelStore surface order directly from the projected visible card order,
 * preventing overshoot when container surfaces are interleaved across the underlying list.
 */
export function reorderMultiColumnSurfaces(
  surfaces: ReadonlyArray<RightPanelSurface>,
  visibleCards: ReadonlyArray<MultiColumnCard>,
  sourceCardId: string,
  targetCardId: string,
): readonly string[] | null {
  if (sourceCardId === targetCardId) return null;
  const fromIndex = visibleCards.findIndex((card) => card.id === sourceCardId);
  const toIndex = visibleCards.findIndex((card) => card.id === targetCardId);
  if (fromIndex < 0 || toIndex < 0) return null;

  const nextVisibleCards = [...visibleCards];
  const [moved] = nextVisibleCards.splice(fromIndex, 1);
  if (!moved) return null;
  nextVisibleCards.splice(toIndex, 0, moved);

  const orderedVisibleIds = nextVisibleCards.flatMap((card) => card.surfaceIds);
  const seen = new Set(orderedVisibleIds);
  const remainingIds = surfaces
    .filter((surface) => !seen.has(surface.id))
    .map((surface) => surface.id);

  return [...orderedVisibleIds, ...remainingIds];
}

/**
 * Reorders an ordered column list (which may include the peer main Chat column `"chat"`)
 * by moving `sourceColumnId` to `targetColumnId`'s index.
 */
export function reorderMultiColumnColumnIds(
  orderedColumnIds: ReadonlyArray<string>,
  sourceColumnId: string,
  targetColumnId: string,
): readonly string[] | null {
  if (sourceColumnId === targetColumnId) return null;
  const fromIndex = orderedColumnIds.indexOf(sourceColumnId);
  const toIndex = orderedColumnIds.indexOf(targetColumnId);
  if (fromIndex < 0 || toIndex < 0) return null;
  const next = [...orderedColumnIds];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return null;
  next.splice(toIndex, 0, moved);
  return next;
}

export function previewHostLabel(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.host || null;
  } catch {
    return null;
  }
}
