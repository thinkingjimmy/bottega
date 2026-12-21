/**
 * [INPUT]: ThreadRightPanelState snapshots, thread keys, surface IDs, checkout targets, and per-thread effective Multi-column quota host registrations.
 * [OUTPUT]: Pure minimize, restore, reorder, persistence sanitization, checkout-scoped file/files IDs, cross-checkout targeting, silent group workspace surface sync, sticky container fallback, and effective-layout Multi-column quota helpers for rightPanelStore.
 * [POS]: Bottega leaf store helper module isolating Multi-column and group workspace state transitions from inherited rightPanelStore.ts without pulling settings or preview stores into the store graph.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  EnvironmentId,
  ThreadId,
  type PreviewSessionSnapshot,
  type ScopedThreadRef,
} from "@t3tools/contracts";

import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

export interface MultiColumnQuotaHost {
  readonly getPreviewSessions: () => Readonly<Record<string, PreviewSessionSnapshot>>;
}

const MULTI_COLUMN_STORE_QUOTA_LIMITS: Readonly<Record<string, number>> = {
  artifact: 2,
  browser: 2,
  app: 2,
  device: 1,
};

const activeMultiColumnHostsByThreadKey = new Map<string, MultiColumnQuotaHost>();

/**
 * Registers the active Multi-column card host for a thread so quota enforcement runs
 * only while the card layout is actually active (never on narrow-screen sheets, pop-outs,
 * or non-multi-column layouts).
 */
function isGroupPeerThreadSurface(surface: RightPanelSurface): boolean {
  return surface.kind === "thread" && surface.groupPeer === true;
}

/**
 * Strips persisted Multi-column `groupPeer` thread surfaces from a rendered right-panel snapshot
 * whenever Multi-column cards are inactive, keeping ordinary right-panel tabs untouched.
 */
export function filterInactiveGroupPeerPanelState(
  state: ThreadRightPanelState | null,
  cardsActive: boolean,
): ThreadRightPanelState | null {
  if (state === null || cardsActive) return state;
  const filtered = state.surfaces.filter((surface) => !isGroupPeerThreadSurface(surface));
  if (filtered.length === state.surfaces.length) return state;
  const activeStillExists = filtered.some((surface) => surface.id === state.activeSurfaceId);
  return {
    ...state,
    isOpen: filtered.length > 0 && state.isOpen,
    surfaces: filtered,
    activeSurfaceId: activeStillExists ? state.activeSurfaceId : (filtered.at(-1)?.id ?? null),
  };
}

export function filterInactiveGroupPeerSurfaces(
  surfaces: ReadonlyArray<RightPanelSurface>,
  cardsActive: boolean,
): ReadonlyArray<RightPanelSurface> {
  return cardsActive ? surfaces : surfaces.filter((surface) => !isGroupPeerThreadSurface(surface));
}

export function registerMultiColumnQuotaHost(
  threadKey: string,
  host: MultiColumnQuotaHost,
): () => void {
  activeMultiColumnHostsByThreadKey.set(threadKey, host);
  return () => {
    if (activeMultiColumnHostsByThreadKey.get(threadKey) === host) {
      activeMultiColumnHostsByThreadKey.delete(threadKey);
    }
  };
}

const EMPTY_CONTAINER_SELECTION: Readonly<Record<string, string>> = {};
const containerSelectionByThreadKey = new Map<string, Readonly<Record<string, string>>>();
const containerSelectionListeners = new Set<() => void>();

function notifyContainerSelectionListeners(): void {
  for (const listener of containerSelectionListeners) listener();
}

export function subscribeContainerSelection(listener: () => void): () => void {
  containerSelectionListeners.add(listener);
  return () => {
    containerSelectionListeners.delete(listener);
  };
}

export function getContainerSelectionSnapshot(
  threadKey: string | null,
): Readonly<Record<string, string>> {
  if (!threadKey) return EMPTY_CONTAINER_SELECTION;
  return containerSelectionByThreadKey.get(threadKey) ?? EMPTY_CONTAINER_SELECTION;
}

