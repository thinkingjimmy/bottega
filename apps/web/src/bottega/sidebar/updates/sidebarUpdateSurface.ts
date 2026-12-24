/**
 * [INPUT]: Mounted sidebar update anchor visibility, provider/server/batch settlement events, and desktop updater state.
 * [OUTPUT]: Actionable update failures, toast deduplication, and recent non-provider update outcomes for the unified sidebar anchor.
 * [POS]: Shared coordination layer between the unified sidebar update anchor and global update actions/toasts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { isProviderUpdateActive } from "@t3tools/client-runtime/provider-update";
import { type ProviderUpdateRun } from "~/components/ProviderUpdateLaunchNotification.logic";
import type { ServerUpdateTarget } from "~/components/ServerUpdateAction";
import type { UpdateEverythingResult } from "~/components/sidebar/updateEverything.logic";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { desktopUpdateStateAtom } from "~/state/desktopUpdate";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";

export interface RecentServerUpdateOutcome {
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly serverLabel: string;
  readonly targetVersion: string;
  readonly status: "succeeded" | "failed";
  readonly message: string;
  readonly finishedAt: number;
  readonly target: ServerUpdateTarget;
}

export interface RecentBatchUpdateSuccess {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly finishedAt: number;
}

const visibleSidebarUpdateAnchors = new Set<symbol>();
let activeVisibleDesktopErrorMessage: string | null = null;

const recentServerUpdateOutcomesAtom = Atom.make<ReadonlyArray<RecentServerUpdateOutcome>>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("bottega-recent-server-update-outcomes"),
);

const recentBatchUpdateSuccessAtom = Atom.make<RecentBatchUpdateSuccess | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("bottega-recent-batch-update-success"),
);

export function hasActionableDesktopError(
  state: DesktopUpdateState | null,
): state is DesktopUpdateState {
  // A failed check says nothing about whether an update exists or failed to install.
  if (!state || state.errorContext === "check") return false;
  if (state.errorContext === "download" || state.errorContext === "install") {
    return true;
  }
  return state.status === "error" && state.trackMismatch === undefined;
}

/**
 * Registers an open sidebar update anchor so in-session provider, server, and batch
 * update completions use the unified anchor / Auto-Peek instead of duplicating a toast.
 */
export function registerVisibleSidebarUpdateAnchor(): () => void {
  const token = Symbol("sidebar-update-anchor");
  visibleSidebarUpdateAnchors.add(token);
  return () => {
    visibleSidebarUpdateAnchors.delete(token);
  };
}

/** True when at least one expanded sidebar update anchor is currently visible on screen. */
export function isSidebarUpdateAnchorVisible(): boolean {
  return visibleSidebarUpdateAnchors.size > 0;
}

/** Records the desktop error detail currently displayed by the visible anchor (null when hidden or dismissed). */
export function setActiveVisibleDesktopErrorMessage(message: string | null): void {
  activeVisibleDesktopErrorMessage = message;
}

/** True when the live environment snapshot still shows an active provider update on `environmentId`. */
export function hasLiveActiveProviderUpdate(environmentId: EnvironmentId): boolean {
  const providers =
    appAtomRegistry.get(environmentPresentations.providersByEnvironmentAtom).get(environmentId) ??
    [];
  return providers.some(isProviderUpdateActive);
}

/** True when the live environment snapshot shows a server update currently running on `environmentId`. */
export function hasLiveServerUpdate(environmentId: EnvironmentId): boolean {
  return appAtomRegistry.get(serverEnvironment.updateStateAtom(environmentId)).status === "running";
}

/** Reads the latest live provider snapshot for `environmentId` outside React render. */
export function getLiveEnvironmentProviders(
  environmentId: EnvironmentId,
): ReadonlyArray<ServerProvider> | undefined {
  return appAtomRegistry
    .get(environmentPresentations.providersByEnvironmentAtom)
    .get(environmentId);
}

/**
 * Keeps RPC/transport failures and outcomes for devices that disconnected before settlement in the
 * toast list even while the sidebar update anchor is visible, so no undisplayable failure is lost.
 */
export function filterProviderRunsForToast(
  runs: ReadonlyArray<ProviderUpdateRun>,
  {
    isConnected = (environmentId) =>
      appAtomRegistry.get(environmentPresentations.presentationsAtom).get(environmentId)?.connection
        .phase === "connected",
  }: { readonly isConnected?: (environmentId: EnvironmentId) => boolean } = {},
): ReadonlyArray<ProviderUpdateRun> {
  if (!isSidebarUpdateAnchorVisible()) return runs;
  return runs.filter((run) => {
    if (run.result._tag !== "Success") return true;
    if (!isConnected(run.environmentId)) return true;
    const provider = run.result.value.providers.find(
      (candidate) => candidate.instanceId === run.instanceId,
    );
    const status = provider?.updateState?.status;
    return status !== "succeeded" && status !== "failed" && status !== "unchanged";
  });
}

export function clearServerUpdateOutcome(environmentId: EnvironmentId): void {
  appAtomRegistry.update(recentServerUpdateOutcomesAtom, (outcomes) =>
    outcomes.filter((outcome) => outcome.environmentId !== environmentId),
  );
}

