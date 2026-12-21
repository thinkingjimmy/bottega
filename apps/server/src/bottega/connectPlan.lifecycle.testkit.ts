/**
 * [INPUT]: The harness of CloudLink.lifecycle.test.ts (the real CloudLink and EnvironmentAuth services over an in-memory secret store, a fake relay and a fake connector), the tunnel recovery of cloud/managedTunnelStartup.ts wired as the server's start wires it, and a test clock.
 * [OUTPUT]: describeConnectPlanLifecycle: the suite that file runs for the account's plan.
 * [POS]: Proves through the link service that a computer pauses when its plan ends, keeps its link and its wish, refuses every Connect entrance and leaves local access alone; that it asks for its tunnel at the relay's time and comes back by itself; that "off" stays off; and that a relay which cannot be asked, or has no billing, changes nothing. connectPlanTimers.test.ts covers the timing rules.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect's Crypto has no generateKeyPairSync.
import * as NodeCrypto from "node:crypto";

import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import type { RelayEnvironmentPlanResponse } from "@t3tools/contracts";
import type { RelayManagedEndpointRuntimeConfig } from "@t3tools/contracts/relay";
import {
  RELAY_HEALTH_REQUEST_TYP,
  RELAY_MINT_REQUEST_TYP,
  signRelayJwt,
} from "@t3tools/shared/relayJwt";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import type * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import type { HttpClientRequest } from "effect/http";

import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import * as CloudLink from "../cloud/CloudLink.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  CLOUD_MINT_PUBLIC_KEY,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import {
  makeManagedTunnelRecovery,
  managedTunnelStartupAction,
} from "../cloud/managedTunnelStartup.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControl.ts";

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
  | "unreachable";

const unreachable = () => new Response("unavailable", { status: 503 });
const refusal = (body: Record<string, unknown>, status: number) =>
  Response.json({ traceId: "trace-plan", ...body }, { status });

/**
 * The relay of one computer. A test sets what it answers; `nowMillis` is the test clock's
 * time when the relay makes `retryAt`, as the real relay adds its interval to its own clock.
 */
