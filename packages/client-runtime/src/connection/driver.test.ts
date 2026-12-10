import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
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
import * as ConnectionDriver from "./driver.ts";
import {
  BearerConnectionTarget,
  ConnectionBlockedError,
  ConnectionTransientError,
  RelayConnectionTarget,
  SshConnectionTarget,
  type NetworkTransport,
  type PreparedConnection,
} from "./model.ts";
import * as ConnectionResolver from "./resolver.ts";

const sshTarget = (connectionId: string) =>
  new SshConnectionTarget({
    environmentId: EnvironmentId.make("environment-1"),
    label: "Test environment",
    connectionId,
  });

const ENTRY: ConnectionCatalogEntry = {
  target: sshTarget("ssh-first"),
  profile: Option.none(),
  enabled: true,
  alternateRoutes: [{ target: sshTarget("ssh-second"), profile: Option.none() }],
};

describe("ConnectionDriver", () => {
  it.effect("a silent route's network failure does not hide an answered route's refusal", () =>
    Effect.gen(function* () {
      const refused = new ConnectionBlockedError({
        reason: "authentication",
        hop: "server",
        detail: "Session token revoked.",
      });
      const attempted: Array<string> = [];
      const error = yield* ConnectionDriver.connectOverRoutes(
        ENTRY,
        (route) =>
          Effect.succeed<ConnectionDriver.RouteCheck>(
            route.target === ENTRY.target ? "answered" : "silent",
          ),
        (route) => {
          attempted.push(route.target.label);
          return route.target === ENTRY.target
            ? Effect.fail(refused)
            : Effect.fail(
                new ConnectionTransientError({ reason: "transport", detail: "Timed out." }),
              );
        },
      ).pipe(Effect.scoped, Effect.flip);

      // A refusal does not retry, so the silent route still gets its chance to connect.
      expect(attempted).toHaveLength(2);
      expect(error).toBe(refused);
    }),
  );

  it.effect("connects over a late-answering route without waiting for still-silent routes", () =>
    Effect.gen(function* () {
      const environment = { environmentId: EnvironmentId.make("environment-1"), label: "Host" };
      const dead = new BearerConnectionTarget({ ...environment, connectionId: "dead-tailnet" });
      const slow = new BearerConnectionTarget({ ...environment, connectionId: "slow-lan" });
      const connection = {
        prepared: { target: slow } as PreparedConnection,
        session: {} as RpcSession.RpcSession,
      };
      let deadCheckInterrupted = false;
      const attempted: Array<string> = [];

      const fiber = yield* ConnectionDriver.connectOverRoutes(
        {
          target: dead,
          profile: Option.none(),
          enabled: true,
          alternateRoutes: [{ target: slow, profile: Option.none() }],
        },
        (route) =>
          route.target === dead
            ? Effect.sleep("2500 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("silent"),
                Effect.onInterrupt(() =>
                  Effect.sync(() => {
                    deadCheckInterrupted = true;
                  }),
                ),
              )
            : Effect.sleep("600 millis").pipe(Effect.as<ConnectionDriver.RouteCheck>("answered")),
        (route) => {
          attempted.push(route.target === dead ? "dead-tailnet" : "slow-lan");
          return Effect.succeed(connection);
        },
      ).pipe(Effect.scoped, Effect.forkChild);

      yield* TestClock.adjust("600 millis");

      const exit = fiber.pollUnsafe();
      expect(exit && Exit.isSuccess(exit) ? exit.value.prepared : undefined).toBe(
        connection.prepared,
      );
      expect(attempted).toEqual(["slow-lan"]);
      expect(deadCheckInterrupted).toBe(true);
    }),
  );

  it.effect.each([
    { routeOrder: "responsive", expected: ["relay", "first-late", "second-late"] },
    { routeOrder: "saved", expected: ["first-late", "second-late"] },
  ] as const)(
    "uses $routeOrder order when preferred routes answer after the head start",
    ({ routeOrder, expected }) =>
      Effect.gen(function* () {
        const environment = { environmentId: EnvironmentId.make("environment-1"), label: "Host" };
        const firstLate = new BearerConnectionTarget({
          ...environment,
          connectionId: "first-late",
        });
        const secondLate = new BearerConnectionTarget({
          ...environment,
          connectionId: "second-late",
        });
        const stillSilent = new BearerConnectionTarget({
          ...environment,
          connectionId: "still-silent",
        });
        const relay = new RelayConnectionTarget(environment);
        const connection = {
          prepared: { target: secondLate } as PreparedConnection,
          session: {} as RpcSession.RpcSession,
        };
        const attempted: Array<string> = [];

        const fiber = yield* ConnectionDriver.connectOverRoutes(
          {
            target: firstLate,
            profile: Option.none(),
            enabled: true,
            alternateRoutes: [
              { target: secondLate, profile: Option.none() },
              { target: stillSilent, profile: Option.none() },
              { target: relay, profile: Option.none() },
            ],
          },
          (route) => {
            if (route.target === relay)
              return Effect.succeed<ConnectionDriver.RouteCheck>("unchecked");
            if (route.target === firstLate)
              return Effect.sleep("600 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("answered"),
              );
            if (route.target === secondLate)
              return Effect.sleep("550 millis").pipe(
                Effect.as<ConnectionDriver.RouteCheck>("answered"),
              );
            return Effect.sleep("2500 millis").pipe(
              Effect.as<ConnectionDriver.RouteCheck>("silent"),
            );
          },
          (route) => {
            if (route.target === relay) {
              attempted.push("relay");
              return Effect.sleep("300 millis").pipe(
                Effect.andThen(
                  Effect.fail(
                    new ConnectionTransientError({
                      reason: "transport",
                      detail: "Relay unavailable.",
                    }),
                  ),
                ),
              );
            }
            if (route.target === firstLate) {
              attempted.push("first-late");
              return Effect.fail(
                new ConnectionTransientError({
                  reason: "transport",
                  detail: "First route failed.",
                }),
              );
            }
            attempted.push("second-late");
            return Effect.succeed(connection);
          },
          routeOrder,
        ).pipe(Effect.scoped, Effect.forkChild);

        yield* TestClock.adjust("800 millis");

        const exit = fiber.pollUnsafe();
        expect(exit && Exit.isSuccess(exit) ? exit.value.prepared : undefined).toBe(
          connection.prepared,
        );
        expect(attempted).toEqual(expected);
      }),
  );

  describe("publish-only relay", () => {
    const environment = { environmentId: EnvironmentId.make("environment-1"), label: "Host" };
    const relay = {
      target: new RelayConnectionTarget(environment),
      profile: Option.none(),
      failure: new ConnectionBlockedError({
        reason: "permission",
        hop: "tunnel",
        failureCause: "tunnel_not_enabled",
        detail: "The host only publishes activity.",
      }),
    };
    const unreachable = {
      target: new BearerConnectionTarget({ ...environment, connectionId: "unreachable" }),
      profile: Option.none(),
      failure: new ConnectionTransientError({
        reason: "transport",
        detail: "The host is restarting.",
      }),
    };

    it.effect.each([
      {
        name: "keeps the refusal when relay is the only route",
        primary: relay,
        alternates: [],
        expected: relay.failure,
      },
      {
        name: "allows retries when a direct route cannot reach the host",
        primary: unreachable,
        alternates: [relay],
        expected: unreachable.failure,
      },
    ])("$name", ({ primary, alternates, expected }) =>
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
              route.target === relay.target ? "unchecked" : "silent",
            ),
          (route) => Effect.fail(routes.find(({ target }) => target === route.target)!.failure),
        ).pipe(Effect.scoped, Effect.flip);

        expect(error).toBe(expected);
      }),
    );

    it.effect("still tries a later silent direct route after the first one fails", () =>
      Effect.gen(function* () {
        const usable = new BearerConnectionTarget({ ...environment, connectionId: "usable" });
        const connection = {
          prepared: { target: usable } as PreparedConnection,
          session: {} as RpcSession.RpcSession,
        };
        const lease = yield* ConnectionDriver.connectOverRoutes(
          {
            target: unreachable.target,
            profile: Option.none(),
            enabled: true,
            alternateRoutes: [{ target: usable, profile: Option.none() }, relay],
          },
          (route) =>
            Effect.succeed<ConnectionDriver.RouteCheck>(
              route.target === relay.target ? "unchecked" : "silent",
            ),
          (route) =>
            route.target === usable
              ? Effect.succeed(connection)
              : Effect.fail(route.target === relay.target ? relay.failure : unreachable.failure),
        ).pipe(Effect.scoped);

        expect(lease.prepared).toBe(connection.prepared);
      }),
    );
  });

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
    }) => {
      const httpClient = HttpClient.make((request) =>
        Effect.sync(() => {
          input.onDescriptorRequest(request.url);
          return HttpClientResponse.fromWeb(
            request,
            new Response(
              JSON.stringify({
                environmentId,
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
