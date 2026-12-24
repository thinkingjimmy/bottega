/**
 * [INPUT]: The harness of CloudLink.lifecycle.test.ts (the real CloudLink and EnvironmentAuth services over an in-memory secret store, a fake relay, a fake connector and a real link-state lock), the tunnel recovery of cloud/managedTunnelStartup.ts wired as the server's start wires it, and a test clock.
 * [OUTPUT]: describeConnectPlanLifecycle: the suite that file runs for the account's plan.
 * [POS]: Proves through the link service that a computer pauses when its plan ends, keeps its link and its wish, refuses every Connect entrance and leaves local access alone; that it asks for its tunnel at the relay's time and comes back by itself; that the user's turn-off and a wish for no tunnel win over the plan, also over a request that is on its way; that a plan without a place takes nothing from a computer; that a pause that was cut off is finished; and that a relay which cannot be asked, or has no billing, changes nothing. connectPlanTimers.test.ts covers the timing rules.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect's Crypto has no generateKeyPairSync.
import * as NodeCrypto from "node:crypto";

import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import type { RelayEnvironmentPlanResponse } from "@t3tools/contracts/bottega";
import type { RelayManagedEndpointRuntimeConfig } from "@t3tools/contracts/relay";
import {
  RELAY_HEALTH_REQUEST_TYP,
  RELAY_MINT_REQUEST_TYP,
  signRelayJwt,
} from "@t3tools/shared/relayJwt";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import type * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpServer from "effect/http/HttpServer";
import * as NetAddress from "effect/net/NetAddress";

import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import * as CloudLink from "../cloud/CloudLink.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  CLOUD_MINT_PUBLIC_KEY,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import {
  makeManagedTunnelRecovery,
  managedTunnelStartupAction,
} from "../cloud/managedTunnelStartup.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControlMark.ts";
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
    readonly onRequest?: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<void>;
    readonly respond?: (request: HttpClientRequest.HttpClientRequest) => Response;
    readonly address?: HttpServer.HttpServer["Service"]["address"];
  }) => <A, E>(
    effect: Effect.Effect<
      A,
      E,
      | CloudLink.CloudLink
      | EnvironmentAuth.EnvironmentAuth
      | SessionStore.SessionStore
      | Scope.Scope
    >,
  ) => Effect.Effect<A, E | HarnessError>;
}

const RELAY = "https://relay.example.test";
const ORIGIN = "http://127.0.0.1:3773";
const PLAN = "GET /v1/environments/env_123/plan";
const TUNNEL = "POST /v1/environments/env_123/tunnel";
const REGISTRATION = "POST /v1/environments/env_123/tunnel/recovery";
const LINK = "POST /v1/client/environment-links";

const oldTunnel = {
  providerKind: "cloudflare_tunnel",
  connectorToken: "existing-token",
  tunnelId: "existing-tunnel",
} as const satisfies RelayManagedEndpointRuntimeConfig;
const newTunnel = {
  providerKind: "cloudflare_tunnel",
  connectorToken: "new-token",
  tunnelId: "new-tunnel",
} as const satisfies RelayManagedEndpointRuntimeConfig;

const newTunnelJson = JSON.stringify(newTunnel);
const oldTunnelJson = JSON.stringify(oldTunnel);
/** What the registration of `oldTunnel` for this server's address leaves beside it. */
const confirmedOrigin = JSON.stringify({
  config: oldTunnel,
  origin: { localHttpHost: "127.0.0.1", localHttpPort: 3773 },
});
const SWAP_ID = "rcs_0123456789abcdefghij";
const cloudMintPublicKey =
  "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAqZ2u2LjMoAyG2QTHXmITJ9w6RzZtVUAv394XCcPV0zE=\n-----END PUBLIC KEY-----";

const cloudMintKeys = NodeCrypto.generateKeyPairSync("ed25519", {
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
  publicKeyEncoding: { format: "pem", type: "spki" },
});

/** A member of the account that keeps its link, its credential and the CLI's tunnel wish. */
const memberSecrets = [
  [RELAY_URL_SECRET, RELAY],
  [CLOUD_LINKED_USER_ID, "user-123"],
  [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
  [CLOUD_CLI_DESIRED_LINK_SECRET, "managed"],
  [CLOUD_MINT_PUBLIC_KEY, cloudMintKeys.publicKey],
] as const;
/** Remote control on: the member with its tunnel. */
const onSecrets = [
  ...memberSecrets,
  [CLOUD_ENDPOINT_RUNTIME_CONFIG, JSON.stringify(oldTunnel)],
] as const;
/** What a pause leaves on a computer, as a server that starts again finds it. */
const pausedSecrets = [...memberSecrets, [CLOUD_REMOTE_CONTROL_PAUSED, "true"]] as const;

const text = (bytes: Uint8Array | undefined) =>
  bytes === undefined ? undefined : new TextDecoder().decode(bytes);
/** A time on the test clock, which starts at 0. */
const iso = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));
const at = (duration: Duration.Input) => iso(Duration.toMillis(Duration.fromInputUnsafe(duration)));

const plan = (
  status: "trial" | "paid" | "expired",
  planNextCheckAt: string | null = null,
): RelayEnvironmentPlanResponse => ({
  billing: "on",
  remoteControl: "on",
  status,
  expiredAt: status === "expired" ? at("0 seconds") : null,
  nextCheckAt: planNextCheckAt,
  planNextCheckAt,
});

type TunnelAnswer =
  | { readonly tunnel: typeof newTunnel; readonly planNextCheckAt?: string | null }
  | { readonly refused: "plan_expired" | "plan_full"; readonly retryIn?: Duration.Input }
  | "remote_control_off"
  | "unauthorized"
  | "unreachable";

type RelayPlan = RelayEnvironmentPlanResponse | "unreachable" | "no endpoint";

const unreachable = () => new Response("unavailable", { status: 503 });
const refusal = (body: Record<string, unknown>, status: number) =>
  Response.json({ traceId: "trace-plan", ...body }, { status });

