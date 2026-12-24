/**
 * [INPUT]: Delayed syncing environment IDs atom and swipe-dismiss events from any workspace overlay.
 * [OUTPUT]: Shared per-sync-cycle swipe-dismissal hook keyed to the live syncing set rather than component mounts.
 * [POS]: Coordinates D1 syncing banner dismissal across compact Home and split sidebar mounts, even when overlays unmount while syncing ends.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";

import { syncingThreadsEnvironmentIdsAtom } from "../../../state/threads";
import {
  INITIAL_SYNC_CYCLE_TRACKER,
  activeSyncCycleId,
  stepSyncCycleTracker,
  type SyncCycleTrackerState,
} from "./topBanner.logic";

let tracker: SyncCycleTrackerState = INITIAL_SYNC_CYCLE_TRACKER;

// Keep alive so cycle boundaries still advance if every workspace overlay is unmounted when syncing ends.
const syncBannerCycleIdAtom = Atom.make((get) => {
  tracker = stepSyncCycleTracker(tracker, get(syncingThreadsEnvironmentIdsAtom).size > 0);
  return activeSyncCycleId(tracker);
}).pipe(Atom.keepAlive, Atom.withLabel("bottega-sync-banner-cycle-id"));

let dismissedCycleId: number | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getDismissedCycleId(): number | null {
  return dismissedCycleId;
}

export function dismissSyncBannerCycle(cycleId: number | null) {
  if (cycleId === null || dismissedCycleId === cycleId) return;
  dismissedCycleId = cycleId;
  for (const listener of listeners) listener();
}

export function useSyncBannerCycleDismissal(): {
  readonly cycleId: number | null;
  readonly dismissed: boolean;
} {
  const cycleId = useAtomValue(syncBannerCycleIdAtom);
  const dismissedForCycle = useSyncExternalStore(subscribe, getDismissedCycleId);
  return {
    cycleId,
    dismissed: cycleId !== null && dismissedForCycle === cycleId,
  };
}
