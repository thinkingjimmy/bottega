/**
 * [INPUT]: The real relay client and link steps, a fake relay and host behind fetch, and the host's relay-client RPC.
 * [OUTPUT]: Checks what the sign-in link sends for each relay answer: who is asked to install, which link is made, and when the reservation is released.
 * [POS]: Unit coverage for signInLink.ts, at the HTTP boundary of the relay and the host.
 * [PROTOCOL]: Update this header when making changes.
 */
import { type DesktopBridge, EnvironmentId, WS_METHODS } from "@t3tools/contracts";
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

// The real manager only buffers in memory; the spy counts what the sign-in link shows.
const toastAdd = vi.spyOn(toastManager, "add");
import { __resetDesktopPrimaryAuthForTests } from "../../environments/primary/desktopAuth";
import { linkEnvironmentAtSignIn } from "./signInLink";

const RELAY = "https://relay.example.test";
const HOST = "http://127.0.0.1:3000";
const ENVIRONMENT_ID = EnvironmentId.make("environment-1");
const REQUEST_ID = "rcr_0123456789abcdef0123";

interface Scenario {
  readonly reservation: "open" | "closed";
  readonly relayClient?: "available" | "missing";
  readonly refuseReservedLink?: boolean;
  /** The user confirms the install prompt, and the install itself then fails. */
  readonly installFails?: boolean;
}

/** The user at the install prompt: counts how often it opens and answers it each time. */
function userAnswersInstallPrompts(confirmed: boolean) {
  let prompts = 0;
  subscribeRelayClientInstallDialog(() => {
    if (readRelayClientInstallDialogState().status !== "confirming") return;
    prompts += 1;
    // The dialog publishes "confirming" before it can take an answer.
    queueMicrotask(() => respondToRelayClientInstallConfirmation(confirmed));
  });
  return () => prompts;
}

/** One line per request that reached the fake relay, the fake host, or the host's relay-client RPC. */
function fakeBoundaries(scenario: Scenario) {
  const seen: Array<string> = [];
  const linkBodies: Array<Record<string, unknown>> = [];
  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const where = url.origin === RELAY ? "relay" : "host";
    seen.push(`${where} ${request.method} ${url.pathname}`);
    if (where === "host") {
      return url.pathname === "/api/connect/link-proof"
        ? Response.json("proof-1")
        : Response.json({ ok: true, endpointRuntimeStatus: null });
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
      return Response.json(
        {
          _tag: "RelayRemoteControlReservationInvalidError",
          code: "remote_control_reservation_invalid",
          traceId: "trace-1",
        },
        { status: 409 },
      );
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
            return scenario.relayClient === "missing"
              ? { status: "missing", version: "2026.6.0" }
              : {
                  status: "available",
                  executablePath: "cloudflared",
                  source: "managed",
                  version: "2026.6.0",
                };
          }),
        [WS_METHODS.cloudInstallRelayClient]: () =>
          scenario.installFails === true ? Stream.fail(new Error("install broke")) : Stream.empty,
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

  return { seen, linkBodies, fetchMock, layerRegistry };
}

const signIn = Effect.fn(function* (scenario: Scenario, options?: { readonly member?: boolean }) {
  const boundaries = fakeBoundaries(scenario);
  vi.stubGlobal("fetch", boundaries.fetchMock);
  vi.stubGlobal("window", {
    location: { origin: "bottega://app" },
    desktopBridge: {
      getLocalEnvironmentBearerToken: vi.fn().mockResolvedValue("desktop-bearer-token"),
    } as unknown as DesktopBridge,
  });
  const layerHttp = layerRemoteHttpClient(globalThis.fetch);
  // The failing install needs the user's confirmation first; every other scenario cancels.
  const installPrompts = userAnswersInstallPrompts(scenario.installFails === true);
  const readings: Array<string> = [];
  const remoteControl = yield* linkEnvironmentAtSignIn({
    target: { environmentId: ENVIRONMENT_ID },
    clerkToken: "clerk-token",
    member: options?.member ?? false,
    onRemoteControl: (reading) => readings.push(reading),
  }).pipe(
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
    remoteControl,
    readings,
    installPrompts: installPrompts(),
    seen: boundaries.seen,
    linkBodies: boundaries.linkBodies,
  };
});