function containerCardIdForSurface(surface: RightPanelSurface): string | null {
  switch (surface.kind) {
    case "files":
    case "file":
      return "container:files";
    case "terminal":
      return "container:terminal";
    case "pull-requests":
    case "pull-request":
      return "container:pull-requests";
    case "issue":
      return "container:issues";
    default:
      return null;
  }
}

function quotaCategoryForSurface(
  surface: RightPanelSurface,
  previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>,
): string | null {
  switch (surface.kind) {
    case "preview":
      if (surface.resourceId && previewSessions[surface.resourceId]?.artifactItemId !== undefined) {
        return "artifact";
      }
      return "browser";
    case "app":
      return "app";
    case "device":
      return "device";
    default:
      return null;
  }
}

function seedPreferredFromCurrent(
  threadKey: string,
  current: ThreadRightPanelState,
): Readonly<Record<string, string>> | undefined {
  const existing = containerSelectionByThreadKey.get(threadKey);
  if (current.activeSurfaceId === null) return existing;
  const active = current.surfaces.find((surface) => surface.id === current.activeSurfaceId);
  const cardId = active ? containerCardIdForSurface(active) : null;
  if (!cardId || existing?.[cardId] !== undefined) return existing;
  const seeded = { ...existing, [cardId]: current.activeSurfaceId };
  containerSelectionByThreadKey.set(threadKey, seeded);
  return seeded;
}

function updateStoredContainerSelection(
  threadKey: string,
  surfaces: ReadonlyArray<RightPanelSurface>,
  activeSurfaceId: string | null,
): void {
  const prev = containerSelectionByThreadKey.get(threadKey);
  const validIds = new Set<string>(surfaces.map((surface) => surface.id));
  const next: Record<string, string> = {};
  if (prev) {
    for (const [cardId, surfaceId] of Object.entries(prev)) {
      if (validIds.has(surfaceId)) next[cardId] = surfaceId;
    }
  }
  if (activeSurfaceId !== null) {
    const activeSurface = surfaces.find((surface) => surface.id === activeSurfaceId);
    const cardId = activeSurface ? containerCardIdForSurface(activeSurface) : null;
    if (cardId) next[cardId] = activeSurfaceId;
  }

  const nextKeys = Object.keys(next);
  if (nextKeys.length === 0) {
    if (prev !== undefined) {
      containerSelectionByThreadKey.delete(threadKey);
      notifyContainerSelectionListeners();
    }
    return;
  }

  const prevKeys = prev ? Object.keys(prev) : [];
  const same =
    prev !== undefined &&
    prevKeys.length === nextKeys.length &&
    nextKeys.every((key) => prev[key] === next[key]);
  if (!same) {
    containerSelectionByThreadKey.set(threadKey, next);
    notifyContainerSelectionListeners();
  }
}

function resolvePreferredContainerChild(
  surfaces: ReadonlyArray<RightPanelSurface>,
  minimizedSet: ReadonlySet<string>,
  candidateId: string | null,
  preferredByContainer: Readonly<Record<string, string>> | undefined,
): string | null {
  if (candidateId === null || !preferredByContainer) return candidateId;
  const candidate = surfaces.find((surface) => surface.id === candidateId);
  if (!candidate) return candidateId;
  const containerId = containerCardIdForSurface(candidate);
  if (!containerId) return candidateId;
  const preferredId = preferredByContainer[containerId];
  if (
    preferredId &&
    !minimizedSet.has(preferredId) &&
    surfaces.some((surface) => surface.id === preferredId)
  ) {
    return preferredId;
  }
  return candidateId;
}

function withOptionalMinimizedIds(
  state: ThreadRightPanelState,
  minimizedSurfaceIds: readonly string[],
): ThreadRightPanelState {
  const { minimizedSurfaceIds: _prev, ...rest } = state;
  return minimizedSurfaceIds.length > 0
    ? { ...rest, minimizedSurfaceIds: [...minimizedSurfaceIds] }
    : rest;
}

