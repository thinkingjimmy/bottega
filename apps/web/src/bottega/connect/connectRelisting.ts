/**
 * [INPUT]: createTunnelReadinessRelisting and createRecoveryRelisting, the relay discovery atom, the window's visibility, and the screens that show a recovering computer.
 * [OUTPUT]: accountRechecks, the wakeups both watchers send into the connection runtime, and showRemoteControlRecoveryRelisting, which the composer bar, a blocked thread and the Connect page call while they show such a computer.
 * [POS]: Joins Connect relisting to relay discovery. connection/platform.ts merges accountRechecks into the app's wakeups.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Wakeups } from "@t3tools/client-runtime/connection";
import type { Discovery } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { appAtomRegistry } from "~/rpc/atomRegistry";

import {
  createRecoveryRelisting,
  createTunnelReadinessRelisting,
  type ConnectRelistingPorts,
} from "./connectRelisting.logic";

// Relay discovery answers this wakeup at once by checking the account's registrations again.
// It keeps the list it shows when nothing changed, runs asks that arrive together as one, and
// leaves the connections alone. A full refresh would empty the list on screen every minute.
type AccountRecheck = Extract<Wakeups.ConnectionWakeup, "account-recheck">;

const listeners = new Set<() => void>();

// The discovery atom sits behind the connection runtime, which is still initializing while
// this module is imported. The subscription starts with the first consumer of the wakeups:
// without one, an ask would have nowhere to go anyway.
let discoverySubscriptionStarted = false;
function startDiscoverySubscription(): void {
  if (discoverySubscriptionStarted) return;
  discoverySubscriptionStarted = true;
  void import("~/state/relay").then(({ relayEnvironmentDiscovery }) => {
    // The first value is the empty state before the first listing; its empty update is a no-op.
    appAtomRegistry.subscribe(
      relayEnvironmentDiscovery.stateValueAtom,
      // bottega: A full refresh publishes its empty list and checking entries before the
      // answer; the pending computer's 2-minute budget must survive them.
      (state) => tunnelReadiness.update(state.refreshing ? null : pendingTunnelIds(state)),
      { immediate: true },
    );
  });
}

/** One wakeup for each time a relisting watch asks. */
export const accountRechecks: Stream.Stream<AccountRecheck> = Stream.callback<AccountRecheck>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        startDiscoverySubscription();
        const listener = () => {
          Queue.offerUnsafe(queue, "account-recheck");
        };
        listeners.add(listener);
        return listener;
      }),
      (listener) => Effect.sync(() => void listeners.delete(listener)),
    ).pipe(Effect.asVoid),
);

const ports: ConnectRelistingPorts = {
  ask: () => {
    for (const listener of listeners) listener();
  },
  now: () => Date.now(),
  after: (delayMs, run) => {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
  windowVisible: () => typeof document !== "undefined" && document.visibilityState === "visible",
  onWindowVisibleChange: (listener) => {
    // Unit tests import the platform layer in node, where the watchers never arm.
    if (typeof document === "undefined") return () => undefined;
    const onVisibilityChange = () => listener(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  },
};

/** The ids whose entry has a tunnel whose managed allocation the relay is still setting up. */
function pendingTunnelIds(state: Discovery.RelayEnvironmentDiscoveryState): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const [id, entry] of state.environments) {
    if (entry.environment.endpoint.providerKind === "manual") continue;
    if (
      Option.isSome(entry.error) &&
      entry.error.value._tag === "ConnectionTransientError" &&
      entry.error.value.failureCause === "tunnel_pending"
    ) {
      ids.add(id);
    }
  }
  return ids;
}

const tunnelReadiness = createTunnelReadinessRelisting(ports);

/** Call while a screen shows a computer that can come back by itself; call the result when it stops. */
export const showRemoteControlRecoveryRelisting = createRecoveryRelisting(ports);