/**
 * The relay of one computer. A test sets what it answers; `nowMillis` is the test clock's
 * time when the relay makes `retryAt`, as the real relay adds its interval to its own clock.
 */
const makeRelay = (initial: { readonly plan?: RelayPlan; readonly tunnel?: TunnelAnswer }) => {
  const relay = {
    plan: initial.plan ?? plan("trial"),
    tunnel: initial.tunnel ?? ({ tunnel: newTunnel } as TunnelAnswer),
    /** The time a registration's answer names for the next plan read. */
    registrationPlanNextCheckAt: null as string | null,
    nowMillis: 0,
  };
  const requests: Array<HttpClientRequest.HttpClientRequest> = [];
  const tunnelAnswer = () => {
    const answer = relay.tunnel;
    if (answer === "unreachable") return unreachable();
    if (answer === "unauthorized") return new Response("Unauthorized", { status: 401 });
    if (answer === "remote_control_off") {
      return refusal({ _tag: "RelayRemoteControlOffError", code: "remote_control_off" }, 409);
    }
    if ("tunnel" in answer) {
      return Response.json({
        endpoint: {
          httpBaseUrl: "https://env-123.example.test",
          wsBaseUrl: "wss://env-123.example.test",
          providerKind: "cloudflare_tunnel",
        },
        endpointRuntime: answer.tunnel,
        ...(answer.planNextCheckAt === undefined
          ? {}
          : { planNextCheckAt: answer.planNextCheckAt }),
      });
    }
    const retryAt =
      answer.retryIn === undefined
        ? {}
        : {
            retryAt: iso(
              relay.nowMillis + Duration.toMillis(Duration.fromInputUnsafe(answer.retryIn)),
            ),
          };
    return answer.refused === "plan_expired"
      ? refusal(
          { _tag: "RelayPlanExpiredError", code: "plan_expired", expiredAt: null, ...retryAt },
          403,
        )
      : refusal(
          { _tag: "RelayPlanFullError", code: "plan_full", limit: 1, computersOn: [], ...retryAt },
          403,
        );
  };
  const respond = (request: HttpClientRequest.HttpClientRequest) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/plan")) {
      if (relay.plan === "unreachable") return unreachable();
      // A relay of an older version has no such endpoint.
      if (relay.plan === "no endpoint") return new Response("Not Found", { status: 404 });
      return Response.json(relay.plan);
    }
    // A registration and a link ask the same place decision as a recovery.
    if (path.endsWith("/tunnel") || path.endsWith("/tunnel/recovery") || path.endsWith("-links")) {
      const answer = tunnelAnswer();
      // A registration names no time when the relay has no plan for the account at hand.
      return answer.ok && !path.endsWith("/tunnel")
        ? Response.json({ status: "ready", planNextCheckAt: relay.registrationPlanNextCheckAt })
        : answer;
    }
    if (path.endsWith("/v1/environments")) {
      // The account lists a paused computer as on: its link keeps the tunnel.
      return Response.json({
        environments: [
          {
            environmentId: "env_123",
            label: "Test environment",
            endpoint: {
              httpBaseUrl: "https://env-123.example.test",
              wsBaseUrl: "wss://env-123.example.test",
              providerKind: "cloudflare_tunnel",
            },
            linkedAt: "2026-01-01T00:00:00.000Z",
            remoteControlPaused: true,
          },
        ],
      });
    }
    if (path.endsWith("/environment-link-challenges")) {
      return Response.json({ challenge: "challenge-1", expiresAt: "2099-01-01T00:00:00.000Z" });
    }
    return Response.json({ ok: true });
  };
  /** The relay requests so far, as "METHOD path". */
  const asked = (line?: string) => {
    const lines = requests
      .filter((request) => request.url.startsWith(RELAY))
      .map((request) => `${request.method} ${new URL(request.url).pathname}`)
      .filter((entry) => line !== undefined || entry !== "GET /v1/cloud-mint-keys");
    return line === undefined ? lines : lines.filter((entry) => entry === line);
  };
  return { relay, requests, respond, asked };
};

/** What the relay answers to the plan read of a computer whose remote control is off. */
const heldAsOff: RelayEnvironmentPlanResponse = {
  billing: "on",
  remoteControl: "off",
  planNextCheckAt: null,
};

/** A device of the account that uses this computer through Bottega Connect. */
const connectPhone = Effect.gen(function* () {
  const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const phone = makeDpopKey();
  const issued = yield* serverAuth.issueConnectCredential({
    proofKeyThumbprint: phone.thumbprint,
    requireApproval: false,
  });
  const session = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
    issued.credential,
    undefined,
    { deviceType: "mobile", os: "iOS", label: "Jimmy's iPhone" },
    { proofKeyThumbprint: phone.thumbprint },
  );
  return { phone, token: session.access_token };
});

const signedByRelay = (typ: string, payload: Record<string, unknown>) =>
  signRelayJwt({
    privateKey: cloudMintKeys.privateKey,
    typ,
    payload: {
      iss: RELAY,
      aud: "t3-env:env_123",
      sub: "user-123",
      iat: 0,
      exp: 60,
      environmentId: "env_123",
      ...payload,
    },
  }).pipe(Effect.provide(NodePlatformCrypto.layerSignature));

/** The relay's notice that tells the computer to check its state. */
const notice = (id: string) =>
  signedByRelay(RELAY_HEALTH_REQUEST_TYP, {
    jti: `notice-${id}-jti`,
    nonce: `notice-${id}-nonce`,
    scope: ["environment:check-state"],
  });

/**
 * What the server's start does for the plan: it makes the tunnel recovery and hands it to
 * the link service. Returns the recovery, as the connector asks for it, and `recoveryEnded`,
 * which ends when a recovery that no earlier call saw has ended and given its lock back.
 */
