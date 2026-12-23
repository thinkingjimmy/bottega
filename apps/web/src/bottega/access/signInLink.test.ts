/**
 * [INPUT]: The real relay client and link steps, a fake relay and host behind fetch, and the host's relay-client RPC.
 * [OUTPUT]: Checks what the sign-in link sends for each relay answer: who is asked to install and how often, which link is made, which token it carries after the install prompt, and when the reservation is released.
 * [POS]: Unit coverage for signInLink.ts, at the HTTP boundary of the relay and the host.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopBridge } from "@t3tools/contracts/ipc";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { RelayWebClientId } from "@t3tools/contracts/relay";
import {
  AVAILABLE_CONNECTION_STATE,
  EnvironmentRegistry,
  EnvironmentSupervisor,
  type PreparedConnection,
  PrimaryConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { layerRemoteHttpClient, type RpcSession } from "@t3tools/client-runtime/rpc";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import {
  readRelayClientInstallDialogState,
  resetRelayClientInstallDialogForTests,
  respondToRelayClientInstallConfirmation,
  subscribeRelayClientInstallDialog,
} from "../../cloud/relayClientInstallDialog";
import { toastManager } from "~/components/ui/toast";
import { __resetDesktopPrimaryAuthForTests } from "../../environments/primary/desktopAuth";
import { linkEnvironmentAtSignIn } from "./signInLink";

// The real manager only buffers in memory; the spy counts what the sign-in link shows.
const toastAdd = vi.spyOn(toastManager, "add");

const RELAY = "https://relay.example.test";
const HOST = "http://127.0.0.1:3000";
const ENVIRONMENT_ID = EnvironmentId.make("environment-1");
const REQUEST_ID = "rcr_0123456789abcdef0123";

const base64Url = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A session token as Clerk issues it: a JWT whose subject is the account. Never verified here. */
const sessionToken = (account: string, issue: number) =>
  `${base64Url({ alg: "RS256", typ: "JWT" })}.${base64Url({ sub: account, jti: `issue-${issue}` })}.${base64Url("signature")}`;

/** The token the controller read before the sign-in link started. */
const TOKEN_BEFORE_PROMPT = sessionToken("user-1", 1);
const TOKEN_AFTER_PROMPT = sessionToken("user-1", 2);

/** What the relay answers a link it refuses: for its reservation, or for the account's plan. */
const LINK_REFUSALS = {
  reservation: {
    status: 409,
    body: {
      _tag: "RelayRemoteControlReservationInvalidError",
      code: "remote_control_reservation_invalid",
      traceId: "trace-1",
    },
  },
  planExpired: {
    status: 403,
    body: {
      _tag: "RelayPlanExpiredError",
      code: "plan_expired",
      expiredAt: "2026-08-20T12:00:00.000Z",
      traceId: "trace-1",
    },
  },
  planFull: {
    status: 403,
    body: {
      _tag: "RelayPlanFullError",
      code: "plan_full",
      limit: 1,
      computersOn: [{ environmentId: "environment-2", name: "Studio Mac" }],
      traceId: "trace-1",
    },
  },
} as const;

interface Scenario {
  readonly reservation: "open" | "closed";
  /** What happens when the tunnel program is missing; without it the program is installed already. */
  readonly install?: "cancelled" | "fails" | "succeeds";
  /** The relay refuses the link that names the reservation, for this reason. */
  readonly refuseReservedLink?: keyof typeof LINK_REFUSALS;
  /** The token the session hands out after the install step; "fails" when the read rejects. */
  readonly tokenAfterPrompt?: string | null | "fails";
}

const AVAILABLE = {
  status: "available",
  executablePath: "cloudflared",
  source: "managed",
  version: "2026.6.0",
} as const;

/**
 * The fake relay and host, and the user at the install prompt. `seen` has one line per request
 * that reached the relay, the host, or the host's relay-client RPC. The token from before the
 * prompt ends its life when the prompt opens: the relay rejects it from then on.
 */