export function sanitizePersistedMinimizedIds(
  surfaces: ReadonlyArray<Pick<RightPanelSurface, "id">>,
  rawMinimized: unknown,
): { minimizedSurfaceIds?: string[] } {
  if (!Array.isArray(rawMinimized) || rawMinimized.length === 0) return {};
  const validIds = new Set<string>(surfaces.map((surface) => surface.id));
  const sanitized = [
    ...new Set(
      rawMinimized.filter((id): id is string => typeof id === "string" && validIds.has(id)),
    ),
  ];
  return sanitized.length > 0 ? { minimizedSurfaceIds: sanitized } : {};
}

function findNearestVisibleSurfaceId(
  surfaces: ReadonlyArray<RightPanelSurface>,
  minimizedSet: ReadonlySet<string>,
  anchorIndex: number,
  preferredByContainer?: Readonly<Record<string, string>>,
): string | null {
  const clamped = Math.max(0, Math.min(anchorIndex, surfaces.length - 1));
  for (let index = clamped; index < surfaces.length; index += 1) {
    const candidate = surfaces[index];
    if (candidate && !minimizedSet.has(candidate.id)) {
      return resolvePreferredContainerChild(
        surfaces,
        minimizedSet,
        candidate.id,
        preferredByContainer,
      );
    }
  }
  for (let index = clamped - 1; index >= 0; index -= 1) {
    const candidate = surfaces[index];
    if (candidate && !minimizedSet.has(candidate.id)) {
      return resolvePreferredContainerChild(
        surfaces,
        minimizedSet,
        candidate.id,
        preferredByContainer,
      );
    }
  }
  return null;
}

export function unminimizePanelSurface(
  state: ThreadRightPanelState,
  surfaceId: string,
): ThreadRightPanelState {
  const existing = state.minimizedSurfaceIds;
  if (!existing || existing.length === 0 || !existing.includes(surfaceId)) return state;
  return withOptionalMinimizedIds(
    state,
    existing.filter((id) => id !== surfaceId),
  );
}

/**
 * Enforces Multi-column visible quotas on direct reveal/reopen paths (such as openBrowser,
 * openApp, activateSurface, or restoreSurfaces) so no category exceeds its limit.
 */
