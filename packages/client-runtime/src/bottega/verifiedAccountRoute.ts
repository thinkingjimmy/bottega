/**
 * [INPUT]: A current account listing and a live, independently authenticated host.
 * [OUTPUT]: A verified managed alternative for an existing computer, or no change.
 * [POS]: Discovery reads identity over the old session. Registry rechecks ownership under its lock.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthStandardClientScopes,
  sessionGrantsScope,
  type SessionGrantInput,
} from "@t3tools/contracts/auth";
import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts/environmentHttp";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { type ConnectionCatalogEntry, RelayConnectionRegistration } from "../connection/catalog.ts";
import { orchestrationProtocolCompatibilityError } from "../connection/compatibility.ts";
import { RelayConnectionTarget } from "../connection/model.ts";
import { EnvironmentRegistry } from "../connection/registry.ts";
import { hasRelayRoute } from "../connection/routes.ts";
import { EnvironmentSupervisor } from "../connection/supervisor.ts";
import {
  RelayEnvironmentDiscovery,
  type RelayEnvironmentDiscoveryState,
} from "../relay/discovery.ts";
import type { RpcSession } from "../rpc/session.ts";
import { ManagedRelayClient } from "../relay/managedRelay.ts";
import { executeConnectedEnvironmentHttpRequest } from "../state/environmentHttpAuth.ts";
import { loadEnvironmentSessionState } from "../state/environmentSessions.ts";

export function matchesAccountRoute(input: {
  readonly link: EnvironmentCloudLinkStateResult;
  readonly session: SessionGrantInput;
  readonly accountId: string;
  readonly relayUrl: string;
  readonly endpoint: string;
  readonly environmentId: string;
  readonly reportedId: string;
}) {
  const { link, session } = input;
  if (
    !link.linked ||
    link.linkRevoked ||
    !link.managedTunnelActive ||
    link.remoteControl !== "on" ||
    !link.tunnelHostname ||
    !link.relayUrl ||
    link.cloudUserId !== input.accountId ||
    input.environmentId !== input.reportedId ||
    !URL.canParse(input.endpoint)
  )
    return false;
  const endpoint = new URL(input.endpoint);
  return (
    endpoint.protocol === "https:" &&
    endpoint.host === link.tunnelHostname &&
    link.relayUrl.replace(/\/$/, "") === input.relayUrl.replace(/\/$/, "") &&
    AuthStandardClientScopes.every((scope) => sessionGrantsScope(session, scope))
  );
}

export const verifySavedAccountRoutes = Effect.fn("bottega.verifySavedAccountRoutes")(function* () {
  const registry = yield* EnvironmentRegistry;
  const discovery = yield* RelayEnvironmentDiscovery;
  const relay = yield* ManagedRelayClient;
  const watch = (entry: ConnectionCatalogEntry, listing: RelayEnvironmentDiscoveryState) => {
    const { accountId, relayGeneration } = listing;
    if (
      !accountId ||
      relayGeneration === undefined ||
      !entry.enabled ||
      entry.unsupportedReason ||
      entry.target._tag === "PrimaryConnectionTarget" ||
      hasRelayRoute(entry)
    )
      return Stream.empty;

    const { environmentId, label } = entry.target;
    const found = listing.environments.get(environmentId);
    const descriptor = found && Option.getOrUndefined(found.status)?.descriptor;
    if (
      !found ||
      found.availability !== "online" ||
      found.environment.remoteControlPaused ||
      found.environment.endpoint.providerKind !== "cloudflare_tunnel" ||
      descriptor?.environmentId !== environmentId ||
      orchestrationProtocolCompatibilityError(descriptor)
    )
      return Stream.empty;

    const verify = Effect.fnUntraced(function* (current: Option.Option<RpcSession>) {
      if (Option.isNone(current)) return;
      const supervisor = yield* EnvironmentSupervisor;
      const prepared = yield* SubscriptionRef.get(supervisor.prepared);
      if (Option.isNone(prepared) || prepared.value.environmentId !== environmentId) return;
      const config = yield* current.value.initialConfig;
      if (
        config.environment.environmentId !== environmentId ||
        orchestrationProtocolCompatibilityError(config.environment)
      )
        return;
      const session = yield* loadEnvironmentSessionState(prepared.value);
      if (!sessionGrantsScope(session, "relay:read")) return;
      const link = yield* executeConnectedEnvironmentHttpRequest({
        group: "connect",
        method: "GET",
        timeoutMs: 6000,
        requestInit: { redirect: "error" },
        url: (urls) => urls.linkState(),
        request: ({ client, headers }) => client.linkState({ headers }),
      });
      if (
        !matchesAccountRoute({
          link,
          session,
          relayUrl: relay.relayUrl,
          accountId,
          endpoint: found.environment.endpoint.httpBaseUrl,
          environmentId,
          reportedId: config.environment.environmentId,
        })
      )
        return;
      yield* registry.register(
        new RelayConnectionRegistration({
          target: new RelayConnectionTarget({ environmentId, label }),
        }),
        {
          adopt: relayGeneration,
          verified: {
            entry,
            session: current.value,
            isCurrent: SubscriptionRef.get(discovery.state).pipe(
              Effect.map((value) => value === listing),
            ),
          },
        },
      );
    });
    // Replacing the independent session cancels verification. Registration checks again under its lock.
    const sessions = Stream.unwrap(
      Effect.map(EnvironmentSupervisor, (supervisor) =>
        SubscriptionRef.changes(supervisor.session),
      ),
    );
    return registry
      .runStream(
        environmentId,
        sessions.pipe(
          Stream.switchMap((current) => Stream.fromEffect(verify(current).pipe(Effect.ignore))),
        ),
      )
      .pipe(Stream.catch(() => Stream.empty));
  };

  yield* Stream.zipLatest(
    SubscriptionRef.changes(registry.entries),
    SubscriptionRef.changes(discovery.state),
  ).pipe(
    Stream.switchMap(([entries, listing]) => {
      if (!listing.listed || listing.refreshing || listing.offline || Option.isSome(listing.error))
        return Stream.empty;
      return Stream.mergeAll(
        Array.from(entries.values(), (entry) => watch(entry, listing)),
        { concurrency: "unbounded" },
      );
    }),
    Stream.runDrain,
  );
});