function fakeBoundaries(scenario: Scenario) {
  const seen: Array<string> = [];
  const rejected: Array<string> = [];
  const releaseTokens: Array<string | null> = [];
  const linkBodies: Array<Record<string, unknown>> = [];
  let prompts = 0;
  subscribeRelayClientInstallDialog(() => {
    if (readRelayClientInstallDialogState().status !== "confirming") return;
    prompts += 1;
    // The dialog publishes "confirming" before it can take an answer.
    queueMicrotask(() => respondToRelayClientInstallConfirmation(scenario.install !== "cancelled"));
  });

  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const where = url.origin === RELAY ? "relay" : "host";
    const line = `${where} ${request.method} ${url.pathname}`;
    seen.push(line);
    if (where === "host") {
      return url.pathname === "/api/connect/link-proof"
        ? Response.json("proof-1")
        : Response.json({ ok: true, endpointRuntimeStatus: null });
    }
    if (request.method === "DELETE") releaseTokens.push(request.headers.get("authorization"));
    if (prompts > 0 && request.headers.get("authorization") === `Bearer ${TOKEN_BEFORE_PROMPT}`) {
      rejected.push(line);
      return Response.json(
        {
          _tag: "RelayAuthInvalidError",
          code: "auth_invalid",
          reason: "invalid_bearer",
          traceId: "trace-expired",
        },
        { status: 401 },
      );
    }
    if (url.pathname.endsWith("/remote-control-reservation")) {
      return Response.json(
        scenario.reservation === "open"
          ? { decision: "open", requestId: REQUEST_ID, expiresAt: "2026-08-25T12:15:00.000Z" }
          : { decision: "closed" },
      );
    }
    if (request.method === "DELETE") return Response.json({ ok: true });
    if (url.pathname === "/v1/client/environment-link-challenges") {
      return Response.json({ challenge: "challenge-1", expiresAt: "2026-08-25T12:05:00.000Z" });
    }
    const body = (await request.json()) as Record<string, unknown>;
    linkBodies.push(body);
    const managed = body["managedTunnelsEnabled"] === true;
    if (managed && scenario.refuseReservedLink) {
      const refusal = LINK_REFUSALS[scenario.refuseReservedLink];
      return Response.json(refusal.body, { status: refusal.status });
    }
    return Response.json({
      ok: true,
      cloudUserId: "user-1",
      environmentId: ENVIRONMENT_ID,
      endpoint: {
        httpBaseUrl: HOST,
        wsBaseUrl: "ws://127.0.0.1:3000",
        providerKind: managed ? "cloudflare_tunnel" : "manual",
      },
      endpointRuntime: null,
      relayIssuer: RELAY,
      environmentCredential: "credential-1",
      cloudMintPublicKey: "mint-key-1",
    });
  };

  const layerRegistry = Layer.effect(
    EnvironmentRegistry.EnvironmentRegistry,
    Effect.gen(function* () {
      const client = {
        [WS_METHODS.cloudGetRelayClientStatus]: () =>
          Effect.sync(() => {
            seen.push("host rpc relay-client-status");
            return scenario.install === undefined
              ? AVAILABLE
              : { status: "missing", version: "2026.6.0" };
          }),
        [WS_METHODS.cloudInstallRelayClient]: () =>
          scenario.install === "succeeds"
            ? Stream.make({ type: "complete", status: AVAILABLE })
            : Stream.fail(new Error("install broke")),
      } as unknown as RpcSession["client"];
      const target = new PrimaryConnectionTarget({
        environmentId: ENVIRONMENT_ID,
        label: "Desktop",
        httpBaseUrl: HOST,
        wsBaseUrl: "ws://127.0.0.1:3000",
      });
      const supervisor = EnvironmentSupervisor.EnvironmentSupervisor.of({
        target,
        state: yield* SubscriptionRef.make(AVAILABLE_CONNECTION_STATE),
        session: yield* SubscriptionRef.make(
          Option.some<RpcSession>({
            client,
            initialConfig: Effect.never,
            subscribeServerConfig: (input = {}) => client.subscribeServerConfig(input),
            ready: Effect.void,
            probe: Effect.void,
            inboundFrames: Effect.succeed(0),
            awaitingReply: Effect.succeed(false),
            closed: Effect.never,
          }),
        ),
        prepared: yield* SubscriptionRef.make(
          Option.some<PreparedConnection>({
            environmentId: ENVIRONMENT_ID,
            label: "Desktop",
            httpBaseUrl: HOST,
            socketUrl: "ws://127.0.0.1:3000/ws",
            httpAuthorization: { _tag: "Bearer", token: "desktop-bearer-token" },
            target,
          }),
        ),
        connect: Effect.void,
        disconnect: Effect.void,
        retryNow: Effect.void,
      } satisfies EnvironmentSupervisor.EnvironmentSupervisor["Service"]);
      return EnvironmentRegistry.EnvironmentRegistry.of({
        run: <A, E, R>(_environmentId: EnvironmentId, effect: Effect.Effect<A, E, R>) =>
          Effect.provideService(effect, EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
        runStream: <A, E, R>(_environmentId: EnvironmentId, stream: Stream.Stream<A, E, R>) =>
          Stream.provideService(stream, EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);
    }),
  );

  return {
    seen,
    rejected,
    releaseTokens,
    linkBodies,
    prompts: () => prompts,
    fetchMock,
    layerRegistry,
  };
}

const signIn = Effect.fn(function* (scenario: Scenario) {
  const boundaries = fakeBoundaries(scenario);
  vi.stubGlobal("fetch", boundaries.fetchMock);
  vi.stubGlobal("window", {
    location: { origin: "bottega://app" },
    desktopBridge: {
      getLocalEnvironmentBearerToken: vi.fn().mockResolvedValue("desktop-bearer-token"),
    } as unknown as DesktopBridge,
  });
  const layerHttp = layerRemoteHttpClient(globalThis.fetch);
  const readings: Array<string> = [];
  const outcome = yield* linkEnvironmentAtSignIn({
    target: { environmentId: ENVIRONMENT_ID },
    clerkToken: TOKEN_BEFORE_PROMPT,
    freshClerkToken: async () => {
      if (scenario.tokenAfterPrompt === "fails") throw new Error("session ended");
      return scenario.tokenAfterPrompt === undefined
        ? TOKEN_AFTER_PROMPT
        : scenario.tokenAfterPrompt;
    },
    onRemoteControl: (reading) => readings.push(reading),
  }).pipe(
    Effect.result,
    Effect.provide(
      Layer.mergeAll(
        layerHttp,
        boundaries.layerRegistry,
        ManagedRelay.layer({ relayUrl: RELAY, clientId: RelayWebClientId }).pipe(
          Layer.provideMerge(
            Layer.succeed(
              ManagedRelay.ManagedRelayDpopSigner,
              ManagedRelay.ManagedRelayDpopSigner.of({
                thumbprint: Effect.succeed("thumbprint"),
                createProof: () => Effect.succeed("dpop-proof"),
              }),
            ),
          ),
          Layer.provide(layerHttp),
        ),
      ),
    ),
  );
  return {
    remoteControl: outcome._tag === "Success" ? outcome.success : "failed",
    readings,
    installPrompts: boundaries.prompts(),
    seen: boundaries.seen,
    rejected: boundaries.rejected,
    releaseTokens: boundaries.releaseTokens,
    linkBodies: boundaries.linkBodies,
  };
});

const RELEASE = `relay DELETE /v1/client/environment-links/${ENVIRONMENT_ID}/remote-control-reservation/${REQUEST_ID}`;
const INSTALL_CHECK = "host rpc relay-client-status";
const installChecks = (seen: ReadonlyArray<string>) =>
  seen.filter((line) => line === INSTALL_CHECK).length;

beforeEach(() => {
  vi.stubEnv("VITE_T3CODE_RELAY_URL", RELAY);
  toastAdd.mockClear();
});

afterEach(() => {
  resetRelayClientInstallDialogForTests();
  __resetDesktopPrimaryAuthForTests();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sign-in link", () => {
  it.effect("a closed answer joins without a tunnel and never asks about the tunnel program", () =>
    Effect.gen(function* () {
      const result = yield* signIn({ reservation: "closed", install: "cancelled" });

      expect(result.remoteControl).toBe("off");
      expect(result.readings).toEqual(["off"]);
      expect(result.linkBodies).toEqual([
        expect.objectContaining({ managedTunnelsEnabled: false, proof: "proof-1" }),
      ]);
      expect(result.linkBodies[0]).not.toHaveProperty("remoteControlReservationId");
      expect(installChecks(result.seen)).toBe(0);
      expect(result.installPrompts).toBe(0);
    }),
  );

  it.effect.each([
    { name: "the tunnel program is there already", scenario: {} },
    // The user takes long enough at the prompt for the first token to end its life.
    { name: "the user installs the tunnel program", scenario: { install: "succeeds" } },
  ] as const)("an open answer links with the reservation's id: $name", ({ scenario }) =>
    Effect.gen(function* () {
      const result = yield* signIn({ reservation: "open", ...scenario });

      expect(result.remoteControl).toBe("on");
      expect(result.readings).toEqual(["on"]);
      // The tunnel program is checked once, and only after the relay reserved the turn-on.
      expect(installChecks(result.seen)).toBe(1);
      expect(result.seen.findIndex((line) => line.endsWith("/remote-control-reservation"))).toBe(0);
      expect(result.linkBodies).toEqual([
        expect.objectContaining({
          managedTunnelsEnabled: true,
          remoteControlReservationId: REQUEST_ID,
        }),
      ]);
      expect(result.seen).not.toContain(RELEASE);
      expect(result.rejected).toEqual([]);
    }),
  );

  it.effect.each([
    // The user knows they cancelled: no toast.
    { name: "a cancelled install", install: "cancelled", toasts: 0 },
    { name: "a failed install", install: "fails", toasts: 1 },
  ] as const)(
    "$name releases the reservation by its id and joins without a tunnel",
    ({ install, toasts }) =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open", install });

        expect(result.installPrompts).toBe(1);
        expect(result.remoteControl).toBe("off");
        expect(result.readings).toEqual(["on", "off"]);
        expect(result.seen).toContain(RELEASE);
        expect(result.linkBodies).toEqual([
          expect.objectContaining({ managedTunnelsEnabled: false }),
        ]);
        // The token from before the prompt is past its life: every request after the prompt
        // carried the new one.
        expect(result.rejected).toEqual([]);
        expect(toastAdd).toHaveBeenCalledTimes(toasts);
        if (toasts > 0) {
          expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ type: "warning" }));
        }
      }),
  );

  it.effect.each([
    { name: "cannot be read", tokenAfterPrompt: "fails" },
    { name: "is missing", tokenAfterPrompt: null },
    { name: "belongs to another account", tokenAfterPrompt: sessionToken("user-2", 1) },
  ] as const)(
    "a token after the install step that $name links nothing and gives the reservation back",
    ({ tokenAfterPrompt }) =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open", tokenAfterPrompt });

        expect(result.remoteControl).toBe("failed");
        expect(result.linkBodies).toEqual([]);
        // One release, with the token that got the reservation: the account's other computers
        // do not wait for the expiry, and another account's token is never sent for it.
        expect(result.seen.filter((line) => line === RELEASE)).toHaveLength(1);
        expect(result.releaseTokens).toEqual([`Bearer ${TOKEN_BEFORE_PROMPT}`]);
      }),
  );

  // The reservation that the relay refused is gone already. A plan refuses with the
  // reservation still valid, so it is given back for the account's other computers.
  it.effect.each([
    { refusal: "reservation", releases: 0 },
    { refusal: "planExpired", releases: 1 },
    { refusal: "planFull", releases: 1 },
  ] as const)(
    "a link the relay refuses ($refusal) falls back to a link without a tunnel",
    ({ refusal, releases }) =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open", refuseReservedLink: refusal });

        expect(result.remoteControl).toBe("off");
        expect(result.readings).toEqual(["on", "off"]);
        expect(result.linkBodies.map((body) => body["managedTunnelsEnabled"])).toEqual([
          true,
          false,
        ]);
        expect(result.seen.filter((line) => line === RELEASE)).toHaveLength(releases);
      }),
  );
});