const RESERVE = `relay POST /v1/client/environment-links/${ENVIRONMENT_ID}/remote-control-reservation`;
const RELEASE = `relay DELETE /v1/client/environment-links/${ENVIRONMENT_ID}/remote-control-reservation/${REQUEST_ID}`;
const INSTALL_CHECK = "host rpc relay-client-status";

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
      const result = yield* signIn({ reservation: "closed", relayClient: "missing" });

      expect(result.remoteControl).toBe("off");
      expect(result.readings).toEqual(["off"]);
      expect(result.linkBodies).toEqual([
        expect.objectContaining({ managedTunnelsEnabled: false, proof: "proof-1" }),
      ]);
      expect(result.linkBodies[0]).not.toHaveProperty("remoteControlReservationId");
      expect(result.seen).not.toContain(INSTALL_CHECK);
      expect(result.installPrompts).toBe(0);
    }),
  );

  it.effect("a closed answer leaves a computer that is already a member as it is", () =>
    Effect.gen(function* () {
      const result = yield* signIn({ reservation: "closed" }, { member: true });

      expect(result.remoteControl).toBe("off");
      expect(result.seen).toEqual([RESERVE]);
    }),
  );

  it.effect(
    "an open answer checks the tunnel program after the reservation and links with its id",
    () =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open" });

        expect(result.remoteControl).toBe("on");
        expect(result.readings).toEqual(["on"]);
        expect(result.seen.indexOf(RESERVE)).toBeLessThan(result.seen.indexOf(INSTALL_CHECK));
        expect(result.linkBodies).toEqual([
          expect.objectContaining({
            managedTunnelsEnabled: true,
            remoteControlReservationId: REQUEST_ID,
          }),
        ]);
        expect(result.seen).not.toContain(RELEASE);
      }),
  );

  it.effect(
    "a cancelled install releases the reservation by its id and joins without a tunnel",
    () =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open", relayClient: "missing" });

        expect(result.installPrompts).toBe(1);
        expect(result.remoteControl).toBe("off");
        expect(result.readings).toEqual(["on", "off"]);
        expect(result.seen).toContain(RELEASE);
        expect(result.linkBodies).toEqual([
          expect.objectContaining({ managedTunnelsEnabled: false }),
        ]);
        // The user knows they cancelled: no toast.
        expect(toastAdd).not.toHaveBeenCalled();
      }),
  );

  it.effect("a failed install joins with remote control off and says so in one toast", () =>
    Effect.gen(function* () {
      const result = yield* signIn({
        reservation: "open",
        relayClient: "missing",
        installFails: true,
      });

      expect(result.installPrompts).toBe(1);
      expect(result.remoteControl).toBe("off");
      expect(result.readings).toEqual(["on", "off"]);
      expect(result.seen).toContain(RELEASE);
      expect(result.linkBodies).toEqual([
        expect.objectContaining({ managedTunnelsEnabled: false }),
      ]);
      expect(toastAdd).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: "warning",
          title: "Remote control is off",
          description:
            "The connection helper could not be installed. Turn remote control on here to try again.",
        }),
      );
    }),
  );

  it.effect(
    "a link the relay refuses for its reservation falls back to a link without a tunnel",
    () =>
      Effect.gen(function* () {
        const result = yield* signIn({ reservation: "open", refuseReservedLink: true });

        expect(result.remoteControl).toBe("off");
        expect(result.readings).toEqual(["on", "off"]);
        expect(result.linkBodies.map((body) => body["managedTunnelsEnabled"])).toEqual([
          true,
          false,
        ]);
      }),
  );
});
