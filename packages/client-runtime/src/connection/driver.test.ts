import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import * as RpcSession from "../rpc/session.ts";
import {
  BearerConnectionProfile,
  type ConnectionCatalogEntry,
  type ConnectionProfile,
} from "./catalog.ts";
import * as Connectivity from "./connectivity.ts";
// bottega: Use the same identity check failure as the resolver.
import { environmentMismatchError } from "./errors.ts";
import * as ConnectionDriver from "./driver.ts";
import {
  BearerConnectionTarget,
  ConnectionBlockedError,
  ConnectionTransientError,
  RelayConnectionTarget,
  type NetworkTransport,
  type PreparedConnection,
} from "./model.ts";
import * as ConnectionResolver from "./resolver.ts";

describe("ConnectionDriver", () => {
  // bottega: Verify mixed-route connections retain explicit Connect refusals while keeping direct routes retryable.
  describe("mixed-route Connect refusal", () => {
    const environment = { environmentId: EnvironmentId.make("environment-mixed"), label: "Pro" };
    const relayRefusal = {
      target: new RelayConnectionTarget(environment),
      profile: Option.none(),
      failure: new ConnectionBlockedError({
        reason: "authentication",
        hop: "server",
        via: "relay",
        failureCause: "device_signed_out",
        traceId: "trc-signed-out",
        detail: "This device was signed out on that computer.",
      }),
    };
    const unreachableDirect = {
      target: new BearerConnectionTarget({ ...environment, connectionId: "lan-direct" }),
      profile: Option.none(),
      failure: new ConnectionTransientError({
        reason: "transport",
        detail: "Direct route unreachable.",
      }),
    };

    const blockedDirect = {
      target: new BearerConnectionTarget({ ...environment, connectionId: "lan-blocked" }),
      profile: Option.none(),
      failure: new ConnectionBlockedError({
        reason: "authentication",
        hop: "server",
        detail: "Direct bearer token was revoked.",
      }),
    };

    // bottega: A refused account cannot retry on the LAN with the same grant.
    it.effect("stops all routes of a refused grant but still tries an independent pairing", () =>
      Effect.gen(function* () {
        const learned = {
          target: new BearerConnectionTarget({ ...environment, connectionId: "learned:lan" }),
          profile: Option.some(
            new BearerConnectionProfile({
              ...environment,
              connectionId: "learned:lan",
              learned: true,
              authorization: "t3-connect",
              httpBaseUrl: "http://192.168.1.42",
              wsBaseUrl: "ws://192.168.1.42/ws",
            }),
          ),
        };
        const attempted: string[] = [];
        const failure = yield* ConnectionDriver.connectOverRoutes(
          { ...relayRefusal, enabled: true, alternateRoutes: [learned, unreachableDirect] },
          () => Effect.succeed("answered" as const),
          (route) => {
            attempted.push(
              route.target === relayRefusal.target
                ? "account"
                : route.target === learned.target
                  ? "learned"
                  : "paired",
            );
            return Effect.fail(
              route.target === relayRefusal.target
                ? relayRefusal.failure
                : unreachableDirect.failure,
            );
          },
          "saved",
        ).pipe(Effect.scoped, Effect.flip);
        expect(attempted).toEqual(["account", "paired"]);
        expect(failure.failureCause).toBe("device_signed_out");
      }),
    );

    // bottega: The resolver probes a sole direct address during preparation.
    it.effect("reports the wrong target even without a competing route", () =>
      Effect.gen(function* () {
        const rounds: Array<ReadonlyArray<import("./model.ts").ConnectionRouteResult>> = [];
        yield* ConnectionDriver.connectOverRoutes(
          { ...unreachableDirect, enabled: true },
          () => Effect.succeed("unchecked" as const),
          () =>
            Effect.fail(
              environmentMismatchError({
                expected: EnvironmentId.make("original"),
                actual: EnvironmentId.make("other"),
              }),
            ),
          "saved",
          { onRouteResults: (round) => rounds.push(round) },
        ).pipe(Effect.scoped, Effect.flip);
        expect(rounds[0]?.[0]).toMatchObject({
          target: "mismatch",
          stage: "probe",
          outcome: "blocked",
        });
      }),
    );

    // bottega: A matched host with a broken issuer must not count toward an outage.
    it.effect("reports only typed route evidence, never addresses, trace IDs or error text", () =>
      Effect.gen(function* () {
        const rounds: Array<ReadonlyArray<import("./model.ts").ConnectionRouteResult>> = [];
        yield* ConnectionDriver.connectOverRoutes(
          { ...relayRefusal, enabled: true, alternateRoutes: [unreachableDirect] },
          (route) =>
            Effect.succeed(
              route.target === relayRefusal.target ? ("unchecked" as const) : ("answered" as const),
            ),
          () =>
            Effect.fail(
              new ConnectionTransientError({
                reason: "relay-unavailable",
                hop: "relay",
                detail: "Private error detail",
                traceId: "secret-trace",
              }),
            ),
          "saved",
          { onRouteResults: (round) => rounds.push(round) },
        ).pipe(Effect.scoped, Effect.flip);
        expect(rounds).toHaveLength(1);
        expect(rounds[0]).toHaveLength(2);
        expect(rounds[0]?.find((result) => !result.managed)).toMatchObject({
          kind: "public",
          target: "matched",
          stage: "authorization",
          outcome: "failed",
        });
        expect(rounds[0]?.find((result) => result.managed)).toMatchObject({
          kind: "relay",
          target: "unknown",
          stage: "authorization",
          outcome: "failed",
        });
        expect(JSON.stringify(rounds)).not.toMatch(/Private|secret|http|Mini/);
      }),
    );

    it.effect.each([
      {
        name: "keeps a blocked refusal when relay is the only route",
        primary: relayRefusal,
        alternates: [],
        directCheck: "silent" as const,
        routeOrder: "responsive" as const,
        expectedTag: "ConnectionBlockedError" as const,
      },
      {
        name: "retains the structured refusal as retryable when a silent direct route also fails",
        primary: unreachableDirect,
        alternates: [relayRefusal],
        directCheck: "silent" as const,
        routeOrder: "responsive" as const,
        expectedTag: "ConnectionTransientError" as const,
      },
      {
        name: "retains the structured refusal even when a direct route fails transiently first",
        primary: unreachableDirect,
        alternates: [relayRefusal],
        directCheck: "answered" as const,
        routeOrder: "saved" as const,
        expectedTag: "ConnectionTransientError" as const,
      },
      {
        name: "retains the structured Connect refusal when another direct route blocks first and a third route fails transiently",
        primary: blockedDirect,
        alternates: [relayRefusal, unreachableDirect],
        directCheck: "answered" as const,
        routeOrder: "saved" as const,
        expectedTag: "ConnectionTransientError" as const,
      },
    ])("$name", ({ primary, alternates, directCheck, routeOrder, expectedTag }) =>
      Effect.gen(function* () {
        const routes = [primary, ...alternates];
        const error = yield* ConnectionDriver.connectOverRoutes(
          {
            target: primary.target,
            profile: primary.profile,
            enabled: true,
            alternateRoutes: alternates,
          },
          (route) =>
            Effect.succeed<ConnectionDriver.RouteCheck>(
              route.target === relayRefusal.target ? "unchecked" : directCheck,
            ),
          (route) => Effect.fail(routes.find(({ target }) => target === route.target)!.failure),
          routeOrder,
        ).pipe(Effect.scoped, Effect.flip);

        expect(error._tag).toBe(expectedTag);
        expect(error.failureCause).toBe("device_signed_out");
        expect(error.via).toBe("relay");
        expect(error.hop).toBe("server");
        expect(error.traceId).toBe("trc-signed-out");
      }),
    );
  });

  // bottega: The relay's plan refusal decides for a relay-only computer, not the failure of a route it learned.
  describe("mixed-route plan refusal", () => {
    const environment = { environmentId: EnvironmentId.make("environment-paused"), label: "Mini" };
    const planRefusal = {
      target: new RelayConnectionTarget(environment),
      profile: Option.none<ConnectionProfile>(),
      failure: new ConnectionBlockedError({
        reason: "permission",
        hop: "relay",
        failureCause: "remote_control_paused",
        traceId: "trc-plan",
        detail: "Remote control is paused.",
      }),
    };
    const lanRoute = (learned: boolean) => ({
      target: new BearerConnectionTarget({ ...environment, connectionId: "lan" }),
      profile: Option.some<ConnectionProfile>(
        new BearerConnectionProfile({
          connectionId: "lan",
          environmentId: environment.environmentId,
          label: environment.label,
          httpBaseUrl: "http://192.168.1.42:3773/",
          wsBaseUrl: "ws://192.168.1.42:3773/ws",
          ...(learned ? { learned: true, authorization: "t3-connect" as const } : {}),
        }),
      ),
      failure: new ConnectionTransientError({ reason: "transport", detail: "LAN unreachable." }),
    });

    it.effect.each([
      { name: "the relay route alone", lan: null, paused: true },
      { name: "a learned LAN route that failed for an ordinary reason", lan: true, paused: true },
      { name: "a direct route of its own, which stays retryable", lan: false, paused: false },
    ])("$name", ({ lan, paused }) =>
      Effect.gen(function* () {
        const alternates = lan === null ? [] : [lanRoute(lan)];
        const routes = [planRefusal, ...alternates];
        yield* TestClock.setTime(1_000);
        const error = yield* ConnectionDriver.connectOverRoutes(
          {
            target: planRefusal.target,
            profile: planRefusal.profile,
            enabled: true,
            alternateRoutes: alternates,
          },
          () => Effect.succeed<ConnectionDriver.RouteCheck>("answered"),
          (route) => Effect.fail(routes.find(({ target }) => target === route.target)!.failure),
          "saved",
        ).pipe(Effect.scoped, Effect.flip);

        if (paused) {
          expect(error).toMatchObject({
            _tag: "ConnectionBlockedError",
            failureCause: "remote_control_paused",
            traceId: "trc-plan",
            refusedAt: 1_000,
          });
        } else {
          expect(error._tag).toBe("ConnectionTransientError");
          expect(error.failureCause).toBeUndefined();
        }
      }),
    );

    it.effect("carries its time when the pairing of the computer was not tried", () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(1_000);
        const error = yield* ConnectionDriver.connectOverRoutes(
          { ...planRefusal, enabled: true, alternateRoutes: [lanRoute(false)] },
          (route) =>
            Effect.succeed(route.target === planRefusal.target ? ("answered" as const) : "silent"),
          () => Effect.fail(planRefusal.failure),
          "saved",
          undefined,
          (route) => Effect.succeed(route.target !== planRefusal.target),
        ).pipe(Effect.scoped, Effect.flip);
        expect(error).toMatchObject({ failureCause: "remote_control_paused", refusedAt: 1_000 });
      }),
    );
  });

  // bottega: Verify cellular LAN skip in ConnectionDriver.checkRoute across iOS (responsive) and Android (saved).
  describe("cellular LAN route skipping", () => {
    const environmentId = EnvironmentId.make("environment-lan-1");
    const lanBaseUrl = "http://192.168.1.42:3773/";
    const lanRoute = {
      target: new BearerConnectionTarget({
        environmentId,
        label: "Mac mini",
        connectionId: "lan-route",
      }),
      profile: Option.some(
        new BearerConnectionProfile({
          connectionId: "lan-route",
          environmentId,
          label: "Mac mini",
          httpBaseUrl: lanBaseUrl,
          wsBaseUrl: "ws://192.168.1.42:3773/ws",
        }),
      ),
    };
    const relayRoute = {
      target: new RelayConnectionTarget({
        environmentId,
        label: "Mac mini",
      }),
      profile: Option.none<ConnectionProfile>(),
    };
    const lanThenRelayEntry: ConnectionCatalogEntry = {
      target: lanRoute.target,
      profile: lanRoute.profile,
      enabled: true,
      alternateRoutes: [relayRoute],
    };

    const makeDriverLayer = (input: {
      readonly transport: NetworkTransport | (() => NetworkTransport);
      readonly routeOrder: ConnectionDriver.RouteOrder;
      readonly onDescriptorRequest: (url: string) => void;
      readonly onPrepareRoute: (tag: string, connectionId?: string) => void;
      readonly relayFailure?: ConnectionBlockedError;
      readonly descriptorId?: EnvironmentId;
    }) => {
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          input.onDescriptorRequest(request.url);
          return HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({
                environmentId: input.descriptorId ?? environmentId,
                label: "Mac mini",
                platform: { os: "darwin", arch: "arm64", machine: "desktop" },
                serverVersion: "0.1.15",
                capabilities: {},
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
          );
        }),
      );
      const fakeSession = { ready: Effect.void } as unknown as RpcSession.RpcSession;
      const resolver = ConnectionResolver.ConnectionResolver.of({
        prepare: (entry) =>
          Effect.suspend(() => {
            input.onPrepareRoute(
              entry.target._tag,
              entry.target._tag === "BearerConnectionTarget"
                ? entry.target.connectionId
                : undefined,
            );
            if (entry.target._tag === "RelayConnectionTarget" && input.relayFailure !== undefined) {
              return Effect.fail(input.relayFailure);
            }
            return Effect.succeed({
              environmentId,
              label: "Mac mini",
              target: entry.target,
              httpBaseUrl: "https://relay.example.test/",
              wsBaseUrl: "wss://relay.example.test/ws",
              socketUrl: "wss://relay.example.test/ws",
              descriptor: {
                environmentId,
                label: "Mac mini",
                platform: { os: "darwin", arch: "arm64", machine: "desktop" },
                serverVersion: "0.1.15",
                capabilities: {},
              },
            } as unknown as PreparedConnection);
          }),
        prepareForUpdate: () => Effect.die("unused"),
      });
      const sessions = RpcSession.RpcSessionFactory.of({
        connect: () => Effect.succeed(fakeSession),
      });
      const remote = RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization.of({
        authorizeDpop: () => Effect.die("unused"),
        authorizeDpopHttp: () => Effect.die("unused"),
        renewDpopBeforeExpiry: () => Effect.void,
        rememberCheckedDescriptor: () => Effect.void,
        clear: () => Effect.void,
      } as unknown as RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization["Service"]);

      return ConnectionDriver.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(ConnectionResolver.ConnectionResolver, resolver),
            Layer.succeed(RpcSession.RpcSessionFactory, sessions),
            Layer.succeed(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization, remote),
            Layer.succeed(ConnectionDriver.ConnectionRouteOrder, input.routeOrder),
            Layer.succeed(HttpClient.HttpClient, httpClient),
            Connectivity.layer({
              status: Effect.succeed("online"),
              changes: Stream.empty,
              transport: Effect.sync(() =>
                typeof input.transport === "function" ? input.transport() : input.transport,
              ),
            }),
          ),
        ),
      );
    };

    it.effect.each(["responsive", "saved"] as const)(
      "skips LAN probe and connects immediately via relay on cellular ($routeOrder)",
      (routeOrder) =>
        Effect.gen(function* () {
          const requestedUrls: Array<string> = [];
          const preparedRoutes: Array<string> = [];
          const driverLayer = makeDriverLayer({
            transport: "cellular",
            routeOrder,
            onDescriptorRequest: (url) => requestedUrls.push(url),
            onPrepareRoute: (tag) => preparedRoutes.push(tag),
          });

          const { lease, preflight } = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            const connected = yield* driver.connect(lanThenRelayEntry, () => Effect.void);
            const checked = yield* driver.preflight(lanThenRelayEntry, lanRoute);
            return { lease: connected, preflight: checked };
          }).pipe(Effect.scoped, Effect.provide(driverLayer));

          expect(requestedUrls).toEqual([]);
          expect(preparedRoutes).toEqual(["RelayConnectionTarget"]);
          expect(lease.prepared.target._tag).toBe("RelayConnectionTarget");
          expect(preflight).toBe("silent");
        }),
    );

    // bottega: The last eligible route must obey the same policy as the first.
    it.effect.each([
      { transport: "cellular" as const, descriptorId: environmentId },
      { transport: "wifi" as const, descriptorId: EnvironmentId.make("other-computer") },
    ])(
      "never dials an ineligible last route or falls back to a mismatched LAN address on $transport",
      (input) =>
        Effect.gen(function* () {
          const prepared: string[] = [];
          const result = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            return yield* driver.connect(
              input.transport === "wifi" ? lanThenRelayEntry : { ...lanRoute, enabled: true },
              () => Effect.void,
            );
          }).pipe(
            Effect.scoped,
            Effect.result,
            Effect.provide(
              makeDriverLayer({
                ...input,
                routeOrder: "responsive",
                onDescriptorRequest: () => {},
                relayFailure: new ConnectionBlockedError({
                  reason: "permission",
                  hop: "relay",
                  detail: "Unavailable",
                }),
                onPrepareRoute: (tag) => prepared.push(tag),
              }),
            ),
          );
          expect(prepared).not.toContain("BearerConnectionTarget");
          expect(result._tag).toBe("Failure");
        }),
    );

    it.effect("keeps probing LAN routes when transport is Wi-Fi", () =>
      Effect.gen(function* () {
        const requestedUrls: Array<string> = [];
        const preparedRoutes: Array<string> = [];
        const driverLayer = makeDriverLayer({
          transport: "wifi",
          routeOrder: "responsive",
          onDescriptorRequest: (url) => requestedUrls.push(url),
          onPrepareRoute: (tag) => preparedRoutes.push(tag),
        });

        const preflight = yield* Effect.gen(function* () {
          const driver = yield* ConnectionDriver.ConnectionDriver;
          return yield* driver.preflight(lanThenRelayEntry, lanRoute);
        }).pipe(Effect.provide(driverLayer));

        expect(requestedUrls).toEqual([`${lanBaseUrl}.well-known/t3/environment`]);
        expect(preparedRoutes).toEqual(["BearerConnectionTarget"]);
        expect(preflight).toBe("ready");
      }),
    );

    it.effect("skips LAN checkHost probes on cellular and probes normally on Wi-Fi", () =>
      Effect.gen(function* () {
        const preparedLan = {
          environmentId,
          label: "Mac mini",
          target: lanRoute.target,
          httpBaseUrl: lanBaseUrl,
          socketUrl: "ws://192.168.1.10:3773/ws",
          httpAuthorization: null,
        } satisfies PreparedConnection;

        const cellularRequests: Array<string> = [];
        const cellularCheck = yield* Effect.gen(function* () {
          const driver = yield* ConnectionDriver.ConnectionDriver;
          return yield* driver.checkHost(preparedLan);
        }).pipe(
          Effect.provide(
            makeDriverLayer({
              transport: "cellular",
              routeOrder: "responsive",
              onDescriptorRequest: (url) => cellularRequests.push(url),
              onPrepareRoute: () => undefined,
            }),
          ),
        );
        expect(cellularCheck).toBe("silent");
        expect(cellularRequests).toEqual([]);

        const wifiRequests: Array<string> = [];
        const wifiCheck = yield* Effect.gen(function* () {
          const driver = yield* ConnectionDriver.ConnectionDriver;
          return yield* driver.checkHost(preparedLan);
        }).pipe(
          Effect.provide(
            makeDriverLayer({
              transport: "wifi",
              routeOrder: "responsive",
              onDescriptorRequest: (url) => wifiRequests.push(url),
              onPrepareRoute: () => undefined,
            }),
          ),
        );
        expect(wifiCheck).toBe("answered");
        expect(wifiRequests).toEqual([`${lanBaseUrl}.well-known/t3/environment`]);
      }),
    );

    it.effect("does not fall back to skipped LAN routes on cellular when relay refuses", () =>
      Effect.gen(function* () {
        const relayRefusal = new ConnectionBlockedError({
          reason: "authentication",
          hop: "relay",
          detail: "Relay denied.",
        });
        const requestedUrls: Array<string> = [];
        const preparedRoutes: Array<string> = [];
        const error = yield* Effect.gen(function* () {
          const driver = yield* ConnectionDriver.ConnectionDriver;
          return yield* driver.connect(lanThenRelayEntry, () => Effect.void);
        }).pipe(
          Effect.scoped,
          Effect.provide(
            makeDriverLayer({
              transport: "cellular",
              routeOrder: "responsive",
              onDescriptorRequest: (url) => requestedUrls.push(url),
              onPrepareRoute: (tag) => preparedRoutes.push(tag),
              relayFailure: relayRefusal,
            }),
          ),
          Effect.flip,
        );

        expect(error).toBe(relayRefusal);
        expect(requestedUrls).toEqual([]);
        expect(preparedRoutes).toEqual(["RelayConnectionTarget"]);
      }),
    );

    it.effect(
      "skips LAN fallback when transport moves from Wi-Fi to cellular mid-dial before relay refuses",
      () =>
        Effect.gen(function* () {
          const relayRefusal = new ConnectionBlockedError({
            reason: "authentication",
            hop: "relay",
            detail: "Relay denied.",
          });
          let currentTransport: NetworkTransport = "wifi";
          const preparedRoutes: Array<string> = [];
          const silentLanHttpClient = HttpClient.make(() =>
            Effect.suspend(() => {
              // Simulate leaving Wi-Fi for cellular while the initial LAN probe fails.
              currentTransport = "cellular";
              return Effect.fail(
                new ConnectionTransientError({ reason: "transport", detail: "LAN unreachable." }),
              ) as never;
            }),
          );
          const error = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            return yield* driver.connect(lanThenRelayEntry, () => Effect.void);
          }).pipe(
            Effect.scoped,
            Effect.provide(
              ConnectionDriver.layer.pipe(
                Layer.provide(
                  Layer.mergeAll(
                    Layer.succeed(
                      ConnectionResolver.ConnectionResolver,
                      ConnectionResolver.ConnectionResolver.of({
                        prepare: (entry) =>
                          Effect.suspend(() => {
                            preparedRoutes.push(entry.target._tag);
                            return entry.target._tag === "RelayConnectionTarget"
                              ? Effect.fail(relayRefusal)
                              : Effect.die("LAN fallback should be skipped on cellular");
                          }),
                        prepareForUpdate: () => Effect.die("unused"),
                      }),
                    ),
                    Layer.succeed(
                      RpcSession.RpcSessionFactory,
                      RpcSession.RpcSessionFactory.of({
                        connect: () => Effect.die("unused"),
                      }),
                    ),
                    Layer.succeed(
                      RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization,
                      RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization.of({
                        authorizeDpop: () => Effect.die("unused"),
                        authorizeDpopHttp: () => Effect.die("unused"),
                        renewDpopBeforeExpiry: () => Effect.void,
                        rememberCheckedDescriptor: () => Effect.void,
                        clear: () => Effect.void,
                      } as unknown as RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization["Service"]),
                    ),
                    Layer.succeed(ConnectionDriver.ConnectionRouteOrder, "responsive"),
                    Layer.succeed(HttpClient.HttpClient, silentLanHttpClient),
                    Connectivity.layer({
                      status: Effect.succeed("online"),
                      changes: Stream.empty,
                      transport: Effect.sync(() => currentTransport),
                    }),
                  ),
                ),
              ),
            ),
            Effect.flip,
          );

          expect(error).toBe(relayRefusal);
          expect(preparedRoutes).toEqual(["RelayConnectionTarget"]);
        }),
    );

    it.effect(
      "keeps a public HTTP route that borrows a LAN-paired credential usable on cellular",
      () =>
        Effect.gen(function* () {
          const publicBaseUrl = "http://mac-mini.example.com:3773/";
          const publicRoute = {
            target: new BearerConnectionTarget({
              environmentId,
              label: "Mac mini",
              connectionId: `lan-1@${publicBaseUrl.slice(0, -1)}`,
            }),
            profile: Option.some(
              new BearerConnectionProfile({
                connectionId: `lan-1@${publicBaseUrl.slice(0, -1)}`,
                environmentId,
                label: "Mac mini",
                httpBaseUrl: publicBaseUrl,
                wsBaseUrl: "ws://mac-mini.example.com:3773/ws",
                learned: true,
              }),
            ),
          };
          const lanAndPublicEntry: ConnectionCatalogEntry = {
            target: lanRoute.target,
            profile: lanRoute.profile,
            enabled: true,
            alternateRoutes: [publicRoute],
          };
          const requestedUrls: Array<string> = [];
          const preparedIds: Array<string | undefined> = [];
          const lease = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            return yield* driver.connect(lanAndPublicEntry, () => Effect.void);
          }).pipe(
            Effect.scoped,
            Effect.provide(
              makeDriverLayer({
                transport: "cellular",
                routeOrder: "responsive",
                onDescriptorRequest: (url) => requestedUrls.push(url),
                onPrepareRoute: (_tag, connectionId) => preparedIds.push(connectionId),
              }),
            ),
          );

          expect(requestedUrls).toEqual([`${publicBaseUrl}.well-known/t3/environment`]);
          expect(preparedIds).toEqual([publicRoute.target.connectionId]);
          expect(lease.prepared.target).toEqual(publicRoute.target);
        }),
    );
  });

  describe("direct-header bearer handshake diagnosis", () => {
    const environmentId = EnvironmentId.make("environment-1");
    const target = new BearerConnectionTarget({
      environmentId,
      label: "Mac mini",
      connectionId: "bearer-1",
    });
    const entry: ConnectionCatalogEntry = {
      target,
      profile: Option.none(),
      enabled: true,
      alternateRoutes: [],
    };
    const transportFailure = new ConnectionTransientError({
      reason: "transport",
      detail: "Mac mini could not establish a WebSocket connection.",
      hop: "server",
      via: "direct",
    });

    const makeDriverLayer = (input: {
      readonly socketHeaders?: Readonly<Record<string, string>>;
      readonly fetchResponse: () => Promise<Response>;
    }) => {
      const fetchCalls: Array<string> = [];
      const prepared: PreparedConnection = {
        environmentId,
        label: "Mac mini",
        httpBaseUrl: "https://host.example.test",
        socketUrl: "wss://host.example.test/ws",
        ...(input.socketHeaders ? { socketHeaders: input.socketHeaders } : {}),
        httpAuthorization: { _tag: "Bearer", token: "legacy-bearer-token" },
        target,
      };
      const layer = ConnectionDriver.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(ConnectionResolver.ConnectionResolver, {
              prepare: () => Effect.succeed(prepared),
              prepareForUpdate: () => Effect.die("unused"),
            }),
            Layer.succeed(RpcSession.RpcSessionFactory, {
              connect: () =>
                Effect.succeed({
                  ready: Effect.fail(transportFailure),
                } as unknown as RpcSession.RpcSession),
            }),
            Layer.succeed(RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization, {
              authorizeBearer: () => Effect.die("unused"),
              rememberCheckedDescriptor: () => Effect.void,
              authorizeDpop: () => Effect.die("unused"),
              authorizeDirectDpop: () => Effect.die("unused"),
              authorizeDirectDpopHttp: () => Effect.die("unused"),
              authorizeDpopHttp: () => Effect.die("unused"),
              renewDpopBeforeExpiry: () => Effect.void,
            }),
            FetchHttpClient.layer.pipe(
              Layer.provide(
                Layer.succeed(FetchHttpClient.Fetch, (url) => {
                  fetchCalls.push(String(url));
                  return input.fetchResponse();
                }),
              ),
            ),
          ),
        ),
      );
      return { layer, fetchCalls };
    };

    it.effect.each([
      { credentialFailureReason: "session_expired", expectedCause: "session_expired" },
      { credentialFailureReason: "session_revoked", expectedCause: "session_revoked" },
    ] as const)(
      "probes /api/auth/websocket-ticket/rpc on direct-header bearer handshake failure ($credentialFailureReason)",
      ({ credentialFailureReason, expectedCause }) =>
        Effect.gen(function* () {
          const { layer, fetchCalls } = makeDriverLayer({
            socketHeaders: { authorization: "Bearer legacy-bearer-token" },
            fetchResponse: () =>
              Promise.resolve(
                Response.json(
                  {
                    _tag: "EnvironmentAuthInvalidError",
                    code: "auth_invalid",
                    reason: "invalid_credential",
                    credentialFailureReason,
                    traceId: `trace-${credentialFailureReason}`,
                  },
                  { status: 401 },
                ),
              ),
          });

          const error = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            return yield* driver.connect(entry, () => Effect.void);
          }).pipe(Effect.scoped, Effect.provide(layer), Effect.flip);

          expect(error).toMatchObject({
            _tag: "ConnectionBlockedError",
            reason: "authentication",
            failureCause: expectedCause,
            hop: "server",
            via: "direct",
            traceId: `trace-${credentialFailureReason}`,
          });
          expect(fetchCalls).toEqual(["https://host.example.test/api/auth/websocket-ticket/rpc"]);
        }),
    );

    it.effect(
      "keeps the transport error when the bearer credential is still valid on the probe",
      () =>
        Effect.gen(function* () {
          const { layer, fetchCalls } = makeDriverLayer({
            socketHeaders: { authorization: "Bearer legacy-bearer-token" },
            fetchResponse: () =>
              Promise.resolve(
                Response.json({
                  ticket: "still-valid-ticket",
                  expiresAt: "2026-06-06T01:00:00.000Z",
                }),
              ),
          });

          const error = yield* Effect.gen(function* () {
            const driver = yield* ConnectionDriver.ConnectionDriver;
            return yield* driver.connect(entry, () => Effect.void);
          }).pipe(Effect.scoped, Effect.provide(layer), Effect.flip);

          expect(error).toBe(transportFailure);
          expect(fetchCalls).toEqual(["https://host.example.test/api/auth/websocket-ticket/rpc"]);
        }),
    );

    it.effect("does not probe on transport failure when socketHeaders are absent", () =>
      Effect.gen(function* () {
        const { layer, fetchCalls } = makeDriverLayer({
          fetchResponse: () => Promise.reject(new Error("unexpected probe")),
        });

        const error = yield* Effect.gen(function* () {
          const driver = yield* ConnectionDriver.ConnectionDriver;
          return yield* driver.connect(entry, () => Effect.void);
        }).pipe(Effect.scoped, Effect.provide(layer), Effect.flip);

        expect(error).toBe(transportFailure);
        expect(fetchCalls).toEqual([]);
      }),
    );
  });
});