const startServer = Effect.gen(function* () {
  const link = yield* CloudLink.CloudLink;
  const ended = yield* Queue.unbounded<void>();
  const recover = yield* makeManagedTunnelRecovery({
    recover: (config: RelayManagedEndpointRuntimeConfig) =>
      link.recoverManagedTunnel(ORIGIN, config, { retryRuntimeFailures: true }),
    isRetryable: (error) =>
      CloudLink.shouldRetryCloudLink(error) && error._tag !== "CloudLinkEndpointUnavailableError",
    plan: link.planStartup.recoveryGate,
  });
  // The server logs a recovery that failed and goes on.
  const recoverManagedTunnel = (config: RelayManagedEndpointRuntimeConfig) =>
    recover(config).pipe(
      Effect.orElseSucceed(() => false),
      Effect.ensuring(Queue.offer(ended, undefined)),
    );
  yield* link.planStartup.start(recoverManagedTunnel);
  return { link, recoverManagedTunnel, recoveryEnded: Queue.take(ended) };
});

export function describeConnectPlanLifecycle<HarnessError>(
  harness: LifecycleHarness<HarnessError>,
) {
  const { makeMemorySecretStore, provideReleaseHarness } = harness;

  /** One computer with its relay and its connector. */
  const makeComputer = (input: {
    readonly secrets: Iterable<readonly [string, string]>;
    readonly plan?: RelayPlan;
    readonly tunnel?: TunnelAnswer;
  }) => {
    const memory = makeMemorySecretStore(input.secrets);
    const { values } = memory;
    let failingRemoval: string | undefined;
    const store: Secrets = {
      ...memory.store,
      remove: (name) =>
        Effect.suspend(() => {
          if (failingRemoval !== name) return memory.store.remove(name);
          failingRemoval = undefined;
          return Effect.fail(
            new ServerSecretStore.SecretStoreRemoveError({
              resource: `secret ${name}`,
              cause: new Error("The disk is full"),
            }),
          );
        }),
    };
    let atStateCheck: (() => void) | undefined;
    // The state check resolves the server's own address first.
    const address = new Proxy(NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3773), {
      get: (target, property, receiver) => {
        if (property === "port") {
          const run = atStateCheck;
          atStateCheck = undefined;
          run?.();
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    const { relay, requests, respond, asked } = makeRelay(input);
    const applyConfigCalls: Array<unknown> = [];
    const made = new Map<string, Queue.Queue<void>>();
    const madeTo = (line: string) => {
      const queue = made.get(line) ?? Effect.runSync(Queue.unbounded<void>());
      made.set(line, queue);
      return queue;
    };
    let held: { readonly line: string; readonly release: Deferred.Deferred<void> } | undefined;
    const provide = provideReleaseHarness({
      store,
      applyConfigCalls,
      requests,
      respond,
      address,
      onRequest: (request) => {
        const line = `${request.method} ${new URL(request.url).pathname}`;
        const holding = held?.line === line ? held.release : undefined;
        if (holding !== undefined) held = undefined;
        return Queue.offer(madeTo(line), undefined).pipe(
          Effect.andThen(holding === undefined ? Effect.void : Deferred.await(holding)),
        );
      },
    });
    /** Moves the test clock and the relay's clock, which makes `retryAt` from it. */
    const advance = (duration: Duration.Input) =>
      Effect.sync(() => {
        relay.nowMillis += Duration.toMillis(Duration.fromInputUnsafe(duration));
      }).pipe(Effect.andThen(TestClock.adjust(duration)));
    return {
      values,
      relay,
      requests,
      asked,
      applyConfigCalls,
      provide,
      advance,
      /** Ends when the computer made a request to `line` that no earlier call saw. */
      requested: (line: string) => Queue.take(madeTo(line)),
      /**
       * The relay keeps the next request to `line` without an answer. Returns the effect
       * that lets it answer.
       */
      hold: (line: string) => {
        const release = Deferred.makeUnsafe<void>();
        held = { line, release };
        return Effect.asVoid(Deferred.succeed(release, undefined));
      },
      store: (name: string, value: string) => {
        values.set(name, new TextEncoder().encode(value));
      },
      /** The next removal of this secret fails, as a store that cannot write does. */
      failNextRemoval: (name: string) => {
        failingRemoval = name;
      },
      /**
       * What another request of this computer stores at the moment the next state check
       * begins: the pause that a registration which ran beside it made.
       */
      pausedAsNextStateCheckBegins: () => {
        atStateCheck = () => {
          values.set(CLOUD_REMOTE_CONTROL_PAUSED, new TextEncoder().encode("true"));
          values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
        };
      },
    };
  };

  describe("the account's plan", () => {
    it.effect(
      "a plan that has ended pauses the computer: Connect access ends, the link and the wish stay, local access goes on",
      () => {
        const computer = makeComputer({ secrets: onSecrets, plan: plan("expired") });
        const { values } = computer;

        return Effect.gen(function* () {
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;
          // A phone and another computer of the account use this computer.
          const phone = yield* connectPhone;
          const peer = yield* serverAuth.issueMcpClientSession({
            label: "peer computer",
            access: "read-only",
            peerLink: true,
            client: { deviceType: "bot" },
          });
          // Access that does not go through the account: a pairing link, and an MCP client.
          const paired = yield* serverAuth.issuePairingCredential();
          const pairedSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            paired.credential,
            undefined,
            { deviceType: "desktop", os: "macOS", label: "Browser on the local network" },
          );
          const localAgent = yield* serverAuth.issueMcpClientSession({
            label: "local agent tool",
            access: "read-only",
            peerLink: false,
            client: { deviceType: "bot" },
          });

          const mint = (id: string) =>
            signedByRelay(RELAY_MINT_REQUEST_TYP, {
              jti: `mint-${id}-jti`,
              nonce: `mint-${id}-nonce`,
              clientProofKeyThumbprint: phone.phone.thumbprint,
              cnf: { jkt: phone.phone.thumbprint },
              scope: ["environment:connect"],
            });
          // While remote control is on, the relay's request mints a credential.
          const cloudLink = yield* CloudLink.CloudLink;
          expect(
            (yield* cloudLink.mintCredential({ proof: yield* mint("on") })).credential,
          ).toBeDefined();

          const { link } = yield* startServer;

          expect(computer.asked()).toEqual([PLAN]);
          expect(yield* link.linkState()).toMatchObject({
            linked: true,
            linkRevoked: false,
            cloudUserId: "user-123",
            managedTunnelActive: false,
            remoteControl: "paused",
          });
          // The connector stopped. The account, the link, its credential and the wish stay.
          expect(computer.applyConfigCalls).toEqual([null]);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
          expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(false);
          expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
            "environment-credential",
          );
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");

          // Connect access is gone, and the phone stays trusted for when the plan is back.
          const phoneSession = yield* sessions.verify(phone.token).pipe(Effect.flip);
          expect(phoneSession._tag).toBe("SessionTokenRevokedError");
          const peerSession = yield* sessions.verify(peer.token).pipe(Effect.flip);
          expect(peerSession._tag).toBe("SessionTokenRevokedError");
          expect(yield* serverAuth.listConnectDevices()).toHaveLength(1);

          // The three entrances refuse. Issue: a genuine request of the relay mints nothing.
          const minted = yield* link
            .mintCredential({ proof: yield* mint("paused") })
            .pipe(Effect.flip);
          expect(minted._tag).toBe("CloudLinkProofRejectedError");
          // Exchange: a credential that reached a device is worth nothing.
          const late = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: phone.phone.thumbprint,
            requireApproval: false,
          });
          const exchanged = yield* serverAuth
            .exchangeBootstrapCredentialForAccessToken(
              late.credential,
              undefined,
              { deviceType: "mobile", os: "iOS", label: "Jimmy's iPhone" },
              { proofKeyThumbprint: phone.phone.thumbprint },
            )
            .pipe(Effect.flip);
          expect(exchanged._tag).toBe("ServerAuthInvalidCredentialError");
          // Renew: the phone's token gets no successor.
          const renewed = yield* serverAuth
            .renewAccessToken(phone.token, phone.phone.thumbprint, Effect.void)
            .pipe(Effect.flip);
          expect(renewed._tag).toBe("ServerAuthInvalidCredentialError");

          // Local access and access that does not go through the account are untouched.
          expect((yield* sessions.verify(pairedSession.access_token)).sessionId).toBeDefined();
          expect(yield* sessions.verify(localAgent.token)).toMatchObject({
            subject: "mcp-client",
          });
          const pairedAgain = yield* serverAuth.issuePairingCredential();
          const pairedAgainSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            pairedAgain.credential,
            undefined,
            { deviceType: "desktop", os: "macOS", label: "Browser on the local network" },
          );
          expect(pairedAgainSession.access_token).toBeDefined();
        }).pipe(computer.provide);
      },
    );

    it.effect(
      "a paused computer that starts again stays paused, asks for its tunnel once, and makes no link",
      () => {
        const computer = makeComputer({
          secrets: pausedSecrets,
          tunnel: { refused: "plan_expired", retryIn: "1 hour" },
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          // The start of a host with the CLI's "managed" wish: nothing to register, and the
          // link it would make instead is not made.
          const registration = yield* link.registerManagedTunnelRecovery(ORIGIN);
          expect(managedTunnelStartupAction({ wantsCliLink: true, registration })).toEqual({
            action: "reconcile_link",
          });
          expect(yield* link.reconcileDesiredLinkIfStillDesired(ORIGIN)).toBeNull();
          expect(computer.asked()).toEqual([]);

          yield* startServer;
          yield* computer.requested(TUNNEL);
          expect(computer.asked()).toEqual([TUNNEL]);
          expect((yield* link.linkState()).remoteControl).toBe("paused");
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");
          // The start and the registration only made sure that no connector runs.
          expect(computer.applyConfigCalls).toEqual([null, null]);

          // One timer waits for the relay's time: no request before it, one at it.
          yield* computer.advance("59 minutes");
          yield* computer.advance("59 seconds");
          expect(computer.asked()).toEqual([TUNNEL]);
          yield* computer.advance("1 second");
          yield* computer.requested(TUNNEL);
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL]);
        }).pipe(computer.provide);
      },
    );

    it.effect(
      "after a payment, try now brings the tunnel back: remote control is on and access is possible again",
      () => {
        const computer = makeComputer({
          secrets: pausedSecrets,
          tunnel: { refused: "plan_expired", retryIn: "1 day" },
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const { link } = yield* startServer;
          expect((yield* link.linkState()).remoteControl).toBe("paused");

          // The user pays. The client saw the plan change and asks the host to check now.
          computer.relay.tunnel = { tunnel: newTunnel };
          computer.relay.plan = plan("paid", at("3 hours"));
          const state = yield* link.checkPlan();

          expect(state).toMatchObject({ managedTunnelActive: true, remoteControl: "on" });
          expect(computer.applyConfigCalls).toEqual([null, newTunnel]);
          expect(text(values.get(CLOUD_ENDPOINT_RUNTIME_CONFIG))).toBe(newTunnelJson);
          expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(true);
          expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
          // A device of the account gets a session again.
          const phone = yield* connectPhone;
          expect(phone.token).toBeDefined();

          // The computer that came back reads its plan once, which names the plan's end.
          yield* computer.requested(PLAN);
          // A second request of the client waits for that read to be applied.
          yield* link.checkPlan();
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL, PLAN, PLAN]);

          // The timer of the refusal is gone, and the next read is at the plan's end.
          yield* computer.advance("2 hours");
          expect(computer.asked(PLAN)).toHaveLength(2);
          yield* computer.advance("1 hour");
          yield* computer.advance("2 seconds");
          yield* computer.requested(PLAN);
          yield* computer.requested(PLAN);
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL, PLAN, PLAN, PLAN]);
        }).pipe(computer.provide);
      },
    );

    // regression: a plan without a place paused the computer, which took the tunnel and the
    // swap id from a computer whose switch could still confirm.
    it.effect(
      "a plan without a place takes nothing from a computer that has a tunnel: it waits until the relay's time",
      () => {
        const computer = makeComputer({
          secrets: [...onSecrets, [CLOUD_REMOTE_CONTROL_SWAP_SECRET, SWAP_ID]],
          tunnel: { refused: "plan_full", retryIn: "5 minutes" },
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const sessions = yield* SessionStore.SessionStore;
          const phone = yield* connectPhone;
          const { link, recoverManagedTunnel } = yield* startServer;

          // The connector lost its tunnel and asks for a new one. A recovery names no swap,
          // so the relay answers that the plan is full while the switch is not confirmed.
          expect(yield* recoverManagedTunnel(oldTunnel)).toBe(false);
          yield* computer.requested(TUNNEL);
          expect(computer.asked(TUNNEL)).toHaveLength(1);

          // Nothing is taken: the tunnel, the switch that can still confirm, and the access
          // the computer legitimately gave.
          expect(yield* link.linkState()).toMatchObject({
            managedTunnelActive: true,
            remoteControl: "on",
          });
          expect(computer.applyConfigCalls).toEqual([]);
          expect(text(values.get(CLOUD_REMOTE_CONTROL_SWAP_SECRET))).toBe(SWAP_ID);
          expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
          expect((yield* sessions.verify(phone.token)).subject).toBe("cloud-connect");

          yield* computer.advance("4 minutes");
          expect(computer.asked(TUNNEL)).toHaveLength(1);
          yield* computer.advance("1 minute");
          yield* computer.requested(TUNNEL);
          expect(computer.asked(TUNNEL)).toHaveLength(2);
        }).pipe(computer.provide);
      },
    );

    // regression: the turn-off joined the earlier request, reported the computer as off
    // while it was still paused, and the request then installed its tunnel.
    it.effect(
      "a turn-off while paused wins over a request for the tunnel that is on its way",
      () => {
        const computer = makeComputer({
          secrets: pausedSecrets,
          tunnel: { refused: "plan_expired", retryIn: "5 minutes" },
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const { link, recoveryEnded } = yield* startServer;
          yield* computer.requested(TUNNEL);
          yield* recoveryEnded;

          // The account paid, and the computer's next request reaches the relay, which
          // makes its tunnel and has not answered yet.
          computer.relay.tunnel = { tunnel: newTunnel };
          const answer = computer.hold(TUNNEL);
          yield* computer.advance("5 minutes");
          yield* computer.requested(TUNNEL);

          // Now the user turns this computer off on another device, and the client asks the
          // host to sync. The relay holds the computer as off.
          computer.relay.plan = heldAsOff;
          const state = yield* link.syncRemoteControl();
          expect(state).toMatchObject({ linked: true, linkRevoked: false, remoteControl: "off" });
          expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");

          // The earlier request gets its tunnel. It is for a computer that is off now.
          yield* answer;
          yield* recoveryEnded;
          expect(yield* link.linkState()).toMatchObject({
            managedTunnelActive: false,
            remoteControl: "off",
          });
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
          expect(computer.applyConfigCalls).not.toContainEqual(newTunnel);
          expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
            "environment-credential",
          );

          // A payment does not turn it on: it asks for nothing more.
          yield* computer.advance("24 hours");
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL, PLAN]);
        }).pipe(computer.provide);
      },
    );

    // regression: a paused computer got its tunnel back though the user had asked for a
    // link without one.
    it.effect.each([
      { name: "before the request", wishedWhileInFlight: false },
      { name: "while the tunnel is on its way", wishedWhileInFlight: true },
    ])("a wish for no tunnel wins over the plan: $name", ({ wishedWhileInFlight }) => {
      const computer = makeComputer({
        secrets: wishedWhileInFlight
          ? pausedSecrets
          : [...pausedSecrets, [CLOUD_CLI_DESIRED_LINK_SECRET, "publish_only"]],
        tunnel: wishedWhileInFlight
          ? { refused: "plan_expired", retryIn: "5 minutes" }
          : { tunnel: newTunnel },
      });
      const { values } = computer;

      return Effect.gen(function* () {
        const { link, recoveryEnded } = yield* startServer;
        yield* recoveryEnded;
        if (wishedWhileInFlight) {
          computer.relay.tunnel = { tunnel: newTunnel };
          const answer = computer.hold(TUNNEL);
          yield* computer.advance("5 minutes");
          yield* computer.requested(TUNNEL);
          yield* computer.requested(TUNNEL);
          // `bottega connect link --publish-only` runs while the relay makes the tunnel.
          computer.store(CLOUD_CLI_DESIRED_LINK_SECRET, "publish_only");
          yield* answer;
          yield* recoveryEnded;
        }

        expect(computer.asked(TUNNEL)).toHaveLength(wishedWhileInFlight ? 2 : 0);
        expect(yield* link.linkState()).toMatchObject({
          linked: true,
          managedTunnelActive: false,
          remoteControl: "off",
        });
        expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
        expect(computer.applyConfigCalls).not.toContainEqual(newTunnel);
        expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");
      }).pipe(computer.provide);
    });

    // regression: a registration's answer without a time ended the retry of the plan read.
    it.effect(
      "a relay that cannot be asked changes nothing, and is asked again after a minute whatever else answers",
      () => {
        const computer = makeComputer({ secrets: onSecrets, plan: "unreachable" });
        const { values } = computer;

        return Effect.gen(function* () {
          const sessions = yield* SessionStore.SessionStore;
          const phone = yield* connectPhone;
          const { link } = yield* startServer;
          yield* computer.requested(PLAN);

          expect(computer.asked()).toEqual([PLAN]);
          expect((yield* link.linkState()).remoteControl).toBe("on");
          expect(computer.applyConfigCalls).toEqual([]);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
          expect((yield* sessions.verify(phone.token)).subject).toBe("cloud-connect");

          // The registration succeeds meanwhile, and its answer names no time.
          expect((yield* link.registerManagedTunnelRecovery(ORIGIN)).status).toBe("ready");

          yield* computer.advance("59 seconds");
          expect(computer.asked(PLAN)).toHaveLength(1);
          yield* computer.advance("1 second");
          yield* computer.requested(PLAN);
          expect(computer.asked(PLAN)).toHaveLength(2);
          expect((yield* link.linkState()).remoteControl).toBe("on");
        }).pipe(computer.provide);
      },
    );

    it.effect.each([
      {
        name: "without billing",
        answer: { billing: "off", nextCheckAt: at("1 hour"), planNextCheckAt: at("1 hour") },
        namesStartOfBilling: true,
      },
      { name: "without the plan endpoint", answer: "no endpoint", namesStartOfBilling: false },
    ] as const)(
      "a relay $name changes nothing and gets no other request",
      ({ answer, namesStartOfBilling }) => {
        const computer = makeComputer({ secrets: onSecrets, plan: answer });
        const { values } = computer;

        return Effect.gen(function* () {
          const sessions = yield* SessionStore.SessionStore;
          const phone = yield* connectPhone;
          const { link, recoverManagedTunnel } = yield* startServer;
          yield* computer.requested(PLAN);

          expect(computer.asked()).toEqual([PLAN]);
          expect(yield* link.linkState()).toMatchObject({
            managedTunnelActive: true,
            remoteControl: "on",
          });
          expect(computer.applyConfigCalls).toEqual([]);
          expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
          expect((yield* sessions.verify(phone.token)).subject).toBe("cloud-connect");

          // Neither the connector's recovery nor a client asks for a plan from this relay.
          expect(yield* recoverManagedTunnel(oldTunnel)).toBe(true);
          yield* link.checkPlan();
          expect(computer.asked()).toEqual([PLAN, TUNNEL]);

          // The one timer is for the planned start of billing, when the relay named it.
          yield* computer.advance("1 hour");
          yield* computer.advance("2 seconds");
          if (namesStartOfBilling) yield* computer.requested(PLAN);
          expect(computer.asked(PLAN)).toHaveLength(namesStartOfBilling ? 2 : 1);
        }).pipe(computer.provide);
      },
    );

    // regression: with billing never read, a computer that linked on a running server
    // ignored its connector's reports for good.
    it.effect("a link made on a running server reads its plan once", () => {
      const computer = makeComputer({ secrets: onSecrets });

      return Effect.gen(function* () {
        const { link } = yield* startServer;
        yield* computer.requested(PLAN);

        // The user links again from the app: a new credential and a new tunnel.
        yield* link.applyRelayConfig({
          relayUrl: RELAY,
          cloudUserId: "user-123",
          environmentCredential: "newer-credential",
          cloudMintPublicKey,
          endpointRuntime: newTunnel,
        });
        yield* computer.requested(PLAN);
        expect(computer.asked(PLAN)).toHaveLength(2);
        expect(computer.requests.at(-1)?.headers.authorization).toBe("Bearer newer-credential");
      }).pipe(computer.provide);
    });

    // regression: the pause took the link-state lock that the start-up link already held.
    it.effect.each([
      { name: "an ended plan", refused: "plan_expired" },
      { name: "a plan without a place", refused: "plan_full" },
    ] as const)(
      "a start-up link that $name refuses leaves a computer that holds a link waiting, without a link",
      ({ refused }) => {
        // A clean shutdown of a CLI host drops the tunnel config and keeps the "managed" wish.
        const computer = makeComputer({ secrets: memberSecrets, tunnel: { refused } });
        const { values } = computer;

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          expect(yield* link.reconcileDesiredLinkIfStillDesired(ORIGIN)).toBeNull();

          expect(computer.asked(LINK)).toHaveLength(1);
          expect((yield* link.linkState()).remoteControl).toBe("paused");
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");
          // The next start makes no link again.
          expect(yield* link.reconcileDesiredLinkIfStillDesired(ORIGIN)).toBeNull();
          expect(computer.asked(LINK)).toHaveLength(1);
        }).pipe(computer.provide);
      },
    );

    // regression: a pause that was cut off after its mark left the tunnel config and the
    // sessions, which a start and a registration then used.
    it.effect("a pause that was cut off is finished by the next registration", () => {
      const computer = makeComputer({
        secrets: [...onSecrets, [CLOUD_ENDPOINT_CONFIRMED_ORIGIN, confirmedOrigin]],
      });
      const { values } = computer;

      return Effect.gen(function* () {
        const link = yield* CloudLink.CloudLink;
        const sessions = yield* SessionStore.SessionStore;
        const phone = yield* connectPhone;
        // The pause wrote its mark, and the server stopped before anything else.
        computer.store(CLOUD_REMOTE_CONTROL_PAUSED, "true");

        // The mark is the truth: the stored tunnel does not start, though its origin matches.
        expect(yield* link.startManagedTunnelIfOriginConfirmed(ORIGIN)).toBe(false);
        expect((yield* link.linkState()).remoteControl).toBe("paused");
        expect(computer.applyConfigCalls).toEqual([]);

        expect(yield* link.registerManagedTunnelRecovery(ORIGIN)).toEqual({
          status: "not_linked",
        });
        expect(computer.asked()).toEqual([]);
        expect(computer.applyConfigCalls).toEqual([null]);
        expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
        expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(false);
        const phoneSession = yield* sessions.verify(phone.token).pipe(Effect.flip);
        expect(phoneSession._tag).toBe("SessionTokenRevokedError");
      }).pipe(computer.provide);
    });

    // regression: with a revoked mark beside the paused mark, the start skipped the cleanup
    // and started the tunnel that the pause had not removed yet.
    it.effect.each([
      { name: "alone", revoked: false },
      { name: "beside a revoked mark", revoked: true },
    ])(
      "a server that starts with the mark of a pause $name finishes it and starts no tunnel",
      ({ revoked }) => {
        const computer = makeComputer({
          secrets: [
            ...onSecrets,
            [CLOUD_ENDPOINT_CONFIRMED_ORIGIN, confirmedOrigin],
            [CLOUD_REMOTE_CONTROL_PAUSED, "true"],
            ...(revoked ? ([[CLOUD_LINK_REVOKED, "true"]] as const) : []),
          ],
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);
          expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(false);
          expect(yield* link.startManagedTunnelIfOriginConfirmed(ORIGIN)).toBe(false);
          expect(yield* link.registerManagedTunnelRecovery(ORIGIN)).toEqual({
            status: "not_linked",
          });
          expect(computer.asked()).toEqual([]);
          expect(computer.applyConfigCalls).toEqual([null, null]);
          // A link the relay rejected does not come back by itself: it reads "off", and the
          // revoked mark stays for the user to link again.
          expect(yield* link.linkState()).toMatchObject({
            managedTunnelActive: false,
            linkRevoked: revoked,
            remoteControl: revoked ? "off" : "paused",
          });
        }).pipe(computer.provide);
      },
    );

    // regression: a paused request that met a relay it could not ask slept inside the
    // recovery's lock for two minutes and more, and "try now" waited with it.
    it.effect(
      "a paused computer whose relay cannot be asked gives the lock back, asks again after a minute, and at once on try now",
      () => {
        const computer = makeComputer({ secrets: pausedSecrets, tunnel: "unreachable" });

        return Effect.gen(function* () {
          const { link, recoveryEnded } = yield* startServer;
          yield* computer.requested(TUNNEL);
          // The request has ended: nothing waits inside the recovery's lock.
          yield* recoveryEnded;
          expect((yield* link.linkState()).remoteControl).toBe("paused");

          yield* computer.advance("59 seconds");
          expect(computer.asked()).toEqual([TUNNEL]);
          yield* computer.advance("1 second");
          yield* computer.requested(TUNNEL);
          yield* recoveryEnded;
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL]);

          // The next minute has begun. A client asks now and is not kept waiting for it.
          yield* computer.advance("20 seconds");
          yield* link.checkPlan();
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL, TUNNEL]);
        }).pipe(computer.provide);
      },
    );

    // regression: the sync resumed the computer its own registration had just paused, which
    // ended the timer for the relay's time and asked for a tunnel at once.
    it.effect("a sync that hears the refusal itself keeps the relay's time", () => {
      const computer = makeComputer({
        secrets: onSecrets,
        tunnel: { refused: "plan_expired", retryIn: "1 hour" },
      });

      return Effect.gen(function* () {
        const { link } = yield* startServer;
        yield* computer.requested(PLAN);

        const state = yield* link.syncRemoteControl();
        expect(state.remoteControl).toBe("paused");
        expect(computer.asked()).toEqual([PLAN, REGISTRATION]);

        yield* computer.advance("59 minutes");
        yield* computer.advance("59 seconds");
        expect(computer.asked()).toEqual([PLAN, REGISTRATION]);
        yield* computer.advance("1 second");
        yield* computer.requested(TUNNEL);
        expect(computer.asked()).toEqual([PLAN, REGISTRATION, TUNNEL]);
      }).pipe(computer.provide);
    });

    it.effect(
      "the relay's notice makes the computer register and read its plan, once per 10 seconds",
      () => {
        const computer = makeComputer({
          secrets: onSecrets,
          plan: plan("expired"),
          tunnel: { refused: "plan_expired", retryIn: "1 hour" },
        });
        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          // The plan ended a moment ago, and the relay tells the computer to check.
          const answer = yield* link.answerHealthRequest({ proof: yield* notice("1") });
          expect(answer.status).toBe("online");
          yield* computer.requested(PLAN);

          // The registration heard the refusal, so the computer is paused.
          expect(computer.asked()).toEqual([REGISTRATION, PLAN]);
          expect((yield* link.linkState()).remoteControl).toBe("paused");

          // A second notice right after it finds nothing to register and reads no plan.
          yield* link.answerHealthRequest({ proof: yield* notice("2") });
          yield* computer.advance("1 second");
          expect(computer.asked()).toEqual([REGISTRATION, PLAN]);
        }).pipe(computer.provide);
      },
    );

    // regression: a relay that was known to have no billing was still asked on each notice.
    it.effect(
      "a relay without the plan endpoint is not asked on a notice, until an answer names a time to read the plan",
      () => {
        const computer = makeComputer({ secrets: onSecrets, plan: "no endpoint" });

        return Effect.gen(function* () {
          const { link } = yield* startServer;
          yield* computer.requested(PLAN);

          // The notice still runs the state check, and reads no plan.
          yield* computer.advance("10 seconds");
          yield* link.answerHealthRequest({ proof: yield* notice("1") });
          yield* computer.requested(REGISTRATION);
          yield* computer.advance("1 second");
          expect(computer.asked()).toEqual([PLAN, REGISTRATION]);

          // The relay got plans: its answer to the next registration names a time.
          computer.relay.plan = plan("trial");
          computer.relay.registrationPlanNextCheckAt = at("1 day");
          yield* computer.advance("10 seconds");
          yield* link.answerHealthRequest({ proof: yield* notice("2") });
          yield* computer.requested(PLAN);
          expect(computer.asked()).toEqual([PLAN, REGISTRATION, REGISTRATION, PLAN]);
        }).pipe(computer.provide);
      },
    );

    // regression: the ordinary recovery installed its tunnel after the link had changed and
    // against a wish for no tunnel, and its late 401 marked the newer link as rejected.
    it.effect.each([
      {
        name: "installs no tunnel against a wish for no tunnel",
        answer: { tunnel: newTunnel },
        meanwhile: "wish",
      },
      {
        name: "installs no tunnel for the link before a relink",
        answer: { tunnel: newTunnel },
        meanwhile: "relink",
      },
      {
        name: "marks no link as rejected for the link before a relink",
        answer: "unauthorized",
        meanwhile: "relink",
      },
    ] as const)("a tunnel recovery whose answer is late $name", ({ answer, meanwhile }) => {
      const computer = makeComputer({ secrets: onSecrets, tunnel: answer });
      const { values } = computer;

      return Effect.gen(function* () {
        const { link, recoverManagedTunnel } = yield* startServer;
        yield* computer.requested(PLAN);

        // The connector lost its tunnel. The relay has the request and has not answered.
        const late = computer.hold(TUNNEL);
        const recovery = yield* recoverManagedTunnel(oldTunnel).pipe(Effect.forkChild);
        yield* computer.requested(TUNNEL);

        if (meanwhile === "wish") {
          // `bottega connect link --publish-only` runs meanwhile.
          computer.store(CLOUD_CLI_DESIRED_LINK_SECRET, "publish_only");
        } else {
          // The user links again meanwhile. The relay gives the same credential and tunnel.
          yield* link.applyRelayConfig({
            relayUrl: RELAY,
            cloudUserId: "user-123",
            environmentCredential: "environment-credential",
            cloudMintPublicKey,
            endpointRuntime: null,
          });
          computer.store(CLOUD_ENDPOINT_RUNTIME_CONFIG, oldTunnelJson);
        }
        yield* late;
        expect(yield* Fiber.join(recovery)).toBe(false);

        expect(text(values.get(CLOUD_ENDPOINT_RUNTIME_CONFIG))).toBe(oldTunnelJson);
        expect(computer.applyConfigCalls).not.toContainEqual(newTunnel);
        expect((yield* link.linkState()).linkRevoked).toBe(false);
      }).pipe(computer.provide);
    });

    // regression: the 401 of a request that a turn-off had overtaken marked the link as
    // rejected, though the relay had answered for the link as it was before.
    it.effect("a paused computer's late 401 marks nothing after a turn-off", () => {
      const computer = makeComputer({
        secrets: pausedSecrets,
        tunnel: { refused: "plan_expired", retryIn: "5 minutes" },
      });

      return Effect.gen(function* () {
        const { link, recoveryEnded } = yield* startServer;
        yield* recoveryEnded;
        computer.relay.tunnel = "unauthorized";
        const late = computer.hold(TUNNEL);
        yield* computer.advance("5 minutes");
        yield* computer.requested(TUNNEL);
        yield* computer.requested(TUNNEL);

        computer.relay.plan = heldAsOff;
        expect((yield* link.syncRemoteControl()).remoteControl).toBe("off");
        yield* late;
        yield* recoveryEnded;
        expect(yield* link.linkState()).toMatchObject({ linkRevoked: false, remoteControl: "off" });
      }).pipe(computer.provide);
    });

    // regression: the plan read confirmed "off" through the sync, which read the plan again
    // for a computer that a registration had paused meanwhile, and waited for itself.
    it.effect(
      "a plan read that confirms off for a computer a registration paused meanwhile ends",
      () => {
        const computer = makeComputer({ secrets: onSecrets });

        return Effect.gen(function* () {
          const { link } = yield* startServer;
          yield* computer.requested(PLAN);

          // The relay holds the computer as off, and a client asks the computer to check.
          computer.relay.plan = heldAsOff;
          computer.pausedAsNextStateCheckBegins();
          yield* computer.advance("10 seconds");
          const state = yield* link.checkPlan();

          expect(state.remoteControl).toBe("paused");
          // The confirmation ran the state check alone: a paused computer registers nothing.
          expect(computer.asked()).toEqual([PLAN, PLAN]);
          // The plan read gave its turn back: the next one runs.
          yield* computer.advance("10 seconds");
          yield* link.syncRemoteControl();
          expect(computer.asked(PLAN)).toHaveLength(3);
        }).pipe(computer.provide);
      },
    );

    // regression: a cleanup that failed after the mark left a paused computer that never
    // asked for its tunnel again.
    it.effect(
      "a pause whose cleanup fails still asks again at the relay's time, and the next registration finishes it",
      () => {
        const computer = makeComputer({
          secrets: onSecrets,
          tunnel: { refused: "plan_expired", retryIn: "1 hour" },
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const { link } = yield* startServer;
          yield* computer.requested(PLAN);

          computer.failNextRemoval(CLOUD_ENDPOINT_RUNTIME_CONFIG);
          const failed = yield* link.registerManagedTunnelRecovery(ORIGIN).pipe(Effect.flip);
          expect(failed._tag).toBe("SecretStoreRemoveError");
          // The mark is the truth, though the tunnel config is still there.
          expect((yield* link.linkState()).remoteControl).toBe("paused");
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);

          expect(yield* link.registerManagedTunnelRecovery(ORIGIN)).toEqual({
            status: "not_linked",
          });
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(false);

          yield* computer.advance("59 minutes");
          yield* computer.advance("59 seconds");
          expect(computer.asked(TUNNEL)).toHaveLength(0);
          yield* computer.advance("1 second");
          yield* computer.requested(TUNNEL);
          expect(computer.asked(TUNNEL)).toHaveLength(1);
        }).pipe(computer.provide);
      },
    );

    // regression: a turn-on that waited for the paused computer's tunnel made a fresh link
    // when the wait ended, though the user had turned the computer off meanwhile.
    it.effect("a turn-off after a turn-on that waits for the tunnel wins: no link is made", () => {
      const computer = makeComputer({
        secrets: pausedSecrets,
        tunnel: { refused: "plan_expired", retryIn: "1 day" },
      });
      const { values } = computer;

      return Effect.gen(function* () {
        const { link, recoveryEnded } = yield* startServer;
        yield* recoveryEnded;

        // `bottega connect remote on`: the computer asks for its tunnel, and the relay has
        // not answered.
        const late = computer.hold(TUNNEL);
        const turnOn = yield* link.turnOnRemoteControl().pipe(Effect.exit, Effect.forkChild);
        yield* computer.requested(TUNNEL);
        yield* computer.requested(TUNNEL);

        // Then the user turns the computer off.
        computer.relay.plan = heldAsOff;
        expect((yield* link.syncRemoteControl()).remoteControl).toBe("off");

        // The relay refuses the request that was on its way, and the turn-on ends.
        computer.relay.tunnel = "remote_control_off";
        yield* late;
        expect(Exit.isFailure(yield* Fiber.join(turnOn))).toBe(true);

        expect(computer.asked(LINK)).toHaveLength(0);
        expect(yield* link.linkState()).toMatchObject({
          managedTunnelActive: false,
          remoteControl: "off",
        });
        expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");
      }).pipe(computer.provide);
    });
  });
}
