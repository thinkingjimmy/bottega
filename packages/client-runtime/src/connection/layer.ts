// bottega: Gate auto-adopting account machines behind the feature policy.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import type { RelayEnvironmentStatusResponse } from "@t3tools/contracts/relay";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { RelayConnectionRegistration } from "./catalog.ts";
import { orchestrationProtocolCompatibilityError } from "./compatibility.ts";
import { RelayConnectionTarget } from "./model.ts";

import * as ConnectionResolver from "./resolver.ts";
import * as ConnectionDriver from "./driver.ts";
import * as EnvironmentRegistry from "./registry.ts";
import * as ConnectionOnboarding from "./onboarding.ts";
import { connectionRoutes, hasRelayRoute, isRelayLearnedRoute } from "./routes.ts";
import * as PlatformConnectionSource from "../platform/source.ts";
import * as RelayEnvironmentDiscovery from "../relay/discovery.ts";
import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as RpcSession from "../rpc/session.ts";
// bottega: A connection blocked on an ended plan is tried again when the plan is back.
import { retryUnpausedEnvironments } from "../bottega/remoteControlResume.ts";
// bottega: The retry of a host-refused connection reuses the shared credential-refusal classes.
import { isRetryableHostRefusal } from "../bottega/connectRefusal.ts";

const watchDiscoveredCompatibility = Effect.fn("connection.watchDiscoveredCompatibility")(
  function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
    const seenChecks = new Map<string, RelayEnvironmentStatusResponse>();
    yield* Stream.merge(
      SubscriptionRef.changes(discovery.state),
      SubscriptionRef.changes(registry.entries),
    ).pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          const current = yield* SubscriptionRef.get(discovery.state);
          if (!current.refreshing) {
            for (const environmentId of seenChecks.keys()) {
              if (!current.environments.has(environmentId)) seenChecks.delete(environmentId);
            }
          }
          const registered = yield* SubscriptionRef.get(registry.entries);
          for (const entry of current.environments.values()) {
            const status = Option.getOrNull(entry.status);
            const descriptor = status?.descriptor;
            if (status === null || descriptor === undefined) continue;
            const environmentId = entry.environment.environmentId;
            // A route learned through Bottega Connect is another address for the relay host.
            // An independently saved route can reach a different server with the same
            // environment id, such as a preview app that shares the home directory.
            const saved = registered.get(environmentId);
            if (saved === undefined || !hasRelayRoute(saved)) continue;
            const independentRoutes = connectionRoutes(saved).filter(
              (route) => !isRelayLearnedRoute(route),
            );
            if (independentRoutes.length !== 1) continue;
            const previous = seenChecks.get(environmentId);
            const fresh =
              previous?.checkedAt !== status.checkedAt ||
              (previous.descriptor?.orchestrationProtocolVersion ?? 1) !==
                (descriptor.orchestrationProtocolVersion ?? 1) ||
              previous.descriptor?.serverVersion !== descriptor.serverVersion;
            const error = orchestrationProtocolCompatibilityError(descriptor);
            // A replayed health result must not clear a newer socket rejection.
            if (error !== null || fresh) yield* registry.setCompatibility(environmentId, error);
            seenChecks.set(environmentId, status);
          }
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning("Could not apply discovered environment compatibility.", { error }),
          ),
        ),
      ),
    );
  },
);

/**
 * Cuts a Bottega Connect environment's retry backoff short once a fresh discovery health check
 * confirms the host is online again, such as when the user refocuses the app.
 */