function enforceMultiColumnQuotaOnReveal(
  threadKey: string,
  current: ThreadRightPanelState,
  next: ThreadRightPanelState,
  prunedMinimized: string[],
  preferredByContainer: Readonly<Record<string, string>> | undefined,
): { readonly minimized: string[]; readonly activeSurfaceId: string | null } {
  const host = activeMultiColumnHostsByThreadKey.get(threadKey);
  if (!host || !next.isOpen) {
    return { minimized: prunedMinimized, activeSurfaceId: next.activeSurfaceId };
  }

  const previewSessions = host.getPreviewSessions();
  const prevMinimizedSet = new Set<string>(current.minimizedSurfaceIds ?? []);
  const prevSurfaceIds = new Set<string>(current.surfaces.map((surface) => surface.id));
  const minimizedSet = new Set<string>(prunedMinimized);

  const alreadyOpenByCategory = new Map<string, string[]>();
  const newlyRevealedByCategory = new Map<string, string[]>();

  for (const surface of next.surfaces) {
    if (minimizedSet.has(surface.id)) continue;
    const category = quotaCategoryForSurface(surface, previewSessions);
    if (!category) continue;
    const wasAlreadyOpen = prevSurfaceIds.has(surface.id) && !prevMinimizedSet.has(surface.id);
    const targetMap = wasAlreadyOpen ? alreadyOpenByCategory : newlyRevealedByCategory;
    const list = targetMap.get(category) ?? [];
    list.push(surface.id);
    targetMap.set(category, list);
  }

  const nextMinimized = [...prunedMinimized];
  let blockedActive = false;

  const categories = new Set<string>([
    ...alreadyOpenByCategory.keys(),
    ...newlyRevealedByCategory.keys(),
  ]);

  for (const category of categories) {
    const limit = MULTI_COLUMN_STORE_QUOTA_LIMITS[category];
    if (limit === undefined) continue;
    const alreadyOpenIds = alreadyOpenByCategory.get(category) ?? [];
    const newlyRevealedIds = newlyRevealedByCategory.get(category) ?? [];
    let openCount = alreadyOpenIds.length;

    // Trim legacy overflow (e.g. >limit tabs created in single-panel mode) down to the cap,
    // preserving the active surface and the most recent surfaces while minimizing the excess.
    if (openCount > limit) {
      const keep = new Set<string>();
      if (next.activeSurfaceId !== null && alreadyOpenIds.includes(next.activeSurfaceId)) {
        keep.add(next.activeSurfaceId);
      }
      for (let index = alreadyOpenIds.length - 1; index >= 0 && keep.size < limit; index -= 1) {
        keep.add(alreadyOpenIds[index]!);
      }
      for (const id of alreadyOpenIds) {
        if (keep.has(id)) continue;
        if (!minimizedSet.has(id)) {
          minimizedSet.add(id);
          nextMinimized.push(id);
        }
      }
      openCount = keep.size;
    }

    for (const id of newlyRevealedIds) {
      if (openCount < limit) {
        openCount += 1;
        continue;
      }
      if (!minimizedSet.has(id)) {
        minimizedSet.add(id);
        nextMinimized.push(id);
      }
      if (next.activeSurfaceId === id) blockedActive = true;
    }
  }

  if (!blockedActive) {
    return { minimized: nextMinimized, activeSurfaceId: next.activeSurfaceId };
  }

  const keepCurrentActive =
    current.activeSurfaceId !== null &&
    !minimizedSet.has(current.activeSurfaceId) &&
    next.surfaces.some((surface) => surface.id === current.activeSurfaceId);
  const fallbackActive = keepCurrentActive
    ? current.activeSurfaceId
    : findNearestVisibleSurfaceId(next.surfaces, minimizedSet, 0, preferredByContainer);
  return { minimized: nextMinimized, activeSurfaceId: fallbackActive };
}

/**
 * Prunes stale minimized IDs, enforces Multi-column direct reveal quotas, resolves close/minimize
 * fallbacks through remembered container children, and guarantees `activeSurfaceId` never lands
 * on a minimized surface.
 */
export function reconcileMinimizedPanelState(
  threadKey: string,
  current: ThreadRightPanelState,
  next: ThreadRightPanelState,
): ThreadRightPanelState {
  if (next === current) return next;
  const preferredByContainer = seedPreferredFromCurrent(threadKey, current);
  const validIds = new Set<string>(next.surfaces.map((surface) => surface.id));
  const rawMinimized = next.minimizedSurfaceIds ?? [];
  const pruned = rawMinimized.filter((id) => validIds.has(id));

  const quotaAdjusted = enforceMultiColumnQuotaOnReveal(
    threadKey,
    current,
    next,
    pruned,
    preferredByContainer,
  );
  const finalMinimized = quotaAdjusted.minimized;
  const minimizedSet = new Set<string>(finalMinimized);

  let nextActive = quotaAdjusted.activeSurfaceId;
  const previousActiveRemoved =
    next.surfaces.length < current.surfaces.length &&
    current.activeSurfaceId !== null &&
    !validIds.has(current.activeSurfaceId);

  if (nextActive !== null && minimizedSet.has(nextActive)) {
    const anchorIndex = next.surfaces.findIndex((surface) => surface.id === nextActive);
    nextActive = findNearestVisibleSurfaceId(
      next.surfaces,
      minimizedSet,
      Math.max(0, anchorIndex),
      preferredByContainer,
    );
  } else if (previousActiveRemoved && nextActive !== null) {
    nextActive = resolvePreferredContainerChild(
      next.surfaces,
      minimizedSet,
      nextActive,
      preferredByContainer,
    );
  }

  updateStoredContainerSelection(threadKey, next.surfaces, nextActive);

  const sameList =
    finalMinimized.length === rawMinimized.length &&
    finalMinimized.every((id, index) => id === rawMinimized[index]);
  if (sameList && nextActive === next.activeSurfaceId) return next;

  return withOptionalMinimizedIds({ ...next, activeSurfaceId: nextActive }, finalMinimized);
}

