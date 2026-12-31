import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
// bottega: The link-state lock of the harness is a real one.
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpServer from "effect/http/HttpServer";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import {
  RELAY_HEALTH_REQUEST_TYP,
  RELAY_LINK_PROOF_TYP,
  RELAY_MANAGED_TUNNEL_RECOVERY_TYP,
  signRelayJwt,
  verifyRelayJwt,
} from "@t3tools/shared/relayJwt";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect's Crypto has no generateKeyPairSync.
import * as NodeCrypto from "node:crypto";
import * as NetAddress from "effect/net/NetAddress";

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as EnvironmentKeys from "./environmentKeys.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
// bottega: Connect sessions prove the revocation a syncRemoteControl-confirmed turn-off runs.
import { makeDpopKey } from "../auth/dpop.testkit.ts";
// bottega: The suite of "switch to this computer", which runs on this file's harness.
import { describeRemoteControlSwapLifecycle } from "../bottega/remoteControlSwap.lifecycle.testkit.ts";
// bottega: The suite of the account's plan, which runs on this file's harness too.
import { describeConnectPlanLifecycle } from "../bottega/connectPlan.lifecycle.testkit.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfigModule from "../config.ts";
import { writeServiceState } from "../serviceLauncher.ts";
import {
  SERVICE_LAUNCHER_PROTOCOL,
  SERVICE_STATE_FILE,
  type ServiceUpdateRecord,
} from "./serviceProtocol.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ExternalLauncher from "../process/externalLauncher.ts";
// bottega: `connect link` drops a link with a revoked mark before the start reads the relay.
import {
  CLOUD_CLI_DESIRED_LINK_SECRET,
  CLOUD_CLI_LINK_REQUESTED_SECRET,
  dropRevokedCloudLink,
} from "./CliState.ts";
import * as CliTokenManager from "./CliTokenManager.ts";
import {
  RelayEnvironmentLinkProofPayload,
  RelayManagedEndpointRecoveryProofPayload,
  RelayManagedEndpointRecoveryRegistrationRequest,
  RelayManagedEndpointRecoveryRequest,
} from "@t3tools/contracts/relay";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  CLOUD_MINT_PUBLIC_KEY,
  decodeRuntimeConfig,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "./config.ts";
import * as CloudLink from "./CloudLink.ts";
import * as ConnectReachability from "./ConnectReachability.ts";
import { consumeCloudReplayGuards } from "./CloudLink.ts";
import { managedTunnelStartupAction } from "./managedTunnelStartup.ts";
import * as ManagedEndpointRuntime from "./ManagedEndpointRuntime.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";

const idleHttpServer = HttpServer.HttpServer.of({
  address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3773),
  serve: (() => Effect.void) as HttpServer.HttpServer["Service"]["serve"],
});

const decodeManagedTunnelRecoveryRegistration = Schema.decodeUnknownEffect(
  Schema.fromJsonString(RelayManagedEndpointRecoveryRegistrationRequest),
);
const decodeManagedTunnelRecovery = Schema.decodeUnknownEffect(
  Schema.fromJsonString(RelayManagedEndpointRecoveryRequest),
);

describe("consumeCloudReplayGuards", () => {
  it.effect("reports already-created guards as replay conflicts", () =>
    Effect.gen(function* () {
      const secrets = yield* ServerSecretStore.ServerSecretStore;
      yield* secrets.create("cloud-jti", new Uint8Array());
      const consumed = yield* consumeCloudReplayGuards({
        secrets,
        names: ["cloud-jti", "cloud-nonce"],
        value: new Uint8Array(),
      });

      expect(consumed).toBe(false);
    }).pipe(
      Effect.provide(
        ServerSecretStore.layer.pipe(
          Layer.provide(
            ServerConfigModule.layerTest("/", { prefix: "t3-cloud-replay-guard-test-" }),
          ),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
        ),
      ),
    ),
  );
});

