/**
 * [INPUT]: The harness of CloudLink.lifecycle.test.ts (the real CloudLink service over an in-memory secret store, a fake relay and a fake connector) and the swap secret.
 * [OUTPUT]: describeRemoteControlSwapLifecycle: the suite that file runs for "switch to this computer".
 * [POS]: Proves through the link service that a swap is stored with its link, is confirmed only when this computer answers through its tunnel, survives a restart, ends with its link, and turns this computer off when the relay refuses it. remoteControlSwap.test.ts covers the retry.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as CloudLink from "../cloud/CloudLink.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import type * as ManagedEndpointRuntime from "../cloud/ManagedEndpointRuntime.ts";
import { CLOUD_REMOTE_CONTROL_SWAP_SECRET } from "./remoteControlSwap.ts";

type Secrets = ServerSecretStore.ServerSecretStore["Service"];

/** What the suite uses of the lifecycle harness. */
interface LifecycleHarness<HarnessError> {
  readonly makeMemorySecretStore: (initial?: Iterable<readonly [string, string]>) => {
    readonly store: Secrets;
    readonly values: Map<string, Uint8Array>;
  };
  readonly provideReleaseHarness: (harness: {
    readonly store: Secrets;
    readonly applyConfigCalls: Array<unknown>;
    readonly requests: Array<HttpClientRequest.HttpClientRequest>;
    readonly inspectConnector?: Effect.Effect<ManagedEndpointRuntime.ConnectorFacts | null>;
    readonly respond?: () => Response;
  }) => <A, E>(
    effect: Effect.Effect<A, E, CloudLink.CloudLink | Scope.Scope>,
  ) => Effect.Effect<A, E | HarnessError>;
}

const SWAP_ID = "rcs_0123456789abcdefghij";
const RELAY = "https://relay.example.test";
const tunnel = {
  providerKind: "cloudflare_tunnel" as const,
  connectorToken: "swap-token",
  tunnelId: "swap-tunnel",
};
const relayConfig = {
  relayUrl: RELAY,
  cloudUserId: "user-123",
  environmentCredential: "environment-credential",
  cloudMintPublicKey:
    "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----",
  endpointRuntime: tunnel,
  remoteControlSwapId: SWAP_ID,
};
/** The link of a computer whose server restarted before the swap was confirmed. */
const linkedSecrets = [
  [CLOUD_ENDPOINT_RUNTIME_CONFIG, JSON.stringify(tunnel)],
  [RELAY_URL_SECRET, RELAY],
  [CLOUD_LINKED_USER_ID, "user-123"],
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
  [CLOUD_REMOTE_CONTROL_SWAP_SECRET, SWAP_ID],
] as const;
/** A connector with a registered connection for the tunnel's public address. */
const connected: ManagedEndpointRuntime.ConnectorFacts = {
  pid: 123,
  readyConnections: 1,
  hostname: "swap.tunnels.example.test",
  origin: null,
  protocol: "quic",
  connectedOrConfiguredAt: Effect.succeed(0),
  tunnelChanged: Effect.succeed(false),
};
const PUBLIC_ADDRESS = `https://${connected.hostname}/.well-known/t3/environment`;
const isConfirm = (request: HttpClientRequest.HttpClientRequest) =>
  request.url === `${RELAY}/v1/environments/env_123/remote-control-swap`;
const jsonBody = (request: HttpClientRequest.HttpClientRequest): unknown =>
  request.body._tag === "Uint8Array"
    ? JSON.parse(new TextDecoder().decode(request.body.body))
    : undefined;
const confirmation = { cloudUserId: "user-123", requestId: SWAP_ID };
const text = (bytes: Uint8Array | undefined) =>
  bytes === undefined ? undefined : new TextDecoder().decode(bytes);