export function applyMinimizeSurfaces(
  threadKey: string,
  current: ThreadRightPanelState,
  surfaceIds: readonly string[],
): ThreadRightPanelState {
  const targetIds = new Set(surfaceIds);
  if (targetIds.size === 0) return current;

  const validIds = current.surfaces
    .filter((surface) => targetIds.has(surface.id))
    .map((surface) => surface.id);
  if (validIds.length === 0) return current;

  const nextMinimized = [...new Set([...(current.minimizedSurfaceIds ?? []), ...validIds])];
  const minimizedSet = new Set<string>(nextMinimized);
  const activeStillVisible =
    current.activeSurfaceId !== null && !minimizedSet.has(current.activeSurfaceId);
  const anchorIndex =
    current.activeSurfaceId !== null
      ? current.surfaces.findIndex((surface) => surface.id === current.activeSurfaceId)
      : 0;
  const preferredByContainer = seedPreferredFromCurrent(threadKey, current);
  const nextActive = activeStillVisible
    ? current.activeSurfaceId
    : findNearestVisibleSurfaceId(
        current.surfaces,
        minimizedSet,
        Math.max(0, anchorIndex),
        preferredByContainer,
      );

  return withOptionalMinimizedIds(
    {
      ...current,
      isOpen: true,
      activeSurfaceId: nextActive,
    },
    nextMinimized,
  );
}

export function applyRestoreSurfaces(
  current: ThreadRightPanelState,
  surfaceIds: readonly string[],
  activateId?: string,
): ThreadRightPanelState {
  const targetIds = new Set(surfaceIds);
  if (targetIds.size === 0) return current;

  const matching = current.surfaces.filter((surface) => targetIds.has(surface.id));
  if (matching.length === 0) return current;

  const nextMinimized = (current.minimizedSurfaceIds ?? []).filter((id) => !targetIds.has(id));
  const nextActive =
    activateId && matching.some((surface) => surface.id === activateId)
      ? activateId
      : (matching.at(-1)?.id ?? current.activeSurfaceId);

  return withOptionalMinimizedIds(
    {
      ...current,
      isOpen: true,
      activeSurfaceId: nextActive,
    },
    nextMinimized,
  );
}

export function applyReorderSurfaces(
  current: ThreadRightPanelState,
  orderedSurfaceIds: readonly string[],
): ThreadRightPanelState {
  if (orderedSurfaceIds.length <= 1 || current.surfaces.length <= 1) return current;

  const byId = new Map<string, RightPanelSurface>(
    current.surfaces.map((surface) => [surface.id, surface]),
  );
  const seen = new Set<string>();
  const reordered: RightPanelSurface[] = [];

  for (const id of orderedSurfaceIds) {
    const surface = byId.get(id);
    if (!surface || seen.has(id)) continue;
    seen.add(id);
    reordered.push(surface);
  }
  for (const surface of current.surfaces) {
    if (seen.has(surface.id)) continue;
    reordered.push(surface);
  }

  if (
    reordered.length === current.surfaces.length &&
    reordered.every((surface, index) => surface.id === current.surfaces[index]?.id)
  ) {
    return current;
  }
  return { ...current, surfaces: reordered };
}

/**
 * Trims any over-quota visible surfaces when the Multi-column card layout becomes active
 * (e.g. widening back from the narrow sheet where quotas were not active).
 */