describe("releaseManagedTunnelOnShutdown", () => {
  const cliToken: CliTokenManager.PersistedToken = {
    accessToken: "cli-access-token",
    refreshToken: "cli-refresh-token",
    expiresAtEpochMs: Number.MAX_SAFE_INTEGER,
  };

  function makeMemorySecretStore(initial: Iterable<readonly [string, string]> = []) {
    const values = new Map<string, Uint8Array>(
      Array.from(initial, ([name, value]) => [name, new TextEncoder().encode(value)] as const),
    );
    const store: ServerSecretStore.ServerSecretStore["Service"] = {
      get: (name) => Effect.sync(() => Option.fromNullishOr(values.get(name))),
      set: (name, value) =>
        Effect.sync(() => {
          values.set(name, value);
        }),
      create: (name, value) =>
        Effect.sync(() => {
          values.set(name, value);
        }),
      getOrCreateRandom: (name, byteLength) =>
        Effect.sync(() => {
          const existing = values.get(name);
          if (existing !== undefined) return existing;
          const created = new Uint8Array(byteLength);
          globalThis.crypto.getRandomValues(created);
          values.set(name, created);
          return created;
        }),
      remove: (name) =>
        Effect.sync(() => {
          values.delete(name);
        }),
    };
    return { store, values };
  }

  interface ReleaseHarness {
    readonly store: ServerSecretStore.ServerSecretStore["Service"];
    readonly applyConfigCalls: Array<unknown>;
    readonly requests: Array<HttpClientRequest.HttpClientRequest>;
    readonly onRequest?: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<void>;
    // bottega: What the running connector reports; a swap is confirmed once it has a connection.
    readonly inspectConnector?: Effect.Effect<ManagedEndpointRuntime.ConnectorFacts | null>;
    // bottega: The relay of the remote control tests answers by request.
    readonly respond?: (request: HttpClientRequest.HttpClientRequest) => Response;
    readonly address?: HttpServer.HttpServer["Service"]["address"];
    readonly respondEffect?: Effect.Effect<Response>;
    // bottega: A tunnel the relay made can fail to start on the host.
    readonly connectorFailsToStart?: boolean;
    readonly forgetAwarenessLink?: Effect.Effect<void>;
  }

  const writeLauncherState = (update: ServiceUpdateRecord) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const config = yield* ServerConfigModule.ServerConfig;
      const statePath = path.join(config.baseDir, "runtime", SERVICE_STATE_FILE);
      yield* Effect.promise(() =>
        writeServiceState(statePath, {
          protocol: SERVICE_LAUNCHER_PROTOCOL,
          activeVersion: "0.0.30",
          update,
        }),
      );
    });

  const provideReleaseHarness =
    (harness: ReleaseHarness) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) => {
      const layerSecrets = Layer.effect(
        ServerSecretStore.ServerSecretStore,
        harness.store
          .set("cloud-cli-oauth-token", new TextEncoder().encode(JSON.stringify(cliToken)))
          .pipe(Effect.as(harness.store)),
      );
      const layerManagedPolicy = ManagedPolicy.layerTest();
      const layerHttpClient = Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.sync(() => {
            harness.requests.push(request);
          }).pipe(
            Effect.andThen(harness.onRequest?.(request) ?? Effect.void),
            Effect.andThen(
              harness.respondEffect ??
                Effect.sync(() =>
                  // bottega: The relay of the remote control tests answers by request.
                  (harness.respond ?? (() => Response.json({ ok: true })))(request),
                ),
            ),
            Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
          ),
        ),
      );
      const linkStateLock = Semaphore.makeUnsafe(1);
      const layerEndpointRuntime = Layer.succeed(
        ManagedEndpointRuntime.CloudManagedEndpointRuntime,
        ManagedEndpointRuntime.CloudManagedEndpointRuntime.of({
          applyConfig: (config) =>
            Effect.sync(() => {
              harness.applyConfigCalls.push(config);
              // bottega: A tunnel the relay made can fail to start on the host.
              if (config !== null && harness.connectorFailsToStart) {
                return {
                  status: "failed",
                  providerKind: "cloudflare_tunnel",
                  failure: "spawn-failed",
                  reason: "The relay client did not start.",
                } satisfies ManagedEndpointRuntime.CloudManagedEndpointRuntimeStatus;
              }
              return config === null
                ? ({
                    status: "disabled",
                  } satisfies ManagedEndpointRuntime.CloudManagedEndpointRuntimeStatus)
                : ({
                    status: "running",
                    providerKind: "cloudflare_tunnel",
                    pid: 123,
                  } satisfies ManagedEndpointRuntime.CloudManagedEndpointRuntimeStatus);
            }),
          recoveryRequests: Stream.empty,
          requestRecovery: () => Effect.void,
          restartConnector: () => Effect.succeed(false),
          tunnelConnected: Stream.empty,
          tunnelWanted: Stream.empty,
          // bottega: The harness may report a connector with a registered connection.
          inspectConnector: harness.inspectConnector ?? Effect.succeed(null),
          readinessChanged: Stream.empty,
          // bottega: One permit, as the real runtime has: code that takes the lock while it
          // holds it stops the test instead of passing.
          withLinkStateLock: linkStateLock.withPermits(1),
        }),
      );
      const layerPlatform = Layer.mergeAll(
        ServerConfigModule.layerTest("/", { prefix: "t3-http-release-test-" }).pipe(
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer)),
        ),
        ConfigProvider.layer(
          ConfigProvider.fromEnv({ env: { T3CODE_RELAY_URL: "https://relay.example.test" } }),
        ),
      );
      const layerHarnessDeps = Layer.mergeAll(
        layerPlatform,
        layerEndpointRuntime,
        layerSecrets,
        layerHttpClient,
        Layer.succeed(HttpServer.HttpServer, {
          ...idleHttpServer,
          address: harness.address ?? idleHttpServer.address,
        }),
        Layer.succeed(
          ServerEnvironment.ServerEnvironment,
          ServerEnvironment.ServerEnvironment.of({
            getEnvironmentId: Effect.succeed(EnvironmentId.make("env_123")),
            getDescriptor: Effect.succeed({
              environmentId: EnvironmentId.make("env_123"),
              label: "Test environment",
              platform: { os: "linux", arch: "x64" },
              serverVersion: "0.0.0-test",
              capabilities: { repositoryIdentity: true },
            }),
          }),
        ),
      );
      const layerCloudLink = CloudLink.layerWithAwarenessCatchUp(
        undefined,
        harness.forgetAwarenessLink,
      ).pipe(
        Layer.provide(EnvironmentKeys.layer),
        Layer.provide(layerManagedPolicy),
        Layer.provide(ServerSettings.ServerSettingsService.layerTest()),
        Layer.provide(ConnectReachability.layer),
        Layer.provide(CliTokenManager.layer),
        Layer.provide(ExternalLauncher.layer),
        Layer.provideMerge(
          EnvironmentAuth.layer.pipe(
            Layer.provideMerge(SqlitePersistence.layerMemory),
            Layer.provide(layerManagedPolicy),
            Layer.provide(ServerEnvironment.layerIdentity),
          ),
        ),
        Layer.provideMerge(layerHarnessDeps),
      );
      return effect.pipe(Effect.provide(layerCloudLink), Effect.scoped);
    };

  it.effect.each([{ direction: "ahead", skewSeconds: 600 }])(
    "signs a link proof accepted at relay time when the host clock is $direction",
    ({ skewSeconds }) => {
      const { store } = makeMemorySecretStore();
      const relayNow = 1_800_000_000;

      return Effect.gen(function* () {
        yield* TestClock.setTime((relayNow + skewSeconds) * 1_000);
        yield* Effect.gen(function* () {
          const relayIssuer = "https://relay.example.test";
          const relayKeys = yield* EnvironmentKeys.getOrCreateEnvironmentKeyPairFromSecretStore(
            makeMemorySecretStore().store,
          );
          const challenge = yield* signRelayJwt({
            privateKey: relayKeys.privateKey,
            typ: "t3-link-challenge+jwt",
            payload: {
              kind: "environment_link_challenge",
              iss: relayIssuer,
              aud: relayIssuer,
              sub: "user-123",
              jti: "challenge-jti",
              iat: relayNow,
              exp: relayNow + 300,
              notificationsEnabled: true,
              liveActivitiesEnabled: false,
              managedTunnelsEnabled: false,
            },
          });
          const link = yield* CloudLink.CloudLink;
          const proof = yield* link.linkProof({
            challenge,
            relayIssuer,
            endpoint: {
              httpBaseUrl: "http://127.0.0.1:3773",
              wsBaseUrl: "ws://127.0.0.1:3773",
              providerKind: "manual",
            },
            origin: { localHttpHost: "127.0.0.1", localHttpPort: 3773 },
          });
          const environmentKeys =
            yield* EnvironmentKeys.getOrCreateEnvironmentKeyPairFromSecretStore(store);
          yield* TestClock.setTime(relayNow * 1_000);
          const verified = yield* verifyRelayJwt(RelayEnvironmentLinkProofPayload, {
            publicKey: environmentKeys.publicKey,
            token: proof,
            typ: RELAY_LINK_PROOF_TYP,
            issuer: "t3-env:env_123",
            audience: relayIssuer,
          });

          expect(verified).toMatchObject({
            iat: relayNow,
            exp: relayNow + 300,
            challenge,
            environmentId: "env_123",
            scopes: ["agent_activity_notifications"],
            mintKeyAlgorithms: ["EdDSA", "ML-DSA-65"],
          });
        }).pipe(provideReleaseHarness({ store, applyConfigCalls: [], requests: [] }));
      });
    },
  );

  const managedLinkSecrets = [
    [CLOUD_ENDPOINT_RUNTIME_CONFIG, "runtime-config"],
    [CLOUD_ENDPOINT_CONFIRMED_ORIGIN, "confirmed-origin"],
    [RELAY_URL_SECRET, "https://relay.example.test"],
    [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
  ] as const;

  it.effect("does not recreate a link that was unlinked while startup registration retried", () => {
    const { store, values } = makeMemorySecretStore(managedLinkSecrets);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;

      values.delete(CLOUD_CLI_DESIRED_LINK_SECRET);

      expect(yield* link.reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773")).toBeNull();
      expect(requests).toEqual([]);
      expect(applyConfigCalls).toEqual([]);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("stops the connector, releases the relay tunnel, and drops the dead token", () => {
    const { store, values } = makeMemorySecretStore(managedLinkSecrets);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const released = yield* link.releaseManagedTunnelOnShutdown();

      expect(released).toBe(true);
      expect(applyConfigCalls).toEqual([null]);
      expect(requests).toHaveLength(1);
      const request = requests[0]!;
      expect(request.method).toBe("DELETE");
      expect(request.url).toBe(
        "https://relay.example.test/v1/client/environment-links/env_123/tunnel",
      );
      expect(request.headers.authorization).toBe("Bearer cli-access-token");
      expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
      expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(false);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("leaves the tunnel of a web/mobile-installed link untouched", () => {
    const { store, values } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, "runtime-config"],
      [RELAY_URL_SECRET, "https://relay.example.test"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const released = yield* link.releaseManagedTunnelOnShutdown();

      expect(released).toBe(false);
      expect(applyConfigCalls).toEqual([]);
      expect(requests).toEqual([]);
      expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("keeps the tunnel when shutdown hands off to a pending update", () => {
    const { store, values } = makeMemorySecretStore(managedLinkSecrets);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      yield* writeLauncherState({
        id: "update-1",
        fromVersion: "0.0.30",
        targetVersion: "0.0.31",
        dbPath: "/tmp/state.sqlite",
        status: "pending",
      });

      const released = yield* link.releaseManagedTunnelOnShutdown();

      expect(released).toBe(false);
      expect(applyConfigCalls).toEqual([]);
      expect(requests).toEqual([]);
      expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("registers an existing tunnel and starts the confirmed connector", () => {
    const { store, values } = makeMemorySecretStore([
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}',
      ],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_CLI_LINK_REQUESTED_SECRET, "true"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toMatchObject({
        status: "ready",
      });
      // Or that old link command would link the machine again after a later removal.
      expect(values.has(CLOUD_CLI_LINK_REQUESTED_SECRET)).toBe(false);
      expect(requests).toHaveLength(1);
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url).toBe(
        "https://relay.example.test/v1/environments/env_123/tunnel/recovery",
      );
      expect(requests[0]?.headers.authorization).toBe("Bearer environment-credential");
      const body = requests[0]?.body;
      expect(body?._tag).toBe("Uint8Array");
      if (body?._tag === "Uint8Array") {
        expect(
          yield* decodeManagedTunnelRecoveryRegistration(new TextDecoder().decode(body.body)),
        ).toMatchObject({
          cloudUserId: "user-123",
          tunnelId: "existing-tunnel",
          origin: { localHttpHost: "127.0.0.1", localHttpPort: 3773 },
        });
      }
      expect(applyConfigCalls).toHaveLength(1);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        respond: () => Response.json({ status: "ready" }),
      }),
    );
  });

  it.effect("registers and starts a managed tunnel at the bound IPv6 loopback address", () => {
    const { store } = makeMemorySecretStore();
    const config = {
      providerKind: "cloudflare_tunnel" as const,
      connectorToken: "existing-token",
      tunnelId: "existing-tunnel",
    };
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(
        yield* link.applyRelayConfig({
          relayUrl: "https://relay.example.test",
          cloudUserId: "user-123",
          environmentCredential: "environment-credential",
          cloudMintPublicKey:
            "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----",
          endpointRuntime: config,
        }),
      ).toMatchObject({ ok: true, endpointRuntimeStatus: { status: "running" } });
      expect(requests).toHaveLength(1);
      const body = requests[0]!.body;
      if (body._tag !== "Uint8Array") throw new Error("Expected a JSON recovery request");
      expect(
        yield* decodeManagedTunnelRecoveryRegistration(new TextDecoder().decode(body.body)),
      ).toMatchObject({
        origin: { localHttpHost: "[::1]", localHttpPort: 4884 },
      });
      expect(applyConfigCalls).toEqual([null, config]);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        address: NetAddress.inetAddressFromIpStringUnsafe("::1", 4884),
        respond: () => Response.json({ status: "ready" }),
      }),
    );
  });

  it.effect("marks a link the relay rejects as revoked without dropping or replacing it", () => {
    const { store, values } = makeMemorySecretStore([
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}',
      ],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
        status: "revoked",
      });
      expect((yield* link.linkState()).linkRevoked).toBe(true);

      expect(requests).toHaveLength(1);
      expect(applyConfigCalls).toEqual([]);
      expect(values.has(RELAY_ENVIRONMENT_CREDENTIAL_SECRET)).toBe(true);
      expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
      // The CLI's tunnel wish survives: a revoked link is not the user turning the tunnel off.
      expect(new TextDecoder().decode(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");

      // Startup links again on "not_linked", which only a link command may cause.
      values.set(CLOUD_CLI_LINK_REQUESTED_SECRET, new TextEncoder().encode("true"));
      expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
        status: "not_linked",
      });
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        respond: () =>
          Response.json(
            {
              _tag: "RelayAuthInvalidError",
              code: "auth_invalid",
              reason: "not_authorized",
              traceId: "trace-revoked",
            },
            { status: 401 },
          ),
      }),
    );
  });

  it.effect("keeps a newer link's revoked flag when a stale recovery succeeds", () => {
    const cfg = '{"providerKind":"cloudflare_tunnel","connectorToken":"t","tunnelId":"old"}';
    const { store, values } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, cfg],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "old-credential"],
    ]);
    const onRequest = () =>
      Effect.sync(() => {
        values.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, new TextEncoder().encode("new-credential"));
        values.set(CLOUD_LINK_REVOKED, new TextEncoder().encode("true"));
      });
    const harness = { store, applyConfigCalls: [], requests: [], onRequest };
    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const result = yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773");
      expect(result).toEqual({ status: "superseded" });
      expect(values.has(CLOUD_LINK_REVOKED)).toBe(true);
      expect(harness.applyConfigCalls).toEqual([]);
    }).pipe(
      provideReleaseHarness({ ...harness, respond: () => Response.json({ status: "ready" }) }),
    );
  });

  it.effect.each([
    {
      name: "replaces a revoked link to another account",
      revoked: true,
      startup: false,
      cloudUserId: "user-456",
    },
    {
      name: "replaces a revoked link to the same account",
      revoked: true,
      startup: false,
      cloudUserId: "user-123",
    },
    {
      name: "replaces a revoked link after a partial drop removed its user id",
      revoked: true,
      startup: false,
      cloudUserId: "user-456",
      partialDrop: true,
    },
    {
      name: "rejects switching an active link to another account",
      revoked: false,
      startup: false,
      cloudUserId: "user-456",
    },
    {
      name: "keeps a revoked link when startup links another account",
      revoked: true,
      startup: true,
      cloudUserId: "user-456",
    },
  ])("$name", ({ revoked, startup, cloudUserId, partialDrop }) => {
    const { store, values } = makeMemorySecretStore([
      [RELAY_URL_SECRET, "https://relay.example.test"],
      ...(partialDrop ? [] : [[CLOUD_LINKED_USER_ID, "user-123"] as const]),
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "old-credential"],
      ...(revoked ? [[CLOUD_LINK_REVOKED, "true"] as const] : []),
      [CLOUD_CLI_DESIRED_LINK_SECRET, startup ? "publish_only" : "managed"],
    ]);
    const cloudMintPublicKey =
      "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----";
    let awarenessLinkForgets = 0;

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect((yield* link.linkState()).linkRevoked).toBe(revoked && !partialDrop);
      const relink = Effect.gen(function* () {
        if (startup) {
          yield* link.reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773");
        } else {
          yield* link.applyRelayConfig({
            relayUrl: "https://relay.example.test",
            cloudUserId,
            environmentCredential: "fresh-credential",
            cloudMintPublicKey,
            endpointRuntime: null,
          });
        }
      });
      const result = yield* relink.pipe(
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnv({ env: { T3CODE_RELAY_URL: "https://relay.example.test" } }),
          ),
        ),
        Effect.flip,
        Effect.option,
      );
      if (revoked && !startup) {
        expect(result).toEqual(Option.none());
        expect(yield* link.linkState()).toMatchObject({
          linked: true,
          linkRevoked: false,
          cloudUserId,
        });
        expect(new TextDecoder().decode(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
          "fresh-credential",
        );
        expect(values.has(CLOUD_CLI_DESIRED_LINK_SECRET)).toBe(cloudUserId === "user-123");
        expect(awarenessLinkForgets).toBe(1);
      } else {
        expect(Option.getOrThrow(result)).toBeInstanceOf(CloudLink.CloudLinkAccountMismatchError);
        expect(yield* link.linkState()).toMatchObject({
          cloudUserId: "user-123",
          linkRevoked: revoked,
        });
        expect(values.has(CLOUD_CLI_DESIRED_LINK_SECRET)).toBe(true);
        expect(awarenessLinkForgets).toBe(0);
      }
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls: [],
        requests: [],
        forgetAwarenessLink: Effect.sync(() => {
          awarenessLinkForgets += 1;
        }),
        respond: () =>
          Response.json({
            challenge: "challenge-1",
            expiresAt: "2099-01-01T00:00:00.000Z",
            ok: true,
            cloudUserId: "user-456",
            environmentId: "env_123",
            endpoint: {
              httpBaseUrl: "http://127.0.0.1:3773",
              wsBaseUrl: "ws://127.0.0.1:3773",
              providerKind: "manual",
            },
            endpointRuntime: null,
            relayIssuer: "https://relay.example.test",
            environmentCredential: "fresh-credential",
            cloudMintPublicKey,
          }),
      }),
    );
  });

  it.effect("a relink that fails partway leaves the machine unlinked, not half replaced", () => {
    const { store, values } = makeMemorySecretStore([
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "old-credential"],
      [CLOUD_CLI_LINK_REQUESTED_SECRET, "true"],
    ]);
    let storageFails = true;
    const failingStore = ServerSecretStore.ServerSecretStore.of({
      ...store,
      set: (name, value) =>
        storageFails && name === RELAY_ENVIRONMENT_CREDENTIAL_SECRET
          ? Effect.fail(
              new ServerSecretStore.SecretStorePersistError({ resource: name, cause: "disk full" }),
            )
          : store.set(name, value),
    });
    const config = {
      relayUrl: "https://other-relay.example.test",
      cloudUserId: "user-123",
      environmentCredential: "fresh-credential",
      cloudMintPublicKey:
        "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----",
      endpointRuntime: null,
    };
    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      yield* Effect.flip(link.applyRelayConfig(config));
      expect(yield* link.linkState()).toMatchObject({ linked: false });
      // The old credential must not outlive the URL it belonged to.
      expect(values.has(RELAY_ENVIRONMENT_CREDENTIAL_SECRET)).toBe(false);
      // Nor the link command outlive the install, or a restart could undo a later removal.
      expect(values.has(CLOUD_CLI_LINK_REQUESTED_SECRET)).toBe(false);

      storageFails = false;
      yield* link.applyRelayConfig(config);
      expect(yield* link.linkState()).toMatchObject({ linked: true, relayUrl: config.relayUrl });
    }).pipe(provideReleaseHarness({ store: failingStore, applyConfigCalls: [], requests: [] }));
  });

  it.effect(
    "starts a connector with a marker for the current origin without contacting relay",
    () => {
      const configJson =
        '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}';
      const config = {
        providerKind: "cloudflare_tunnel" as const,
        connectorToken: "existing-token",
        tunnelId: "existing-tunnel",
      };
      const { store } = makeMemorySecretStore([
        [CLOUD_ENDPOINT_RUNTIME_CONFIG, configJson],
        [
          CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
          `{"config":${configJson},"origin":{"localHttpHost":"127.0.0.1","localHttpPort":3773}}`,
        ],
      ]);
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect(yield* link.startManagedTunnelIfOriginConfirmed("http://127.0.0.1:3773")).toBe(true);
        expect(applyConfigCalls).toEqual([config]);
        expect(requests).toEqual([]);
      }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
    },
  );

  it.effect.each([
    { name: "missing", marker: undefined, origin: "http://127.0.0.1:3773" },
    {
      name: "stale",
      marker:
        '{"config":{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"},"origin":{"localHttpHost":"127.0.0.1","localHttpPort":3773}}',
      origin: "http://127.0.0.1:4884",
    },
    {
      name: "moved-host",
      marker:
        '{"config":{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"},"origin":{"localHttpHost":"127.0.0.1","localHttpPort":3773}}',
      origin: "http://[::1]:3773",
    },
  ])("does not start a connector with a $name origin marker", ({ marker, origin }) => {
    const entries: Array<readonly [string, string]> = [
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}',
      ],
    ];
    if (marker !== undefined) entries.push([CLOUD_ENDPOINT_CONFIRMED_ORIGIN, marker]);
    const { store } = makeMemorySecretStore(entries);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(yield* link.startManagedTunnelIfOriginConfirmed(origin)).toBe(false);
      expect(applyConfigCalls).toEqual([]);
      expect(requests).toEqual([]);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  // regression: an unconfirmed fallback published whatever held the confirmed origin's old port
  it.effect("has no mode that starts the stored connector without a confirmed origin", () => {
    const { store } = makeMemorySecretStore([
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}',
      ],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(
        yield* link.startManagedTunnelIfOriginConfirmed(
          "http://127.0.0.1:3773",
          // @ts-expect-error the unconfirmed mode is gone; the relay's ingress could target anything
          { requireConfirmedOrigin: false },
        ),
      ).toBe(false);
      expect(applyConfigCalls).toEqual([]);
      expect(requests).toEqual([]);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("requests startup recovery for a legacy config without a recorded tunnel ID", () => {
    const { store } = makeMemorySecretStore([
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"token"}',
      ],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const registration = yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773");
      expect(registration).toEqual({
        status: "recovery_required",
        config: { providerKind: "cloudflare_tunnel", connectorToken: "token" },
      });
      expect(
        managedTunnelStartupAction({
          wantsCliLink: false,
          registration,
        }),
      ).toEqual({
        action: "request_recovery",
        config: { providerKind: "cloudflare_tunnel", connectorToken: "token" },
      });
      expect(requests).toEqual([]);
      expect(applyConfigCalls).toEqual([]);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("recovers a web-linked tunnel and clears its revoked mark", () => {
    const oldConfig =
      '{"providerKind":"cloudflare_tunnel","connectorToken":"old-token","tunnelId":"old-tunnel"}';
    const nextConfig = {
      providerKind: "cloudflare_tunnel",
      connectorToken: "new-token",
      tunnelId: "new-tunnel",
    } as const;
    const { store, values } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, oldConfig],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_LINK_REVOKED, "true"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(
        yield* link.recoverManagedTunnel("http://127.0.0.1:3773", undefined, { dnsMissing: true }),
      ).toBe(true);
      expect(requests).toHaveLength(1);
      const body = requests[0]!.body;
      if (body._tag !== "Uint8Array") return expect.fail("expected a JSON body");
      const { proof } = yield* decodeManagedTunnelRecovery(new TextDecoder().decode(body.body));
      const { publicKey } = yield* EnvironmentKeys.getOrCreateEnvironmentKeyPairFromSecretStore(
        yield* ServerSecretStore.ServerSecretStore,
      );
      // Only this signed claim makes the relay replace its stored DNS record.
      expect(
        yield* verifyRelayJwt(RelayManagedEndpointRecoveryProofPayload, {
          publicKey,
          token: proof,
          typ: RELAY_MANAGED_TUNNEL_RECOVERY_TYP,
          issuer: "t3-env:env_123",
          audience: "https://relay.example.test",
        }),
      ).toMatchObject({ action: "recover", dnsMissing: true });
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url).toBe("https://relay.example.test/v1/environments/env_123/tunnel");
      expect(requests[0]?.headers.authorization).toBe("Bearer environment-credential");
      expect(applyConfigCalls).toEqual([nextConfig]);
      expect(
        Option.getOrNull(
          decodeRuntimeConfig(new TextDecoder().decode(values.get(CLOUD_ENDPOINT_RUNTIME_CONFIG))),
        ),
      ).toEqual(nextConfig);
      expect(values.has(CLOUD_LINK_REVOKED)).toBe(false);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        respond: () =>
          Response.json({
            endpoint: {
              httpBaseUrl: "https://environment.example.test/",
              wsBaseUrl: "wss://environment.example.test/ws",
              providerKind: "cloudflare_tunnel",
            },
            endpointRuntime: nextConfig,
          }),
      }),
    );
  });

  const sentJson = (body: HttpClientRequest.HttpClientRequest["body"]) =>
    body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(body.body)) : null;

  it.effect.each([
    { name: "a restart only renews the link", secrets: [], renewOnly: true },
    {
      name: "a link command makes a new one",
      secrets: [[CLOUD_CLI_LINK_REQUESTED_SECRET, "true"] as const],
      renewOnly: undefined,
    },
  ])("startup does not undo a removal: $name", ({ secrets, renewOnly }) => {
    const { store } = makeMemorySecretStore([
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
      ...secrets,
    ]);
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];
    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const error = yield* link
        .reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773")
        .pipe(Effect.flip);
      // bottega: linkUnlessTurnedOff checks GET /v1/environments before the challenge and link POSTs.
      const linkRequest = requests.find((request) =>
        request.url.endsWith("/v1/client/environment-links"),
      );
      expect(linkRequest).toBeDefined();
      expect(sentJson(linkRequest!.body)?.renewOnly).toBe(renewOnly);
      expect(CloudLink.shouldRetryCloudLink(error)).toBe(false);
      expect((yield* link.linkState()).linkRevoked).toBe(true);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls: [],
        requests,
        respond: (request) => {
          // bottega: Answer the remote-control account check first, then challenge and link removal.
          if (request.method === "GET" && request.url.endsWith("/v1/environments")) {
            return Response.json({ environments: [] });
          }
          return request.url.endsWith("/v1/client/environment-link-challenges")
            ? Response.json({ challenge: "challenge-1", expiresAt: "2099-01-01T00:00:00.000Z" })
            : Response.json(
                {
                  _tag: "RelayEnvironmentLinkProofInvalidError",
                  code: "environment_link_proof_invalid",
                  reason: "link_removed",
                  traceId: "trace",
                },
                { status: 400 },
              );
        },
      }),
    );
  });

  it.effect("ignores recovery requests for a tunnel that has already been replaced", () => {
    const { store } = makeMemorySecretStore([
      [
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        '{"providerKind":"cloudflare_tunnel","connectorToken":"current-token","tunnelId":"current-tunnel"}',
      ],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      expect(
        yield* link.recoverManagedTunnel("http://127.0.0.1:3773", {
          providerKind: "cloudflare_tunnel",
          connectorToken: "old-token",
          tunnelId: "old-tunnel",
        }),
      ).toBe(false);
      expect(requests).toEqual([]);
      expect(applyConfigCalls).toEqual([]);
    }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests }));
  });

  it.effect("reports a recovery relay request only once it contacts the relay", () => {
    const first = {
      providerKind: "cloudflare_tunnel",
      connectorToken: "first-token",
      tunnelId: "first-tunnel",
    } as const;
    const relinked = {
      providerKind: "cloudflare_tunnel",
      connectorToken: "relinked-token",
      tunnelId: "relinked-tunnel",
    } as const;
    const { store, values } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, JSON.stringify(first)],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      let relayRequests = 0;
      const onRelayRequest = Effect.sync(() => {
        relayRequests += 1;
      });
      const recover = (config: typeof first | typeof relinked) =>
        link.recoverManagedTunnel("http://127.0.0.1:3773", config, { onRelayRequest });

      expect(yield* recover(relinked)).toBe(false);
      expect(relayRequests).toBe(0);
      expect(requests).toHaveLength(0);

      expect(yield* recover(first)).toBe(false);
      expect(relayRequests).toBe(1);
      expect(requests).toHaveLength(1);
      expect(applyConfigCalls).toEqual([]);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        onRequest: () =>
          Effect.sync(() => {
            values.set(
              CLOUD_ENDPOINT_RUNTIME_CONFIG,
              new TextEncoder().encode(JSON.stringify(relinked)),
            );
          }),
        respond: () =>
          Response.json({
            endpoint: {
              httpBaseUrl: "https://environment.example.test/",
              wsBaseUrl: "wss://environment.example.test/ws",
              providerKind: "cloudflare_tunnel",
            },
            endpointRuntime: {
              providerKind: "cloudflare_tunnel",
              connectorToken: "recovered-token",
              tunnelId: "recovered-tunnel",
            },
          }),
      }),
    );
  });

  it.effect.each([
    {
      status: 401,
      body: {
        _tag: "RelayAuthInvalidError",
        code: "auth_invalid",
        reason: "invalid_bearer",
        traceId: "trace-revoked",
      },
      rejection: "unauthorized",
    },
  ])("preserves a permanent $status relay recovery failure", ({ status, body, rejection }) => {
    const { store } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, "old-config"],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const error = yield* Effect.flip(link.recoverManagedTunnel("http://127.0.0.1:3773"));

      expect(error).toMatchObject({ _tag: "RelayRequestError", rejection });
      expect(CloudLink.shouldRetryCloudLink(error)).toBe(false);
      expect(requests).toHaveLength(1);
      expect(applyConfigCalls).toEqual([]);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        respond: () => Response.json(body, { status }),
      }),
    );
  });

  it.effect("retries a relay link proof rejected as expired", () => {
    const { store } = makeMemorySecretStore([
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, "old-config"],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
    ]);
    const applyConfigCalls: Array<unknown> = [];
    const requests: Array<HttpClientRequest.HttpClientRequest> = [];

    return Effect.gen(function* () {
      const link = yield* CloudLink.CloudLink;
      const error = yield* Effect.flip(link.recoverManagedTunnel("http://127.0.0.1:3773"));

      expect(error).toMatchObject({ _tag: "RelayRequestError", rejection: "unavailable" });
      expect(error.message).toContain("Trace ID: trace-expired");
      expect(CloudLink.shouldRetryCloudLink(error)).toBe(true);
    }).pipe(
      provideReleaseHarness({
        store,
        applyConfigCalls,
        requests,
        respond: () =>
          Response.json(
            {
              _tag: "RelayEnvironmentLinkProofExpiredError",
              code: "environment_link_proof_expired",
              traceId: "trace-expired",
            },
            { status: 401 },
          ),
      }),
    );
  });

  // bottega: Another device of the account turned this computer's remote control off.
  describe("remote control turned off elsewhere", () => {
    const remoteControlOffResponse = () =>
      Response.json(
        { _tag: "RelayRemoteControlOffError", code: "remote_control_off", traceId: "trace-off" },
        { status: 409 },
      );
    const openComputerSecrets = (entries: Iterable<readonly [string, string]> = []) =>
      makeMemorySecretStore([
        [
          CLOUD_ENDPOINT_RUNTIME_CONFIG,
          '{"providerKind":"cloudflare_tunnel","connectorToken":"existing-token","tunnelId":"existing-tunnel"}',
        ],
        [RELAY_URL_SECRET, "https://relay.example.test"],
        [CLOUD_LINKED_USER_ID, "user-123"],
        [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
        [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
        ...entries,
      ]);
    const text = (bytes: Uint8Array | undefined) =>
      bytes === undefined ? undefined : new TextDecoder().decode(bytes);

    it.effect(
      "register: closes the computer, keeps the link, and never asks the relay again",
      () => {
        const { store, values } = openComputerSecrets();
        const applyConfigCalls: Array<unknown> = [];
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
            status: "not_linked",
          });

          // Still a member of the account; only the tunnel and remote access are gone.
          const state = yield* link.linkState();
          expect(state.linked).toBe(true);
          expect(state.linkRevoked).toBe(false);
          expect(state.managedTunnelActive).toBe(false);
          expect(state.cloudUserId).toBe("user-123");
          expect(applyConfigCalls).toEqual([null]);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
          expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(false);
          expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
            "environment-credential",
          );
          expect(values.has(CLOUD_LINK_REVOKED)).toBe(false);
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");

          // Two more registrations read the local state and make no relay request.
          for (let attempt = 0; attempt < 2; attempt++) {
            expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
              status: "not_linked",
            });
          }
          expect(requests).toHaveLength(1);
        }).pipe(
          provideReleaseHarness({
            store,
            applyConfigCalls,
            requests,
            respond: remoteControlOffResponse,
          }),
        );
      },
    );

    it.effect("a confirmed turn-off clears a stale revoked mark", () => {
      const { store, values } = openComputerSecrets([[CLOUD_LINK_REVOKED, "true"]]);
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect((yield* link.linkState()).linkRevoked).toBe(true);
        expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
          status: "not_linked",
        });
        // The relay just confirmed the link is valid, so the stale mark is gone.
        expect(values.has(CLOUD_LINK_REVOKED)).toBe(false);
        expect((yield* link.linkState()).linkRevoked).toBe(false);
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          respond: remoteControlOffResponse,
        }),
      );
    });

    it.effect("a desktop-linked computer has no CLI wish to rewrite", () => {
      const { store, values } = openComputerSecrets();
      values.delete(CLOUD_CLI_DESIRED_LINK_SECRET);
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
          status: "not_linked",
        });
        expect(values.has(CLOUD_CLI_DESIRED_LINK_SECRET)).toBe(false);
        expect((yield* link.linkState()).linked).toBe(true);
        expect(
          managedTunnelStartupAction({
            wantsCliLink: false,
            registration: yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773"),
          }),
        ).toEqual({ action: "none" });
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          respond: remoteControlOffResponse,
        }),
      );
    });

    it.effect("an answer about an older credential leaves a newer link alone", () => {
      const { store, values } = openComputerSecrets();
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect(yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773")).toEqual({
          status: "superseded",
        });
        expect(applyConfigCalls).toEqual([]);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
        expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          // Remote control is turned back on while the answer about the old credential is in flight.
          onRequest: () =>
            store
              .set(
                RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
                new TextEncoder().encode("newer-credential"),
              )
              .pipe(Effect.orDie),
          respond: remoteControlOffResponse,
        }),
      );
    });

    it.effect("recover: confirms the turn-off and ends the recovery after one request", () => {
      const { store, values } = openComputerSecrets();
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect(yield* link.recoverManagedTunnel("http://127.0.0.1:3773")).toBe(false);

        // Confirmed locally: the connector stopped and the runtime config is gone.
        expect(applyConfigCalls).toEqual([null]);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
        expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
          "environment-credential",
        );
        expect((yield* link.linkState()).linked).toBe(true);
        // The rejection is permanent, so the recovery runner has nothing to retry.
        expect(requests).toHaveLength(1);
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          respond: remoteControlOffResponse,
        }),
      );
    });

    it.effect(
      "syncRemoteControl: a remote_control_off answer closes the computer and revokes Connect access",
      () => {
        const { store } = openComputerSecrets();
        const applyConfigCalls: Array<unknown> = [];
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        const phone = makeDpopKey();

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;

          // A phone using this computer while remote control is still on.
          const issued = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: phone.thumbprint,
            requireApproval: false,
          });
          const phoneSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            issued.credential,
            undefined,
            { deviceType: "mobile", os: "iOS", label: "Jimmy's iPhone" },
            { proofKeyThumbprint: phone.thumbprint },
          );
          expect((yield* sessions.verify(phoneSession.access_token)).subject).toBe("cloud-connect");

          const state = yield* link.syncRemoteControl();
          expect(state.linked).toBe(true);
          expect(state.managedTunnelActive).toBe(false);
          expect(requests).toHaveLength(1);

          // Connect access died with the confirmation; device trust is untouched.
          const verified = yield* sessions.verify(phoneSession.access_token).pipe(Effect.flip);
          expect(verified._tag).toBe("SessionTokenRevokedError");
          expect(yield* serverAuth.listConnectDevices()).toHaveLength(1);
        }).pipe(
          provideReleaseHarness({
            store,
            applyConfigCalls,
            requests,
            respond: remoteControlOffResponse,
          }),
        );
      },
    );

    it.effect("syncRemoteControl: a ready answer changes nothing and revokes nothing", () => {
      const { store, values } = openComputerSecrets();
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const phone = makeDpopKey();

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;

        const issued = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: phone.thumbprint,
          requireApproval: false,
        });
        const phoneSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
          issued.credential,
          undefined,
          { deviceType: "mobile", os: "iOS", label: "Jimmy's iPhone" },
          { proofKeyThumbprint: phone.thumbprint },
        );

        const state = yield* link.syncRemoteControl();
        expect(state.linked).toBe(true);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
        expect(requests).toHaveLength(1);
        expect((yield* sessions.verify(phoneSession.access_token)).subject).toBe("cloud-connect");
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls: [],
          requests,
          respond: () => Response.json({ status: "ready" }),
        }),
      );
    });

    it.effect("syncRemoteControl: already off locally makes no relay request", () => {
      const { store, values } = openComputerSecrets();
      values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        const state = yield* link.syncRemoteControl();
        expect(state.linked).toBe(true);
        expect(state.managedTunnelActive).toBe(false);
        expect(requests).toHaveLength(0);
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls: [],
          requests,
          respond: remoteControlOffResponse,
        }),
      );
    });

    it.effect(
      "syncRemoteControl: resumes a revocation the interrupted turn-off left behind",
      () => {
        const { store, values } = openComputerSecrets();
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        const phone = makeDpopKey();

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;

          // A phone session and a peer-link session from while remote control was still on.
          const issued = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: phone.thumbprint,
            requireApproval: false,
          });
          const phoneSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            issued.credential,
            undefined,
            { deviceType: "mobile", os: "iOS", label: "Jimmy's iPhone" },
            { proofKeyThumbprint: phone.thumbprint },
          );
          const peerLink = yield* serverAuth.issueMcpClientSession({
            label: "peer computer",
            access: "read-only",
            peerLink: true,
            client: { deviceType: "bot" },
          });

          // The state a failed revocation leaves: the runtime config is already gone,
          // but both sessions are still alive.
          values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
          expect((yield* sessions.verify(phoneSession.access_token)).subject).toBe("cloud-connect");

          const state = yield* link.syncRemoteControl();
          expect(state.linked).toBe(true);
          expect(requests).toHaveLength(0);

          const phoneVerify = yield* sessions.verify(phoneSession.access_token).pipe(Effect.flip);
          expect(phoneVerify._tag).toBe("SessionTokenRevokedError");
          const peerVerify = yield* sessions.verify(peerLink.token).pipe(Effect.flip);
          expect(peerVerify._tag).toBe("SessionTokenRevokedError");
        }).pipe(
          provideReleaseHarness({
            store,
            applyConfigCalls: [],
            requests,
            respond: remoteControlOffResponse,
          }),
        );
      },
    );

    // What the relay holds for this computer, and what it answers when the host links again.
    const cloudMintPublicKey =
      "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----";
    const newTunnel = {
      providerKind: "cloudflare_tunnel",
      connectorToken: "new-token",
      tunnelId: "new-tunnel",
    } as const;
    const makeRelay = (options?: { readonly tunnelLimitReached?: boolean }) => {
      const relay = { remoteControl: "on" as "on" | "off", listsComputer: true };
      const asksForTunnel = (request: HttpClientRequest.HttpClientRequest) =>
        request.body._tag === "Uint8Array" &&
        (
          JSON.parse(new TextDecoder().decode(request.body.body)) as {
            readonly managedTunnelsEnabled?: boolean;
          }
        ).managedTunnelsEnabled === true;
      const respond = (request: HttpClientRequest.HttpClientRequest) => {
        if (request.method === "GET" && request.url.endsWith("/v1/environments")) {
          if (!relay.listsComputer) return Response.json({ environments: [] });
          return Response.json({
            environments: [
              {
                environmentId: "env_123",
                label: "Test environment",
                endpoint: {
                  httpBaseUrl: "https://env-123.example.test",
                  wsBaseUrl: "wss://env-123.example.test",
                  providerKind: relay.remoteControl === "on" ? "cloudflare_tunnel" : "manual",
                },
                linkedAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          });
        }
        if (request.url.endsWith("/v1/client/environment-link-challenges")) {
          return Response.json({ challenge: "challenge-1", expiresAt: "2099-01-01T00:00:00.000Z" });
        }
        if (request.url.endsWith("/v1/client/environment-links")) {
          if (options?.tunnelLimitReached) {
            return Response.json(
              {
                _tag: "RelayEnvironmentLinkLimitExceededError",
                code: "environment_link_limit_exceeded",
                maxTunnels: 3,
                traceId: "trace-limit",
              },
              { status: 403 },
            );
          }
          const withTunnel = asksForTunnel(request);
          relay.remoteControl = withTunnel ? "on" : "off";
          relay.listsComputer = true;
          return Response.json({
            ok: true,
            cloudUserId: "user-123",
            environmentId: "env_123",
            endpoint: {
              httpBaseUrl: "https://env-123.example.test",
              wsBaseUrl: "wss://env-123.example.test",
              providerKind: withTunnel ? "cloudflare_tunnel" : "manual",
            },
            endpointRuntime: withTunnel ? newTunnel : null,
            relayIssuer: "https://relay.example.test",
            environmentCredential: "fresh-credential",
            cloudMintPublicKey,
          });
        }
        if (request.url.endsWith("/tunnel/recovery")) return Response.json({ status: "ready" });
        return Response.json({ ok: true });
      };
      return { relay, respond };
    };
    const linkRequests = (requests: ReadonlyArray<HttpClientRequest.HttpClientRequest>) =>
      requests.filter((request) => request.url.includes("/v1/client/environment-link"));

    // regression: a clean shutdown keeps the "managed" wish and drops the runtime config, so the
    // next start linked again without asking and undid a turn-off made on another device.
    it.effect.each([
      {
        name: "turned off elsewhere while it was shut down: it stays off",
        turnedOffWhileDown: true,
        linkCommand: null,
        expected: "publish_only",
      },
      {
        name: "still on at the relay: it links again",
        turnedOffWhileDown: false,
        linkCommand: null,
        expected: "managed",
      },
      {
        name: "`connect link` ran while it was shut down, then it was turned off elsewhere: it stays off",
        turnedOffWhileDown: true,
        linkCommand: "before the turn-off",
        expected: "publish_only",
      },
      {
        name: "turned off elsewhere, then `connect link` ran while it was shut down: it stays off",
        turnedOffWhileDown: true,
        linkCommand: "after the turn-off",
        expected: "publish_only",
      },
    ] as const)(
      "start after a clean shutdown, $name",
      ({ turnedOffWhileDown, linkCommand, expected }) => {
        const { store, values } = openComputerSecrets([
          [CLOUD_ENDPOINT_CONFIRMED_ORIGIN, "confirmed-origin"],
        ]);
        const applyConfigCalls: Array<unknown> = [];
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        const { relay, respond } = makeRelay();
        // All that `connect link` and `bottega connect` store on a stopped computer.
        const storeManagedWish = store
          .set(CLOUD_CLI_DESIRED_LINK_SECRET, new TextEncoder().encode("managed"))
          .pipe(Effect.orDie);

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;

          expect(yield* link.releaseManagedTunnelOnShutdown()).toBe(true);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");

          if (linkCommand === "before the turn-off") yield* storeManagedWish;
          if (turnedOffWhileDown) relay.remoteControl = "off";
          if (linkCommand === "after the turn-off") yield* storeManagedWish;
          applyConfigCalls.length = 0;
          requests.length = 0;

          // The start-up sequence of server.ts: registration finds no tunnel, so it links.
          const registration = yield* link.registerManagedTunnelRecovery("http://127.0.0.1:3773");
          expect(managedTunnelStartupAction({ wantsCliLink: true, registration })).toEqual({
            action: "reconcile_link",
          });
          expect(yield* link.reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773")).toBe(
            expected,
          );

          const state = yield* link.linkState();
          expect(state.linked).toBe(true);
          expect(state.cloudUserId).toBe("user-123");
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe(expected);
          if (expected === "publish_only") {
            // Nothing was provisioned, and the account and its credential are kept.
            expect(linkRequests(requests)).toEqual([]);
            expect(applyConfigCalls.filter((config) => config !== null)).toEqual([]);
            expect(state.managedTunnelActive).toBe(false);
            expect(state.linkRevoked).toBe(false);
            expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
              "environment-credential",
            );
          } else {
            expect(linkRequests(requests)).toHaveLength(2);
            expect(applyConfigCalls).toContainEqual(newTunnel);
            expect(state.managedTunnelActive).toBe(true);
          }
        }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests, respond }));
      },
    );

    it.effect("a computer the account does not list links at start", () => {
      const { store, values } = makeMemorySecretStore([
        [RELAY_URL_SECRET, "https://relay.example.test"],
        [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
      ]);
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const { relay, respond } = makeRelay();
      relay.listsComputer = false;

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        expect(yield* link.reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773")).toBe(
          "managed",
        );
        expect(linkRequests(requests)).toHaveLength(2);
        expect(text(values.get(CLOUD_LINKED_USER_ID))).toBe("user-123");
        expect(applyConfigCalls).toContainEqual(newTunnel);
      }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests, respond }));
    });

    // regression: `connect link` drops a link that carries a revoked mark, and a start that
    // judged membership by the stored link then provisioned for a computer the relay holds as off.
    it.effect(
      "start after `connect link` dropped a link with a stale revoked mark: the listing still keeps it off",
      () => {
        const { store, values } = openComputerSecrets([[CLOUD_LINK_REVOKED, "true"]]);
        values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
        const applyConfigCalls: Array<unknown> = [];
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        const { relay, respond } = makeRelay();
        relay.remoteControl = "off";

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          // What `connect link` does on a stopped computer after it stored the wish.
          expect(
            yield* dropRevokedCloudLink.pipe(
              Effect.provideService(ServerSecretStore.ServerSecretStore, store),
            ),
          ).toBe(true);
          expect(values.has(CLOUD_LINKED_USER_ID)).toBe(false);

          expect(yield* link.reconcileDesiredLinkIfStillDesired("http://127.0.0.1:3773")).toBe(
            "publish_only",
          );

          // No tunnel, and the computer is a member again through a link without one.
          expect(applyConfigCalls.filter((config) => config !== null)).toEqual([]);
          expect(relay.remoteControl).toBe("off");
          const state = yield* link.linkState();
          expect(state.linked).toBe(true);
          expect(state.managedTunnelActive).toBe(false);
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");
        }).pipe(provideReleaseHarness({ store, applyConfigCalls, requests, respond }));
      },
    );

    it.effect.each([
      { name: "links now and stores the wish", expected: { status: "on" } },
      {
        name: "answers the account's limit, provisions nothing and leaves the wish",
        tunnelLimitReached: true,
        expected: { status: "tunnel_limit", limit: 3 },
      },
      {
        // The relay made the link, so it is on for the account and the wish says so.
        name: "answers that the tunnel did not start, and keeps the link the relay made",
        connectorFailsToStart: true,
        expected: { status: "connector_not_started" },
      },
    ] as const)("turnOnRemoteControl: an off member $name", ({ expected, ...row }) => {
      // An off member: linked, credential kept, no tunnel, and the wish the turn-off left.
      const { store, values } = openComputerSecrets();
      values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
      values.set(CLOUD_CLI_DESIRED_LINK_SECRET, new TextEncoder().encode("publish_only"));
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const { relay, respond } = makeRelay({
        tunnelLimitReached: "tunnelLimitReached" in row,
      });
      relay.remoteControl = "off";

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;

        expect(yield* link.turnOnRemoteControl()).toEqual(expected);
        const linkedAtRelay = expected.status !== "tunnel_limit";
        expect(relay.remoteControl).toBe(linkedAtRelay ? "on" : "off");
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(linkedAtRelay);
        expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe(
          linkedAtRelay ? "managed" : "publish_only",
        );
        if (expected.status === "tunnel_limit") {
          expect(applyConfigCalls.filter((config) => config !== null)).toEqual([]);
          expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
            "environment-credential",
          );
        }
        if (expected.status === "on") {
          expect((yield* link.linkState()).managedTunnelActive).toBe(true);
          // On already: a second request links nothing.
          requests.length = 0;
          expect(yield* link.turnOnRemoteControl()).toEqual({ status: "on" });
          expect(linkRequests(requests)).toEqual([]);
        }
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          respond,
          connectorFailsToStart: "connectorFailsToStart" in row,
        }),
      );
    });

    it.effect(
      "a check-state proof is answered and starts one registration; a status proof starts none; both scopes are rejected",
      () => {
        const cloudMintKeys = NodeCrypto.generateKeyPairSync("ed25519", {
          privateKeyEncoding: { format: "pem", type: "pkcs8" },
          publicKeyEncoding: { format: "pem", type: "spki" },
        });
        const { store } = openComputerSecrets([[CLOUD_MINT_PUBLIC_KEY, cloudMintKeys.publicKey]]);
        const applyConfigCalls: Array<unknown> = [];
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        const signHealthProof = (input: {
          readonly jti: string;
          readonly nonce: string;
          readonly scope: ReadonlyArray<string>;
        }) =>
          signRelayJwt({
            privateKey: cloudMintKeys.privateKey,
            typ: RELAY_HEALTH_REQUEST_TYP,
            payload: {
              iss: "https://relay.example.test",
              aud: "t3-env:env_123",
              sub: "user-123",
              jti: input.jti,
              iat: 0,
              exp: 60,
              environmentId: "env_123",
              nonce: input.nonce,
              scope: input.scope,
            },
          }).pipe(Effect.provide(NodePlatformCrypto.layerSignature));

        const recoveryRequested = Deferred.makeUnsafe<void>();

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;

          const checkState = yield* signHealthProof({
            jti: "health-check-state-jti",
            nonce: "health-check-state-nonce",
            scope: ["environment:check-state"],
          });
          const response = yield* link.answerHealthRequest({ proof: checkState });
          expect(response.status).toBe("online");

          // The background check registers recovery exactly once.
          yield* Deferred.await(recoveryRequested);
          expect(
            requests.filter((request) => request.url.includes("/tunnel/recovery")),
          ).toHaveLength(1);

          // A status proof never starts a registration.
          const statusProof = yield* signHealthProof({
            jti: "health-status-jti",
            nonce: "health-status-nonce",
            scope: ["environment:status"],
          });
          const statusResponse = yield* link.answerHealthRequest({ proof: statusProof });
          expect(statusResponse.status).toBe("online");
          yield* Effect.yieldNow;
          expect(
            requests.filter((request) => request.url.includes("/tunnel/recovery")),
          ).toHaveLength(1);

          // A proof carrying both scopes is not a question the relay asks.
          const bothScopes = yield* signHealthProof({
            jti: "health-both-jti",
            nonce: "health-both-nonce",
            scope: ["environment:status", "environment:check-state"],
          });
          const rejected = yield* link.answerHealthRequest({ proof: bothScopes }).pipe(Effect.flip);
          expect(rejected._tag).toBe("CloudLinkProofRejectedError");
        }).pipe(
          provideReleaseHarness({
            store,
            applyConfigCalls,
            requests,
            onRequest: (request) =>
              request.url.includes("/tunnel/recovery")
                ? Deferred.complete(recoveryRequested, Effect.void).pipe(Effect.asVoid)
                : Effect.void,
            respond: () => Response.json({ status: "ready" }),
          }),
        );
      },
    );
  });

  // bottega: A link that switches remote control to this computer confirms it with the relay.
  describeRemoteControlSwapLifecycle({ makeMemorySecretStore, provideReleaseHarness });
  // bottega: A plan that ends pauses this computer, and a payment brings it back.
  describeConnectPlanLifecycle({ makeMemorySecretStore, provideReleaseHarness });
});