const makeRelay = (initial: {
  readonly plan?: RelayEnvironmentPlanResponse | "unreachable";
  readonly tunnel?: TunnelAnswer;
}) => {
  const relay = {
    plan: initial.plan ?? plan("trial"),
    tunnel: initial.tunnel ?? ({ tunnel: newTunnel } as TunnelAnswer),
    nowMillis: 0,
  };
  const requests: Array<HttpClientRequest.HttpClientRequest> = [];
  const tunnelAnswer = () => {
    const answer = relay.tunnel;
    if (answer === "unreachable") return unreachable();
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
      return relay.plan === "unreachable" ? unreachable() : Response.json(relay.plan);
    }
    // A registration and a link ask the same place decision as a recovery.
    if (path.endsWith("/tunnel") || path.endsWith("/tunnel/recovery") || path.endsWith("-links")) {
      const answer = tunnelAnswer();
      return answer.ok && !path.endsWith("/tunnel") ? Response.json({ status: "ready" }) : answer;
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
      .map((request) => `${request.method} ${new URL(request.url).pathname}`);
    return line === undefined ? lines : lines.filter((entry) => entry === line);
  };
  return { relay, requests, respond, asked };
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

/**
 * What the server's start does for the plan: it makes the tunnel recovery and hands it to
 * the link service, which then reads the plan or asks for the tunnel of a paused computer.
 * Returns the recovery, as the connector asks for it when its tunnel is gone.
 */
const startServer = Effect.gen(function* () {
  const link = yield* CloudLink.CloudLink;
  const recover = yield* makeManagedTunnelRecovery({
    recover: (config: RelayManagedEndpointRuntimeConfig) =>
      link.recoverManagedTunnel(ORIGIN, config, { retryRuntimeFailures: true }),
    isRetryable: (error) =>
      CloudLink.shouldRetryCloudLink(error) && error._tag !== "CloudLinkEndpointUnavailableError",
    plan: link.planStartup.recoveryGate,
  });
  // The server logs a recovery that failed and goes on.
  const recoverManagedTunnel = (config: RelayManagedEndpointRuntimeConfig) =>
    recover(config).pipe(Effect.orElseSucceed(() => false));
  yield* link.planStartup.start(recoverManagedTunnel);
  return { link, recoverManagedTunnel };
});

export function describeConnectPlanLifecycle<HarnessError>(
  harness: LifecycleHarness<HarnessError>,
) {
  const { makeMemorySecretStore, provideReleaseHarness } = harness;

  /** One computer with its relay and its connector, and a queue of the requests to `line`. */
  const makeComputer = (input: {
    readonly secrets: Iterable<readonly [string, string]>;
    readonly plan?: RelayEnvironmentPlanResponse | "unreachable";
    readonly tunnel?: TunnelAnswer;
    readonly awaits?: string;
  }) => {
    const { store, values } = makeMemorySecretStore(input.secrets);
    const { relay, requests, respond, asked } = makeRelay(input);
    const applyConfigCalls: Array<unknown> = [];
    const awaited = Effect.runSync(Queue.unbounded<void>());
    const provide = provideReleaseHarness({
      store,
      applyConfigCalls,
      requests,
      respond,
      onRequest: (request) =>
        `${request.method} ${new URL(request.url).pathname}` === input.awaits
          ? Effect.asVoid(Queue.offer(awaited, undefined))
          : Effect.void,
    });
    /** Moves the test clock and the relay's clock, which makes `retryAt` from it. */
    const advance = (duration: Duration.Input) =>
      Effect.sync(() => {
        relay.nowMillis += Duration.toMillis(Duration.fromInputUnsafe(duration));
      }).pipe(Effect.andThen(TestClock.adjust(duration)));
    return {
      values,
      relay,
      asked,
      applyConfigCalls,
      provide,
      advance,
      /** Ends when the computer made a request to `awaits` that no earlier call saw. */
      nextRequest: Queue.take(awaited),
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
          awaits: TUNNEL,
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
          yield* computer.nextRequest;
          expect(computer.asked()).toEqual([TUNNEL]);
          expect((yield* link.linkState()).remoteControl).toBe("paused");
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");
          expect(computer.applyConfigCalls).toEqual([]);

          // One timer waits for the relay's time: no request before it, one at it.
          yield* computer.advance("59 minutes");
          yield* computer.advance("59 seconds");
          expect(computer.asked()).toEqual([TUNNEL]);
          yield* computer.advance("1 second");
          yield* computer.nextRequest;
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
          awaits: PLAN,
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const { link } = yield* startServer;
          expect((yield* link.linkState()).remoteControl).toBe("paused");

          // The user pays. The client saw the plan change and asks the host to check now.
          computer.relay.tunnel = { tunnel: newTunnel, planNextCheckAt: at("3 hours") };
          const state = yield* link.checkPlan();

          expect(state).toMatchObject({ managedTunnelActive: true, remoteControl: "on" });
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL]);
          expect(computer.applyConfigCalls).toEqual([newTunnel]);
          expect(text(values.get(CLOUD_ENDPOINT_RUNTIME_CONFIG))).toBe(newTunnelJson);
          expect(values.has(CLOUD_ENDPOINT_CONFIRMED_ORIGIN)).toBe(true);
          expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
          // A device of the account gets a session again.
          const phone = yield* connectPhone;
          expect(phone.token).toBeDefined();

          // The timer of the refusal is gone, and the recovery's answer named the time of
          // the next plan read: the end of the plan.
          yield* computer.advance("2 hours");
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL]);
          yield* computer.advance("1 hour");
          yield* computer.advance("2 seconds");
          yield* computer.nextRequest;
          expect(computer.asked()).toEqual([TUNNEL, TUNNEL, PLAN]);
          expect(yield* serverAuth.listConnectDevices()).toHaveLength(1);
        }).pipe(computer.provide);
      },
    );

    it.effect(
      "a plan without a place for the computer keeps it waiting until the relay's time",
      () => {
        const computer = makeComputer({
          secrets: onSecrets,
          tunnel: { refused: "plan_full", retryIn: "5 minutes" },
          awaits: TUNNEL,
        });
        const { values } = computer;

        return Effect.gen(function* () {
          const { link, recoverManagedTunnel } = yield* startServer;
          expect((yield* link.linkState()).remoteControl).toBe("on");

          // The connector lost its tunnel and asks for a new one. The plan read before it
          // says "trial", so the recovery is what hears that the plan is full.
          expect(yield* recoverManagedTunnel(oldTunnel)).toBe(false);
          yield* computer.nextRequest;
          expect(computer.asked()).toEqual([PLAN, PLAN, TUNNEL]);
          expect((yield* link.linkState()).remoteControl).toBe("paused");
          // It does not turn itself off: the wish stays, and it asks again.
          expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("managed");

          yield* computer.advance("4 minutes");
          expect(computer.asked(TUNNEL)).toHaveLength(1);
          yield* computer.advance("1 minute");
          yield* computer.nextRequest;
          expect(computer.asked(TUNNEL)).toHaveLength(2);
        }).pipe(computer.provide);
      },
    );

    it.effect("a paused computer that the account turned off is off, and waits no more", () => {
      const computer = makeComputer({
        secrets: pausedSecrets,
        tunnel: { refused: "plan_expired", retryIn: "5 minutes" },
      });
      const { values } = computer;

      return Effect.gen(function* () {
        const { link } = yield* startServer;
        expect((yield* link.linkState()).remoteControl).toBe("paused");

        // Another device turned this computer off, and the client asks the host to sync.
        computer.relay.tunnel = "remote_control_off";
        const state = yield* link.syncRemoteControl();

        expect(state).toMatchObject({ linked: true, linkRevoked: false, remoteControl: "off" });
        expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
        expect(text(values.get(CLOUD_CLI_DESIRED_LINK_SECRET))).toBe("publish_only");
        expect(text(values.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET))).toBe(
          "environment-credential",
        );
        // A payment does not turn it on: it asks for nothing.
        yield* computer.advance("24 hours");
        expect(computer.asked()).toEqual([TUNNEL, TUNNEL]);
      }).pipe(computer.provide);
    });

    it.effect(
      "a relay that cannot be asked changes nothing, and is asked again after a minute",
      () => {
        const computer = makeComputer({ secrets: onSecrets, plan: "unreachable", awaits: PLAN });
        const { values } = computer;

        return Effect.gen(function* () {
          const sessions = yield* SessionStore.SessionStore;
          const phone = yield* connectPhone;
          const { link } = yield* startServer;
          yield* computer.nextRequest;

          expect(computer.asked()).toEqual([PLAN]);
          expect((yield* link.linkState()).remoteControl).toBe("on");
          expect(computer.applyConfigCalls).toEqual([]);
          expect(values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
          expect((yield* sessions.verify(phone.token)).subject).toBe("cloud-connect");

          yield* computer.advance("59 seconds");
          expect(computer.asked()).toEqual([PLAN]);
          yield* computer.advance("1 second");
          yield* computer.nextRequest;
          expect(computer.asked()).toEqual([PLAN, PLAN]);
          expect((yield* link.linkState()).remoteControl).toBe("on");
        }).pipe(computer.provide);
      },
    );

    it.effect("a relay without billing changes nothing and gets no other request", () => {
      const computer = makeComputer({
        secrets: onSecrets,
        plan: { billing: "off", nextCheckAt: at("1 hour"), planNextCheckAt: at("1 hour") },
        awaits: PLAN,
      });
      const { values } = computer;

      return Effect.gen(function* () {
        const sessions = yield* SessionStore.SessionStore;
        const phone = yield* connectPhone;
        const { link, recoverManagedTunnel } = yield* startServer;
        yield* computer.nextRequest;

        expect(computer.asked()).toEqual([PLAN]);
        expect(yield* link.linkState()).toMatchObject({
          managedTunnelActive: true,
          remoteControl: "on",
        });
        expect(computer.applyConfigCalls).toEqual([]);
        expect(values.has(CLOUD_REMOTE_CONTROL_PAUSED)).toBe(false);
        expect((yield* sessions.verify(phone.token)).subject).toBe("cloud-connect");

        // The connector's recovery asks for no plan while billing is off.
        expect(yield* recoverManagedTunnel(oldTunnel)).toBe(true);
        expect(computer.asked()).toEqual([PLAN, TUNNEL]);

        // The one timer is for the planned start of billing, which the relay named.
        yield* computer.advance("59 minutes");
        expect(computer.asked(PLAN)).toHaveLength(1);
        yield* computer.advance("1 minute");
        yield* computer.advance("2 seconds");
        yield* computer.nextRequest;
        expect(computer.asked(PLAN)).toHaveLength(2);
      }).pipe(computer.provide);
    });

    it.effect("a start-up link that the plan refuses pauses a computer that holds a link", () => {
      // A clean shutdown of a CLI host drops the tunnel config and keeps the "managed" wish.
      const computer = makeComputer({
        secrets: memberSecrets,
        tunnel: { refused: "plan_expired" },
      });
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
    });

    it.effect(
      "the relay's notice makes the computer register and read its plan, once per 10 seconds",
      () => {
        const computer = makeComputer({
          secrets: onSecrets,
          plan: plan("expired"),
          tunnel: { refused: "plan_expired", retryIn: "1 hour" },
          awaits: PLAN,
        });
        const notice = (id: string) =>
          signedByRelay(RELAY_HEALTH_REQUEST_TYP, {
            jti: `notice-${id}-jti`,
            nonce: `notice-${id}-nonce`,
            scope: ["environment:check-state"],
          });

        return Effect.gen(function* () {
          const link = yield* CloudLink.CloudLink;
          // The plan ended a moment ago, and the relay tells the computer to check.
          const answer = yield* link.answerHealthRequest({ proof: yield* notice("1") });
          expect(answer.status).toBe("online");
          yield* computer.nextRequest;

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
  });
}