// bottega: Exported for the connection layer test; production wiring uses it only here.
export const wakeBackedOffDiscoveredEnvironments = Effect.fn(
  "connection.wakeBackedOffDiscoveredEnvironments",
)(function* () {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
  const seenOnlineChecks = new Map<string, string>();
  yield* SubscriptionRef.changes(discovery.state).pipe(
    Stream.runForEach((current) =>
      Effect.gen(function* () {
        if (!current.refreshing) {
          for (const environmentId of seenOnlineChecks.keys()) {
            if (!current.environments.has(environmentId)) seenOnlineChecks.delete(environmentId);
          }
        }
        const registered = yield* SubscriptionRef.get(registry.entries);
        for (const entry of current.environments.values()) {
          const environmentId = entry.environment.environmentId;
          const status = Option.getOrNull(entry.status);
          if (entry.availability !== "online" || status === null) continue;
          if (seenOnlineChecks.get(environmentId) === status.checkedAt) continue;
          seenOnlineChecks.set(environmentId, status.checkedAt);
          const saved = registered.get(environmentId);
          if (saved === undefined || !saved.enabled || !hasRelayRoute(saved)) continue;
          if (
            status.descriptor !== undefined &&
            orchestrationProtocolCompatibilityError(status.descriptor) !== null
          ) {
            continue;
          }
          const connectionState = yield* registry.state(environmentId).pipe(
            Effect.catchTags({
              EnvironmentNotRegisteredError: () => Effect.undefined,
            }),
          );
          // bottega: A connection refused because remote control was off never enters backoff,
          // so the wake above misses it; retry it once the listing offers the tunnel again.
          const blocked = connectionState?.phase === "blocked";
          const blockedOnRemoteControlOff =
            blocked &&
            connectionState?.lastFailure?.failureCause === "tunnel_not_enabled" &&
            entry.environment.endpoint.providerKind === "cloudflare_tunnel";
          // bottega: A host that refused this device accepts it again once the user re-allows
          // it, so each fresh online check earns one retry of a blocked connection; a sign-out
          // never does, and a connecting supervisor keeps its attempt in progress.
          const blockedOnHostRefusal =
            blocked && isRetryableHostRefusal(connectionState?.lastFailure);
          // bottega: A sign-out is never woken by discovery — only pairing again repairs it —
          // and its own backoff ladder goes on undisturbed, also for a mixed-route failure.
          const signedOut = connectionState?.lastFailure?.failureCause === "device_signed_out";
          if (
            !signedOut &&
            (connectionState?.phase === "backoff" ||
              blockedOnRemoteControlOff ||
              blockedOnHostRefusal)
          ) {
            yield* registry.retryNow(environmentId);
          }
        }
      }),
    ),
  );
});

/**
 * Saves every compatible environment the Bottega Connect account lists, so a signed-in client
 * connects to all of them. A listing saves only in the relay generation it started in, so a
 * listing still in memory does not undo the sign-out cleanup.
 */
// bottega: Exported for the connection layer test; production wiring uses it only here.
export const adoptDiscoveredEnvironments = Effect.fn("connection.adoptDiscoveredEnvironments")(
  function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
    // Unset until a listing starts here: what discovery already holds may predate a sign-out.
    let listingGeneration: number | undefined;
    let asked = false;
    const scope = yield* Effect.scope;
    yield* SubscriptionRef.changes(discovery.state).pipe(
      // Stamped ahead of the buffer, so a listing that waits behind a slow save keeps the
      // generation it started in and a sign-out cleanup in between still rejects it.
      Stream.mapEffect(
        Effect.fnUntraced(function* (current) {
          if (!asked) {
            // The first state replays what discovery holds. Discovery lists only on request, and
            // nothing else asks before a settings page opens, so ask once this subscription is live.
            asked = true;
            yield* discovery.refresh.pipe(Effect.forkIn(scope));
          } else if (!current.listed && current.refreshing) {
            // Only a refresh that starts. A reset or an offline update is not a new listing.
            listingGeneration = yield* registry.relayGeneration;
          }
          return { current, generation: listingGeneration };
        }),
      ),
      Stream.buffer({ capacity: "unbounded" }),
      Stream.runForEach(
        Effect.fnUntraced(function* ({ current, generation }) {
          if (!current.listed || generation === undefined) return;
          const saved = yield* SubscriptionRef.get(registry.entries);
          for (const { environment, availability, status } of current.environments.values()) {
            const environmentId = environment.environmentId;
            // A machine saved over another route gets no Bottega Connect route. An incompatible host
            // is saved when a later health check accepts it.
            const descriptor = Option.getOrUndefined(status)?.descriptor;
            if (
              saved.has(environmentId) ||
              availability === "checking" ||
              // bottega: A computer whose remote control is off cannot be connected to; its card
              // comes from the account's computers list, not from a saved connection.
              environment.endpoint.providerKind !== "cloudflare_tunnel" ||
              (descriptor !== undefined &&
                orchestrationProtocolCompatibilityError(descriptor) !== null)
            ) {
              continue;
            }
            yield* registry
              .register(
                new RelayConnectionRegistration({
                  target: new RelayConnectionTarget({ environmentId, label: environment.label }),
                }),
                { adopt: generation },
              )
              .pipe(
                Effect.catch((error) =>
                  Effect.logWarning("Could not save a discovered Bottega Connect environment.", {
                    environmentId,
                    error,
                  }),
                ),
              );
          }
        }),
      ),
    );
  },
);