export function recordServerUpdateOutcome(
  input: Omit<RecentServerUpdateOutcome, "id">,
): RecentServerUpdateOutcome {
  const outcome: RecentServerUpdateOutcome = {
    ...input,
    id: `server:${input.environmentId}:${input.status}:${input.targetVersion}:${input.finishedAt}:${input.message}`,
  };
  appAtomRegistry.update(recentServerUpdateOutcomesAtom, (outcomes) => [
    ...outcomes.filter((entry) => entry.environmentId !== input.environmentId),
    outcome,
  ]);
  return outcome;
}

/**
 * Records a settled standalone server update outcome for the unified anchor and decides at
 * settlement time whether a fallback bottom-right toast should still fire.
 */
export function reportServerUpdateOutcome(
  input: Omit<RecentServerUpdateOutcome, "id">,
  { quiet }: { readonly quiet: boolean },
): boolean {
  if (quiet) return false;
  recordServerUpdateOutcome(input);
  return !isSidebarUpdateAnchorVisible();
}

export function dismissServerUpdateOutcome(id: string): void {
  appAtomRegistry.update(recentServerUpdateOutcomesAtom, (outcomes) =>
    outcomes.filter((outcome) => outcome.id !== id),
  );
}

function recordBatchUpdateSuccess(input: {
  readonly title: string;
  readonly description?: string | null;
  readonly finishedAt?: number;
}): RecentBatchUpdateSuccess {
  const finishedAt = input.finishedAt ?? Date.now();
  const entry: RecentBatchUpdateSuccess = {
    id: `batch:succeeded:${finishedAt}:${input.title}`,
    title: input.title,
    description: input.description ?? null,
    finishedAt,
  };
  appAtomRegistry.set(recentBatchUpdateSuccessAtom, entry);
  return entry;
}

export function clearBatchUpdateSuccess(): void {
  appAtomRegistry.set(recentBatchUpdateSuccessAtom, null);
}

/**
 * Routes an in-session batch result to the unified sidebar anchor only when the anchor can
 * actually display every outcome (suppressing duplicate toasts without swallowing bridge errors).
 */
export function handleBatchUpdateResultToast(
  result: UpdateEverythingResult,
  view: {
    readonly type: "success" | "error";
    readonly title: string;
    readonly description?: string;
  },
  {
    suppressIfSidebarVisible,
    failedRunRowCount,
    localFailuresCount = 0,
    desktopState = AsyncResult.getOrElse(appAtomRegistry.get(desktopUpdateStateAtom), () => null),
  }: {
    readonly suppressIfSidebarVisible: boolean;
    readonly failedRunRowCount: number;
    readonly localFailuresCount?: number;
    readonly desktopState?: DesktopUpdateState | null;
  },
): boolean {
  if (!suppressIfSidebarVisible || !isSidebarUpdateAnchorVisible()) return false;
  if (view.type === "success") {
    recordBatchUpdateSuccess({
      title: view.title,
      description: view.description ?? null,
    });
    return true;
  }
  if (result.failures.length === 0) return false;
  // Keep the fallback toast if any local failure is not actively displayed by the anchor (e.g. a
  // bridge rejection or an older dismissed desktop error), or if multiple failures collapsed onto
  // fewer failed batch rows (each row displays only one failure message).
  const hasLocalFailure = localFailuresCount > 0;
  const nonLocalFailuresCount = Math.max(0, result.failures.length - localFailuresCount);
  if (hasLocalFailure) {
    if (localFailuresCount > 1) return false;
    if (!hasActionableDesktopError(desktopState) || activeVisibleDesktopErrorMessage === null) {
      return false;
    }
  }
  if (nonLocalFailuresCount > 0 && failedRunRowCount < nonLocalFailuresCount) {
    return false;
  }
  return hasLocalFailure || nonLocalFailuresCount > 0;
}

/**
 * Suppresses standalone desktop download/install error toasts only when the expanded sidebar
 * anchor is actively displaying the exact same non-dismissed desktop error message.
 */
export function shouldSuppressDesktopActionErrorToast(
  description: string,
  desktopState: DesktopUpdateState | null = AsyncResult.getOrElse(
    appAtomRegistry.get(desktopUpdateStateAtom),
    () => null,
  ),
): boolean {
  if (!isSidebarUpdateAnchorVisible() || !hasActionableDesktopError(desktopState)) return false;
  const trimmed = description.trim();
  return (
    trimmed.length > 0 &&
    desktopState.message?.trim() === trimmed &&
    activeVisibleDesktopErrorMessage === trimmed
  );
}

export function useRecentServerUpdateOutcomes(): ReadonlyArray<RecentServerUpdateOutcome> {
  return useAtomValue(recentServerUpdateOutcomesAtom);
}

export function useRecentBatchUpdateSuccess(): RecentBatchUpdateSuccess | null {
  return useAtomValue(recentBatchUpdateSuccessAtom);
}

/** Test helper to reset module-level coordination state between tests. */
export function resetSidebarUpdateSurface(): void {
  visibleSidebarUpdateAnchors.clear();
  activeVisibleDesktopErrorMessage = null;
  appAtomRegistry.set(recentServerUpdateOutcomesAtom, []);
  appAtomRegistry.set(recentBatchUpdateSuccessAtom, null);
}
