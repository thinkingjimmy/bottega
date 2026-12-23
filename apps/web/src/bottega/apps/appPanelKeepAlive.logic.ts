/**
 * [INPUT]: Active environment/project scope, active thread reference, current thread right-panel surfaces, persisted thread panel states, and an LRU cap.
 * [OUTPUT]: Pure warm-pool reconciliation (`reconcileWarmPanelApps`), a React hook (`useWarmPanelApps`), and Multi-column parked-card surface prop mapping (`resolveMultiColumnCardAppSurfaceProps`) that keep same-project App/Base iframes alive across thread switches while strictly evicting on foreign-project scope, explicit/external close, thread deletion, LRU overflow, or project/environment change.
 * [POS]: Shared by Classic right panel and Multi-column cards so switching threads in the same project reuses live App documents without breaking cross-project isolation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useState } from "react";
import {
  useRightPanelStore,
  type RightPanelSurface,
  type ThreadRightPanelState,
} from "../../rightPanelStore";

const MAX_WARM_PANEL_APPS = 4;

type AppPanelSurface = Extract<RightPanelSurface, { kind: "app" }>;

export interface WarmPanelAppEntry {
  readonly surface: AppPanelSurface;
  readonly threadRef: ScopedThreadRef;
  /** Host `${environmentId}:${projectId}` scope owning this mounted entry. */
  readonly hostScopeKey: string;
  /** True when open on the active thread; false when parked hidden from another thread in the same project. */
  readonly active: boolean;
  readonly lastUsedSeq: number;
}

export interface WarmPanelAppsState {
  readonly scopeKey: string | null;
  readonly projectId: ProjectId | null;
  readonly threadKey: string | null;
  readonly seq: number;
  /** Always sorted by `surface.id` so sibling DOM order never shifts across switches. */
  readonly entries: ReadonlyArray<WarmPanelAppEntry>;
}

export const EMPTY_WARM_PANEL_APPS_STATE: WarmPanelAppsState = {
  scopeKey: null,
  projectId: null,
  threadKey: null,
  seq: 0,
  entries: [],
};

export interface ReconcileWarmPanelAppsInput {
  readonly projectId: ProjectId | null | undefined;
  readonly threadRef: ScopedThreadRef | null;
  readonly surfaces: ReadonlyArray<RightPanelSurface>;
  /** Persisted right-panel state map used to evict parked Apps closed from a pop-out or deleted owner thread. */
  readonly ownerThreadStates?: Readonly<Record<string, ThreadRightPanelState>> | undefined;
  readonly maxEntries?: number;
}

function sameThreadRef(a: ScopedThreadRef, b: ScopedThreadRef): boolean {
  return a.environmentId === b.environmentId && a.threadId === b.threadId;
}

function sameAppSurface(a: AppPanelSurface, b: AppPanelSurface): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.projectId === b.projectId &&
      a.appId === b.appId &&
      a.name === b.name &&
      a.route === b.route &&
      a.routeRevision === b.routeRevision)
  );
}

function entriesEqual(
  left: ReadonlyArray<WarmPanelAppEntry>,
  right: ReadonlyArray<WarmPanelAppEntry>,
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (
      a.active !== b.active ||
      a.hostScopeKey !== b.hostScopeKey ||
      !sameThreadRef(a.threadRef, b.threadRef) ||
      !sameAppSurface(a.surface, b.surface)
    ) {
      return false;
    }
  }
  return true;
}

function sortBySurfaceId(entries: ReadonlyArray<WarmPanelAppEntry>): WarmPanelAppEntry[] {
  return [...entries].toSorted((left, right) => left.surface.id.localeCompare(right.surface.id));
}

function ownerStillHoldsAppSurface(
  ownerThreadStates: Readonly<Record<string, ThreadRightPanelState>> | undefined,
  entry: WarmPanelAppEntry,
): boolean {
  if (ownerThreadStates === undefined) return true;
  const ownerState = ownerThreadStates[scopedThreadKey(entry.threadRef)];
  if (!ownerState) return false;
  return ownerState.surfaces.some(
    (surface) => surface.kind === "app" && surface.id === entry.surface.id,
  );
}

