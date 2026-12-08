/**
 * [INPUT]: Signed-in user identity, coordinator registration attempts, and retry requests.
 * [OUTPUT]: Shared reactive atom and status helpers for MobileConnectAutoCoordinator and FirstEnvironmentCloud.
 * [POS]: Exposes real auto-connect attempt state so onboarding can offer retry after failure or cancellation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { hasRelayRoute, type ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import { ORCHESTRATION_PROTOCOL_VERSION, type EnvironmentId } from "@t3tools/contracts";
import { selectAutoConnectRelayEnvironments } from "@t3tools/shared/bottega/connect";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../../state/atom-registry";

export interface MobileConnectAutoState {
  readonly userId: string | null;
  readonly connectingIds: ReadonlySet<EnvironmentId>;
  readonly attemptedIds: ReadonlySet<EnvironmentId>;
  readonly failedIds: ReadonlySet<EnvironmentId>;
  readonly lastError: string | null;
  readonly retryNonce: number;
}

export const EMPTY_MOBILE_CONNECT_AUTO_STATE: MobileConnectAutoState = {
  userId: null,
  connectingIds: new Set(),
  attemptedIds: new Set(),
  failedIds: new Set(),
  lastError: null,
  retryNonce: 0,
};

export const mobileConnectAutoStateAtom = Atom.make<MobileConnectAutoState>(
  EMPTY_MOBILE_CONNECT_AUTO_STATE,
).pipe(Atom.keepAlive);

export function resetMobileConnectAutoAttempts(userId: string | null): void {
  const current = appAtomRegistry.get(mobileConnectAutoStateAtom);
  appAtomRegistry.set(mobileConnectAutoStateAtom, {
    ...EMPTY_MOBILE_CONNECT_AUTO_STATE,
    userId,
    retryNonce: current.retryNonce + 1,
  });
}

export function isAutoConnectBatchActive(
  state: MobileConnectAutoState,
  userId: string | null,
  attemptNonce: number,
): boolean {
  return state.userId === userId && state.retryNonce === attemptNonce;
}

/**
 * Only entries that already have a relay route count as relay-registered. Saved direct/Wi-Fi
 * connections under the same environmentId stay eligible so Connect can attach a relay route
 * without discarding the direct route.
 */
export function registeredRelayEnvironmentIds(
  entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>,
): ReadonlySet<EnvironmentId> {
  const relayIds = new Set<EnvironmentId>();
  for (const [environmentId, entry] of entries) {
    if (hasRelayRoute(entry)) {
      relayIds.add(environmentId);
    }
  }
  return relayIds;
}

export function selectMobileAutoConnectCandidates(input: {
  readonly discovered: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly availability: string;
    readonly protocolVersion: number | undefined;
  }>;
  readonly catalogEntries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>;
  readonly disconnectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly attemptedEnvironmentIds?: ReadonlySet<EnvironmentId>;
}) {
  return selectAutoConnectRelayEnvironments({
    discovered: input.discovered.map((entry) => ({
      environmentId: entry.environmentId,
      label: entry.label,
      online: entry.availability === "online",
      compatible:
        entry.protocolVersion === undefined ||
        entry.protocolVersion === ORCHESTRATION_PROTOCOL_VERSION,
    })),
    localEnvironmentId: null,
    registeredEnvironmentIds: registeredRelayEnvironmentIds(input.catalogEntries),
    disconnectedEnvironmentIds: input.disconnectedEnvironmentIds,
    ...(input.attemptedEnvironmentIds === undefined
      ? {}
      : { attemptedEnvironmentIds: input.attemptedEnvironmentIds }),
  });
}

export function resolveAccountOnlyAutoConnectStatus(input: {
  readonly userId: string | null;
  readonly candidateIds: ReadonlyArray<EnvironmentId>;
  readonly autoState: MobileConnectAutoState;
}): {
  readonly isConnecting: boolean;
  readonly hasRetriable: boolean;
  readonly hasFailure: boolean;
  readonly lastError: string | null;
} {
  if (input.userId === null) {
    return { isConnecting: false, hasRetriable: false, hasFailure: false, lastError: null };
  }
  // A background poll empties the discovered list while a registration is still in flight.
  if (input.autoState.userId === input.userId && input.autoState.connectingIds.size > 0) {
    return { isConnecting: true, hasRetriable: false, hasFailure: false, lastError: null };
  }
  if (input.candidateIds.length === 0) {
    return { isConnecting: false, hasRetriable: false, hasFailure: false, lastError: null };
  }
  if (input.autoState.userId !== input.userId) {
    // The coordinator has not run for this signed-in user yet, so auto-connect is about to start.
    return { isConnecting: true, hasRetriable: false, hasFailure: false, lastError: null };
  }
  const isConnecting = input.candidateIds.some(
    (id) => input.autoState.connectingIds.has(id) || !input.autoState.attemptedIds.has(id),
  );
  const hasFailure = input.candidateIds.some((id) => input.autoState.failedIds.has(id));
  const hasRetriable = !isConnecting && input.candidateIds.length > 0;
  return {
    isConnecting,
    hasRetriable,
    hasFailure,
    lastError: hasFailure ? input.autoState.lastError : null,
  };
}