export function applyMultiColumnQuotaTrim(
  threadKey: string,
  current: ThreadRightPanelState,
): ThreadRightPanelState {
  if (!current.isOpen || !activeMultiColumnHostsByThreadKey.has(threadKey)) return current;
  const validIds = new Set<string>(current.surfaces.map((surface) => surface.id));
  const rawMinimized = current.minimizedSurfaceIds ?? [];
  const pruned = rawMinimized.filter((id) => validIds.has(id));
  const preferredByContainer = seedPreferredFromCurrent(threadKey, current);
  const adjusted = enforceMultiColumnQuotaOnReveal(
    threadKey,
    current,
    current,
    pruned,
    preferredByContainer,
  );
  const sameList =
    adjusted.minimized.length === rawMinimized.length &&
    adjusted.minimized.every((id, index) => id === rawMinimized[index]);
  if (sameList && adjusted.activeSurfaceId === current.activeSurfaceId) return current;
  return withOptionalMinimizedIds(
    { ...current, activeSurfaceId: adjusted.activeSurfaceId },
    adjusted.minimized,
  );
}

/**
 * Builds the right-panel surface ID for a workspace file, scoping by checkout `targetThreadRef`
 * whenever present so identically named files from two group checkouts never collide.
 */
export function checkoutFileSurfaceId(
  relativePath: string,
  targetThreadRef?: ScopedThreadRef,
): `file:${string}` {
  return targetThreadRef === undefined
    ? `file:${relativePath}`
    : `file:${scopedThreadKey(targetThreadRef)}:${relativePath}`;
}

/**
 * Builds the right-panel surface ID for a workspace folder explorer root, scoping by checkout
 * `targetThreadRef` whenever present so root navigation stays within its own checkout.
 */
export function checkoutFilesSurfaceId(
  targetThreadRef?: ScopedThreadRef,
): "files" | `files:${string}` {
  return targetThreadRef === undefined ? "files" : `files:${scopedThreadKey(targetThreadRef)}`;
}

/**
 * Returns whether two optional checkout targets resolve to the same owning thread checkout.
 */
export function sameCheckoutTarget(
  left: ScopedThreadRef | undefined,
  right: ScopedThreadRef | undefined,
  hostRef: ScopedThreadRef,
): boolean {
  return scopedThreadKey(left ?? hostRef) === scopedThreadKey(right ?? hostRef);
}

export function sanitizePersistedTargetThreadRef(raw: unknown): {
  targetThreadRef?: ScopedThreadRef;
} {
  if (!raw || typeof raw !== "object") return {};
  const candidate = raw as { environmentId?: unknown; threadId?: unknown };
  if (
    typeof candidate.environmentId !== "string" ||
    candidate.environmentId.length === 0 ||
    typeof candidate.threadId !== "string" ||
    candidate.threadId.length === 0
  ) {
    return {};
  }
  return {
    targetThreadRef: scopeThreadRef(
      EnvironmentId.make(candidate.environmentId),
      ThreadId.make(candidate.threadId),
    ),
  };
}

/**
 * Replaces an existing singleton surface (such as `diff` or `files`) in place when switching
 * its checkout `targetThreadRef`, or inserts it when absent.
 */
export function upsertTargetedSingletonSurface(
  current: ThreadRightPanelState,
  surface: RightPanelSurface,
): ThreadRightPanelState {
  const exists = current.surfaces.some((entry) => entry.id === surface.id);
  const nextSurfaces = exists
    ? current.surfaces.map((entry) => (entry.id === surface.id ? surface : entry))
    : [...current.surfaces, surface];
  return unminimizePanelSurface(
    {
      ...current,
      isOpen: true,
      surfaces: nextSurfaces,
      activeSurfaceId: surface.id,
    },
    surface.id,
  );
}

export interface SyncGroupWorkspaceSurfacesInput {
  /** Peer thread or portable tool surfaces that must exist in the host panel. */
  readonly addSurfaces?: readonly RightPanelSurface[] | undefined;
  /** Surface IDs to remove silently (without recording in closed-tab history). */
  readonly removeSurfaceIds?: readonly string[] | undefined;
  /** Surface IDs that should be unminimized. */
  readonly restoreSurfaceIds?: readonly string[] | undefined;
  /** Surface IDs that should be marked minimized (e.g. portable minimized tools hydrated from group layout). */
  readonly minimizeSurfaceIds?: readonly string[] | undefined;
  /** Optional surface ID to activate when present. */
  readonly activateSurfaceId?: string | null | undefined;
  /** When true, opens the panel if any non-minimized surfaces remain after sync. */
  readonly openIfVisibleSurfaces?: boolean | undefined;
}