export type ConnectionLayerOptions = RpcSession.RpcSessionOptions &
  RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorizationOptions & {
    readonly routeOrder?: ConnectionDriver.RouteOrder;
    // bottega: Allow Connect-first mobile clients to tune the LAN probe head start before racing Connect.
    readonly routeCheckHeadStartMs?: number;
    // bottega: Allow single-environment windows (such as standalone App popups) to skip account-wide host adoption.
    readonly adoptAccountHosts?: boolean;
  };

export function layerWithOptions(options: ConnectionLayerOptions) {
  const layerDriver = ConnectionDriver.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        ConnectionResolver.layer,
        RpcSession.layer(options),
        Layer.succeed(ConnectionDriver.ConnectionRouteOrder, options.routeOrder ?? "responsive"),
        ...(options.routeCheckHeadStartMs === undefined
          ? []
          : [
              Layer.succeed(
                ConnectionDriver.ConnectionRouteCheckHeadStartMs,
                options.routeCheckHeadStartMs,
              ),
            ]),
      ),
    ),
  );
  const layerRegistry = EnvironmentRegistry.layer.pipe(Layer.provide(layerDriver));
  const layerOnboarding = ConnectionOnboarding.layer.pipe(Layer.provide(layerRegistry));
  const layerConnectionServices = Layer.mergeAll(
    layerRegistry,
    RelayEnvironmentDiscovery.layer,
    layerOnboarding,
    ConnectionResolver.layer,
  );
  const layerConnectionStartup = Layer.effectDiscard(
    Effect.gen(function* () {
      const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
      const platformSource = yield* PlatformConnectionSource.PlatformConnectionSource;
      yield* watchDiscoveredCompatibility().pipe(Effect.forkScoped);
      yield* registry.start;
      yield* wakeBackedOffDiscoveredEnvironments().pipe(Effect.forkScoped);
      // bottega: The listing ends a pause; the wake above waits for a computer that is online.
      yield* retryUnpausedEnvironments().pipe(Effect.forkScoped);
      // Platform environments are applied first, or this machine's own environment, which the
      // account also lists, would be saved as a Bottega Connect one. An empty scan is a local backend
      // that has not answered yet. The wait is bounded so a dead one does not block the rest.
      const platformApplied = yield* Deferred.make<void>();
      const markPlatformApplied = Deferred.succeed(platformApplied, undefined);
      yield* platformSource.registrations.pipe(
        Stream.runForEach((registrations) =>
          registry
            .reconcilePlatform(registrations)
            .pipe(Effect.andThen(registrations.length > 0 ? markPlatformApplied : Effect.void)),
        ),
        Effect.ensuring(markPlatformApplied),
        Effect.forkScoped,
      );
      // bottega: Keep upstream account-host auto-add toggleable via BOTTEGA_HIDDEN_FEATURES and runtime options.
      if (options.adoptAccountHosts !== false && !isHidden("connect-auto-add-account-hosts")) {
        yield* Deferred.await(platformApplied).pipe(
          Effect.timeoutOption("10 seconds"),
          Effect.andThen(adoptDiscoveredEnvironments()),
          Effect.forkScoped,
        );
      }
    }).pipe(Effect.withSpan("clientRuntime.connection.application.start")),
  );
  const layerServerConfigSubscription = Layer.succeed(RpcSession.ServerConfigSubscription, options);
  return layerConnectionStartup.pipe(
    Layer.provideMerge(layerConnectionServices),
    Layer.provideMerge(layerServerConfigSubscription),
    Layer.provideMerge(
      RemoteEnvironmentAuthorization.layerWithOptions({
        ...(options.directWebSocketHeaders === true ? { directWebSocketHeaders: true } : {}),
        ...(options.directDpopWebSocketHeaders === true
          ? { directDpopWebSocketHeaders: true }
          : {}),
        ...(options.connectDirectRenewal === true ? { connectDirectRenewal: true } : {}),
      }),
    ),
  );
}

export const layer = layerWithOptions({});