export function reconcileWarmPanelApps(
  state: WarmPanelAppsState,
  input: ReconcileWarmPanelAppsInput,
): WarmPanelAppsState {
  const maxEntries = input.maxEntries ?? MAX_WARM_PANEL_APPS;
  const projectId = input.projectId ?? null;
  const threadRef = input.threadRef;
  const scopeKey = threadRef && projectId ? `${threadRef.environmentId}:${projectId}` : null;
  const threadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const currentApps = input.surfaces.filter(
    (surface): surface is AppPanelSurface => surface.kind === "app",
  );

  if (scopeKey === null || projectId === null || threadRef === null || threadKey === null) {
    if (
      state.scopeKey === null &&
      state.projectId === null &&
      state.threadKey === null &&
      state.entries.length === 0
    ) {
      return state;
    }
    return EMPTY_WARM_PANEL_APPS_STATE;
  }

  // Leaving a project or environment drops every previous App immediately so cross-project
  // iframes and ProjectDb subscriptions never outlive their project boundary.
  if (scopeKey !== state.scopeKey) {
    let seq = state.seq;
    const entries = sortBySurfaceId(
      currentApps.map((surface) => {
        seq += 1;
        return {
          surface,
          threadRef,
          hostScopeKey: scopeKey,
          active: true,
          lastUsedSeq: seq,
        };
      }),
    );
    return {
      scopeKey,
      projectId,
      threadKey,
      seq,
      entries,
    };
  }

  const sameThread = threadKey === state.threadKey;
  const currentById = new Map<string, AppPanelSurface>(
    currentApps.map((surface) => [surface.id, surface]),
  );
  let seq = state.seq;
  const nextById = new Map<string, WarmPanelAppEntry>();

  for (const existing of state.entries) {
    const activeSurface = currentById.get(existing.surface.id);
    if (activeSurface) {
      const becameActive = !existing.active || !sameThreadRef(existing.threadRef, threadRef);
      const nextSeq = becameActive ? ++seq : existing.lastUsedSeq;
      nextById.set(existing.surface.id, {
        surface: activeSurface,
        threadRef,
        hostScopeKey: scopeKey,
        active: true,
        lastUsedSeq: nextSeq,
      });
    } else if (sameThread && existing.active) {
      // Closed explicitly on the current thread: evict immediately rather than parking.
      continue;
    } else if (existing.surface.projectId !== projectId) {
      // Never park an App whose own project differs from the active host project (e.g. restored from a group).
      continue;
    } else if (!ownerStillHoldsAppSurface(input.ownerThreadStates, existing)) {
      // Evict parked entries whose owner thread closed the tab (e.g. from a pop-out window) or was deleted.
      continue;
    } else {
      // Switching to another thread in the same project parks previous same-project App frames hidden,
      // while already-parked entries remain parked until reopened, closed externally, or LRU-evicted.
      nextById.set(
        existing.surface.id,
        existing.active ? { ...existing, active: false } : existing,
      );
    }
  }

  for (const surface of currentApps) {
    if (nextById.has(surface.id)) continue;
    seq += 1;
    nextById.set(surface.id, {
      surface,
      threadRef,
      hostScopeKey: scopeKey,
      active: true,
      lastUsedSeq: seq,
    });
  }

  // Evict least-recently-used parked entries past maxEntries; never evict an active tab.
  if (nextById.size > maxEntries) {
    const parkedOldestFirst = [...nextById.values()]
      .filter((entry) => !entry.active)
      .toSorted((left, right) => left.lastUsedSeq - right.lastUsedSeq);
    let excess = nextById.size - maxEntries;
    for (const candidate of parkedOldestFirst) {
      if (excess <= 0) break;
      nextById.delete(candidate.surface.id);
      excess -= 1;
    }
  }

  const sorted = sortBySurfaceId([...nextById.values()]);
  if (
    state.scopeKey === scopeKey &&
    state.projectId === projectId &&
    state.threadKey === threadKey &&
    entriesEqual(state.entries, sorted)
  ) {
    return state;
  }

  return {
    scopeKey,
    projectId,
    threadKey,
    seq,
    entries: sorted,
  };
}

export function useWarmPanelApps(
  input: Omit<ReconcileWarmPanelAppsInput, "ownerThreadStates">,
): ReadonlyArray<WarmPanelAppEntry> {
  const ownerThreadStates = useRightPanelStore((store) => store.byThreadKey);
  const fullInput: ReconcileWarmPanelAppsInput = {
    ...input,
    ownerThreadStates,
  };
  const [state, setState] = useState<WarmPanelAppsState>(() =>
    reconcileWarmPanelApps(EMPTY_WARM_PANEL_APPS_STATE, fullInput),
  );
  const next = reconcileWarmPanelApps(state, fullInput);
  if (next !== state) {
    setState(next);
  }
  return next.entries;
}

/** Resolves thread ownership, host scope, and activation props for a Multi-column card surface (active or parked). */
export function resolveMultiColumnCardAppSurfaceProps(input: {
  readonly defaultThreadRef: ScopedThreadRef;
  readonly hostProjectId: ProjectId | null | undefined;
  readonly cardThreadRef?: ScopedThreadRef | undefined;
  readonly surface: RightPanelSurface;
  readonly parked?: boolean | undefined;
}) {
  const threadRef = input.cardThreadRef ?? input.defaultThreadRef;
  return {
    threadRef,
    activeSurfaceId: input.parked ? null : input.surface.id,
    appSurfaceActive: !input.parked,
    appHostScopeKey: input.hostProjectId
      ? `${threadRef.environmentId}:${input.hostProjectId}`
      : undefined,
  };
}