/**
 * Silently synchronizes group peer thread cards and portable tool surfaces into a thread's
 * rightPanelStore without pushing synthetic entries into closed-view history.
 */
export function applySyncGroupWorkspaceSurfaces(
  current: ThreadRightPanelState,
  input: SyncGroupWorkspaceSurfacesInput,
): ThreadRightPanelState {
  const removeSet = new Set(input.removeSurfaceIds ?? []);
  const restoreSet = new Set(input.restoreSurfaceIds ?? []);
  const minimizeSet = new Set(input.minimizeSurfaceIds ?? []);

  let surfaces =
    removeSet.size > 0
      ? current.surfaces.filter((surface) => !removeSet.has(surface.id))
      : [...current.surfaces];

  const existingIds = new Set<string>(surfaces.map((surface) => surface.id));
  for (const surface of input.addSurfaces ?? []) {
    if (removeSet.has(surface.id)) continue;
    if (existingIds.has(surface.id)) {
      surfaces = surfaces.map((entry) => (entry.id === surface.id ? surface : entry));
    } else {
      surfaces.push(surface);
      existingIds.add(surface.id);
    }
  }

  const nextMinimized = [
    ...new Set([
      ...(current.minimizedSurfaceIds ?? []).filter(
        (id) => existingIds.has(id) && !removeSet.has(id) && !restoreSet.has(id),
      ),
      ...[...minimizeSet].filter((id) => existingIds.has(id) && !restoreSet.has(id)),
    ]),
  ];
  const nextMinimizedSet = new Set(nextMinimized);
  const hasVisibleSurface = surfaces.some((surface) => !nextMinimizedSet.has(surface.id));

  let nextActiveSurfaceId = current.activeSurfaceId;
  if (
    input.activateSurfaceId !== undefined &&
    input.activateSurfaceId !== null &&
    existingIds.has(input.activateSurfaceId) &&
    !nextMinimizedSet.has(input.activateSurfaceId)
  ) {
    nextActiveSurfaceId = input.activateSurfaceId;
  } else if (
    nextActiveSurfaceId !== null &&
    (!existingIds.has(nextActiveSurfaceId) || nextMinimizedSet.has(nextActiveSurfaceId))
  ) {
    nextActiveSurfaceId = surfaces.find((surface) => !nextMinimizedSet.has(surface.id))?.id ?? null;
  } else if (nextActiveSurfaceId === null && hasVisibleSurface && input.openIfVisibleSurfaces) {
    nextActiveSurfaceId = surfaces.find((surface) => !nextMinimizedSet.has(surface.id))?.id ?? null;
  }

  const nextIsOpen =
    surfaces.length === 0
      ? false
      : input.openIfVisibleSurfaces && hasVisibleSurface
        ? true
        : current.isOpen;

  const sameSurfaces =
    surfaces.length === current.surfaces.length &&
    surfaces.every((surface, index) => surface === current.surfaces[index]);
  const prevMinimized = current.minimizedSurfaceIds ?? [];
  const sameMinimized =
    nextMinimized.length === prevMinimized.length &&
    nextMinimized.every((id, index) => id === prevMinimized[index]);

  if (
    sameSurfaces &&
    sameMinimized &&
    nextIsOpen === current.isOpen &&
    nextActiveSurfaceId === current.activeSurfaceId
  ) {
    return current;
  }

  return withOptionalMinimizedIds(
    {
      ...current,
      isOpen: nextIsOpen,
      surfaces,
      activeSurfaceId: nextActiveSurfaceId,
    },
    nextMinimized,
  );
}