export function describeRemoteControlSwapLifecycle<HarnessError>(
  harness: LifecycleHarness<HarnessError>,
) {
  const { makeMemorySecretStore, provideReleaseHarness } = harness;

  /** A secret store that says when `secret` is removed: the milestone a swap ends on. */
  const secretsUntilRemoved = (
    secret: string,
    initial: Iterable<readonly [string, string]> = [],
  ) => {
    const { store, values } = makeMemorySecretStore(initial);
    const removed = Deferred.makeUnsafe<void>();
    const watched: Secrets = {
      ...store,
      remove: (name) =>
        store
          .remove(name)
          .pipe(
            Effect.tap(() =>
              name === secret ? Deferred.succeed(removed, undefined) : Effect.void,
            ),
          ),
    };
    return { store: watched, values, removed };
  };

  /** The relay accepts the confirmation, and every other request finds what it asks for. */
  const relayConfirms = (requests: ReadonlyArray<HttpClientRequest.HttpClientRequest>) => () => {
    const request = requests.at(-1);
    return Response.json(
      request !== undefined && isConfirm(request) ? { ok: true } : { status: "ready" },
    );
  };

  describe("remote control switched to this computer", () => {
    it.effect(
      "confirms with the relay only after the public address answers through the tunnel",
      () => {
        const { store, values, removed } = secretsUntilRemoved(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
        const requests: Array<HttpClientRequest.HttpClientRequest> = [];
        let connector: ManagedEndpointRuntime.ConnectorFacts | null = null;
        let addressAnswers = false;

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          yield* link.applyRelayConfig(relayConfig);
          expect(text(values.get(CLOUD_REMOTE_CONTROL_SWAP_SECRET))).toBe(SWAP_ID);

          // The connector runs without a connection: the server asks it again and waits.
          yield* TestClock.adjust("5 seconds");
          expect(requests.filter(isConfirm)).toHaveLength(0);

          // The connection is registered, but a request to the address gets Cloudflare's
          // "origin unreachable" answer. That is not a computer other devices can use.
          connector = connected;
          yield* TestClock.adjust("5 seconds");
          expect(requests.some((request) => request.url === PUBLIC_ADDRESS)).toBe(true);
          expect(requests.filter(isConfirm)).toHaveLength(0);

          addressAnswers = true;
          yield* TestClock.adjust("5 seconds");
          yield* Deferred.await(removed);
          const confirmations = requests.filter(isConfirm);
          expect(confirmations.map(jsonBody)).toEqual([confirmation]);
          expect(confirmations[0]?.headers.authorization).toBe("Bearer environment-credential");
          // Confirmed: the id is forgotten and the tunnel stays.
          expect(values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
        }).pipe(
          provideReleaseHarness({
            store,
            applyConfigCalls: [],
            requests,
            inspectConnector: Effect.sync(() => connector),
            respond: () => {
              const request = requests.at(-1);
              if (request?.url === PUBLIC_ADDRESS && !addressAnswers) {
                return new Response("bad gateway", { status: 502 });
              }
              return relayConfirms(requests)();
            },
          }),
        );
      },
    );

    it.effect("a server that restarted between the link and the confirmation confirms", () => {
      const { store, values, removed } = secretsUntilRemoved(
        CLOUD_REMOTE_CONTROL_SWAP_SECRET,
        linkedSecrets,
      );
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];

      return Effect.gen(function* () {
        // Nothing is asked of the service: it finds the stored id when it starts.
        yield* CloudLink.CloudLink;
        yield* Deferred.await(removed);

        expect(requests.filter(isConfirm).map(jsonBody)).toEqual([confirmation]);
        expect(values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls: [],
          requests,
          inspectConnector: Effect.succeed(connected),
          respond: relayConfirms(requests),
        }),
      );
    });

    it.effect("the swap is stored with its link, and ends with it", () => {
      const { store, values } = makeMemorySecretStore();
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      let connector: ManagedEndpointRuntime.ConnectorFacts | null = null;
      // What a server finds when it stops right after a link's tunnel config was written: an
      // earlier link's completion marker is still there, so the tunnel would start.
      const swapWithTunnel: Array<string | undefined> = [];
      const watched: Secrets = {
        ...store,
        set: (name, value) =>
          Effect.suspend(() => {
            if (name === CLOUD_ENDPOINT_RUNTIME_CONFIG) {
              swapWithTunnel.push(text(values.get(CLOUD_REMOTE_CONTROL_SWAP_SECRET)));
            }
            return store.set(name, value);
          }),
      };

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        yield* link.applyRelayConfig(relayConfig);
        // A newer link without a swap replaces the first one before its tunnel connected.
        yield* link.applyRelayConfig({
          ...relayConfig,
          environmentCredential: "newer-credential",
          remoteControlSwapId: undefined,
        });
        // Each tunnel config is written with its own link's swap, never with the one before.
        expect(swapWithTunnel).toEqual([SWAP_ID, undefined]);
        expect(values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);

        // A third link belongs to a swap again, and the computer is unlinked before it confirms.
        yield* link.applyRelayConfig({ ...relayConfig, environmentCredential: "third-credential" });
        expect(text(values.get(CLOUD_REMOTE_CONTROL_SWAP_SECRET))).toBe(SWAP_ID);
        yield* link.unlink();
        expect(values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);

        // The tunnel of none of these links may confirm the swap.
        connector = connected;
        yield* TestClock.adjust("1 minute");
        expect(requests.filter(isConfirm)).toHaveLength(0);
      }).pipe(
        provideReleaseHarness({
          store: watched,
          applyConfigCalls: [],
          requests,
          inspectConnector: Effect.sync(() => connector),
          respond: relayConfirms(requests),
        }),
      );
    });

    it.effect("a refused confirmation asks for the state and turns remote control off", () => {
      // The swap ends for this test when the tunnel's configuration is removed.
      const { store, values, removed } = secretsUntilRemoved(
        CLOUD_ENDPOINT_RUNTIME_CONFIG,
        linkedSecrets,
      );
      const applyConfigCalls: Array<unknown> = [];
      const requests: Array<HttpClientRequest.HttpClientRequest> = [];
      const refusal = (tag: string, code: string) =>
        Response.json({ _tag: tag, code, traceId: "trace-swap" }, { status: 409 });
      const toRelay = () =>
        requests
          .filter((request) => request.url.startsWith(RELAY))
          .map((r) => new URL(r.url).pathname);

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        yield* Deferred.await(removed);

        expect(toRelay()).toEqual([
          "/v1/environments/env_123/remote-control-swap",
          "/v1/environments/env_123/tunnel/recovery",
        ]);
        expect(applyConfigCalls).toEqual([null]);
        expect(values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
        // The computer is a member of the account without a tunnel again.
        const state = yield* link.linkState();
        expect(state.linked).toBe(true);
        expect(state.linkRevoked).toBe(false);
        expect(state.managedTunnelActive).toBe(false);
      }).pipe(
        provideReleaseHarness({
          store,
          applyConfigCalls,
          requests,
          inspectConnector: Effect.succeed(connected),
          // The relay withdrew this computer, so its state check answers "remote control off".
          respond: () => {
            const request = requests.at(-1);
            if (request === undefined || !request.url.startsWith(RELAY)) {
              return Response.json({ status: "ready" });
            }
            return isConfirm(request)
              ? refusal("RelayRemoteControlSwapInvalidError", "remote_control_swap_invalid")
              : refusal("RelayRemoteControlOffError", "remote_control_off");
          },
        }),
      );
    });
  });
}
