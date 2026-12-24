/**
 * [INPUT]: The real relay client and link steps, a fake relay and host behind fetch, and the host's relay-client RPC.
 * [OUTPUT]: Checks what a switch of remote control sends, and in which order: the connection helper before anything reaches the relay, the swap's id to the caller before the link and then in the link and in the host's configuration; and what a withdrawal sends and answers.
 * [POS]: Unit coverage for switchLink.ts, at the HTTP boundary of the relay and the host.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/bottega";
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
import { __resetDesktopPrimaryAuthForTests } from "../../environments/primary/desktopAuth";
import { switchRemoteControlHere, withdrawRemoteControlSwitch } from "./switchLink";

const RELAY = "https://relay.example.test";
const HOST = "http://127.0.0.1:3000";
const ENVIRONMENT_ID = EnvironmentId.make("environment-new");
const REPLACED_ID = EnvironmentId.make("environment-old");
const REQUEST_ID = "rcs_0123456789abcdef0123";
const TOKEN = "session-token-after-install";

interface Scenario {
  /** What happens when the connection helper is missing; without it the helper is installed already. */
  readonly install?: "cancelled" | "fails" | "succeeds";
  /** The relay's answer to the prepare request; a tag is one of its refusals. */
  readonly prepare?:
    | "RelayRemoteControlSwapNotFullError"
    | "RelayRemoteControlSwapReplacedNotOnError";
  readonly relayRefusesLink?: boolean;
  readonly hostRefusesConfig?: boolean;
  /** The relay's answer to the cancel request. */
  readonly cancel?: "not-pending" | "unavailable";
  /** The session cannot give a token. */
  readonly signedOut?: boolean;
}

const AVAILABLE = {
  status: "available",
  executablePath: "cloudflared",
  source: "managed",
  version: "2026.6.0",
} as const;

const SWAP = `/v1/client/environment-links/${ENVIRONMENT_ID}/remote-control-swap`;
const INSTALL_CHECK = "host rpc relay-client-status";
const PREPARE = `relay POST ${SWAP}`;
const CANCEL = `relay DELETE ${SWAP}/${REQUEST_ID}`;
const LINK = "relay POST /v1/client/environment-links";
const HOST_CONFIG = "host POST /api/connect/relay-config";

/**
 * The fake relay and host, and the user at the install prompt. `seen` has one line per request
 * that reached the relay, the host, or the host's relay-client RPC; `bodies` has what each
 * JSON request carried.
 */
const scenarioSeen: { current: Array<string> | null } = { current: null };

function fakeBoundaries(scenario: Scenario) {
  const seen: Array<string> = [];
  scenarioSeen.current = seen;
  const bodies = new Map<string, Record<string, unknown>>();
  subscribeRelayClientInstallDialog(() => {
    if (readRelayClientInstallDialogState().status !== "confirming") return;
    // The dialog publishes "confirming" before it can take an answer.
    queueMicrotask(() => respondToRelayClientInstallConfirmation(scenario.install !== "cancelled"));
  });
  const refusal = (tag: string, code: string) =>
    Response.json({ _tag: tag, code, traceId: "trace-1" }, { status: 409 });

  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const where = url.origin === RELAY ? "relay" : "host";
    const line = `${where} ${request.method} ${url.pathname}`;
    seen.push(line);
    if (request.method === "POST" && request.headers.get("content-type")?.includes("json")) {
      bodies.set(line, (await request.clone().json()) as Record<string, unknown>);
    }
    if (where === "host") {
      if (url.pathname === "/api/connect/link-proof") return Response.json("proof-1");
      return scenario.hostRefusesConfig
        ? Response.json(
            { _tag: "EnvironmentHttpInternalServerError", message: "no" },
            { status: 500 },
          )
        : Response.json({ ok: true, endpointRuntimeStatus: null });
    }
    if (line === PREPARE) {
      if (scenario.prepare === "RelayRemoteControlSwapNotFullError") {
        return refusal(scenario.prepare, "remote_control_swap_not_full");
      }
      if (scenario.prepare === "RelayRemoteControlSwapReplacedNotOnError") {
        return refusal(scenario.prepare, "remote_control_swap_replaced_not_on");
      }
      return Response.json({ requestId: REQUEST_ID, expiresAt: "2026-08-25T12:15:00.000Z" });
    }
    if (request.method === "DELETE") {
      return scenario.cancel === "unavailable"
        ? new Response("unavailable", { status: 503 })
        : Response.json({ ok: scenario.cancel !== "not-pending" });
    }
    if (url.pathname === "/v1/client/environment-link-challenges") {
      return Response.json({ challenge: "challenge-1", expiresAt: "2026-08-25T12:05:00.000Z" });
    }
    if (scenario.relayRefusesLink) {
      return refusal("RelayRemoteControlSwapInvalidError", "remote_control_swap_invalid");
    }
    return Response.json({
      ok: true,
      cloudUserId: "user-1",
      environmentId: ENVIRONMENT_ID,
      endpoint: {
        httpBaseUrl: "https://tunnel.example.test",
        wsBaseUrl: "wss://tunnel.example.test",
        providerKind: "cloudflare_tunnel",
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
            seen.push(INSTALL_CHECK);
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

  return { seen, bodies, fetchMock, layerRegistry };
}

/** Runs one request of the switch against the fake relay and host. */
const against = <A, E, R>(
  scenario: Scenario,
  request: (freshClerkToken: () => Promise<string | null>) => Effect.Effect<A, E, R>,
) => {
  const boundaries = fakeBoundaries(scenario);
  vi.stubGlobal("fetch", boundaries.fetchMock);
  vi.stubGlobal("window", {
    location: { origin: "bottega://app" },
    desktopBridge: {
      getLocalEnvironmentBearerToken: vi.fn().mockResolvedValue("desktop-bearer-token"),
    } as unknown as DesktopBridge,
  });
  const layerHttp = layerRemoteHttpClient(globalThis.fetch);
  const freshClerkToken = async () => {
    boundaries.seen.push("session token");
    return scenario.signedOut ? null : TOKEN;
  };
  return request(freshClerkToken).pipe(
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
    Effect.map((outcome) => ({
      outcome,
      seen: boundaries.seen,
      bodies: boundaries.bodies,
      relay: boundaries.seen.filter((line) => line.startsWith("relay ")),
    })),
  );
};

const PREPARED = `caller hears ${REQUEST_ID}`;

const switchHere = (scenario: Scenario) =>
  against(scenario, (freshClerkToken) =>
    switchRemoteControlHere({
      target: { environmentId: ENVIRONMENT_ID },
      replacedEnvironmentId: REPLACED_ID,
      freshClerkToken,
      // Recorded among the requests, so its place in their order shows.
      onPrepared: (requestId) => void scenarioSeen.current?.push(`caller hears ${requestId}`),
    }),
  );

const withdraw = (scenario: Scenario) =>
  against(scenario, (freshClerkToken) =>
    withdrawRemoteControlSwitch({
      environmentId: ENVIRONMENT_ID,
      requestId: REQUEST_ID as RelayRemoteControlSwapId,
      freshClerkToken,
    }),
  );

beforeEach(() => {
  vi.stubEnv("VITE_T3CODE_RELAY_URL", RELAY);
});

afterEach(() => {
  resetRelayClientInstallDialogForTests();
  __resetDesktopPrimaryAuthForTests();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("switch remote control to this computer", () => {
  it.effect.each([
    { name: "the connection helper is there already", scenario: {} },
    { name: "the user installs the connection helper", scenario: { install: "succeeds" } },
  ] as const)("prepares after the helper and links with the swap's id: $name", ({ scenario }) =>
    Effect.gen(function* () {
      const result = yield* switchHere(scenario);

      expect(result.outcome).toMatchObject({
        _tag: "Success",
        success: { outcome: "linked" },
      });
      // Local first, then a token read after the install, then the relay. The caller hears
      // the swap's id before the link is sent, so it can withdraw the swap whatever follows.
      expect(result.seen).toEqual([
        INSTALL_CHECK,
        "session token",
        PREPARE,
        PREPARED,
        "relay POST /v1/client/environment-link-challenges",
        "host POST /api/connect/link-proof",
        LINK,
        HOST_CONFIG,
      ]);
      expect(result.bodies.get(PREPARE)).toEqual({ replacedEnvironmentId: REPLACED_ID });
      // The relay links on a full account for this id, and the computer confirms with it.
      expect(result.bodies.get(LINK)).toMatchObject({
        managedTunnelsEnabled: true,
        remoteControlSwapId: REQUEST_ID,
      });
      expect(result.bodies.get(HOST_CONFIG)).toMatchObject({ remoteControlSwapId: REQUEST_ID });
    }),
  );

  it.effect("a cancelled install sends nothing to the relay and is not a failure", () =>
    Effect.gen(function* () {
      const result = yield* switchHere({ install: "cancelled" });

      // The caller stays silent: the user knows why nothing happened.
      expect(result.outcome).toMatchObject({
        _tag: "Success",
        success: { outcome: "install-cancelled" },
      });
      expect(result.relay).toEqual([]);
    }),
  );

  it.effect("a failed install sends nothing to the relay", () =>
    Effect.gen(function* () {
      const result = yield* switchHere({ install: "fails" });

      expect(result.outcome._tag).toBe("Failure");
      expect(result.relay).toEqual([]);
    }),
  );

  it.effect("an account with room again turns on the ordinary way: nothing is linked here", () =>
    Effect.gen(function* () {
      const result = yield* switchHere({ prepare: "RelayRemoteControlSwapNotFullError" });

      expect(result.outcome).toMatchObject({ _tag: "Success", success: { outcome: "not-full" } });
      expect(result.relay).toEqual([PREPARE]);
    }),
  );

  it.effect("a refused prepare fails with the relay's reason and links nothing", () =>
    Effect.gen(function* () {
      const result = yield* switchHere({ prepare: "RelayRemoteControlSwapReplacedNotOnError" });

      expect(result.outcome).toMatchObject({
        _tag: "Failure",
        failure: {
          message: expect.stringContaining(
            "Remote control is no longer on for the computer you chose.",
          ),
        },
      });
      expect(result.relay).toEqual([PREPARE]);
    }),
  );

  it.effect.each([
    { name: "the relay refuses the link", scenario: { relayRefusesLink: true } },
    { name: "the computer refuses its configuration", scenario: { hostRefusesConfig: true } },
  ] as const)(
    "a link that fails leaves the swap to the caller, which heard its id: $name",
    ({ scenario }) =>
      Effect.gen(function* () {
        const result = yield* switchHere(scenario);

        expect(result.outcome._tag).toBe("Failure");
        expect(result.seen).toContain(PREPARED);
        // The withdrawal is the caller's, with a token of its own and until the relay answers.
        expect(result.relay).not.toContain(CANCEL);
      }),
  );
});

describe("withdraw a switch of remote control", () => {
  it.effect.each([
    { name: "the relay withdraws the swap", scenario: {}, answer: "withdrawn" },
    {
      name: "the swap was confirmed or had ended",
      scenario: { cancel: "not-pending" },
      answer: "not-pending",
    },
  ] as const)("reads a token, cancels by the swap's id, and says: $name", ({ scenario, answer }) =>
    Effect.gen(function* () {
      const result = yield* withdraw(scenario);

      expect(result.outcome).toMatchObject({ _tag: "Success", success: answer });
      expect(result.seen).toEqual(["session token", CANCEL]);
    }),
  );

  it.effect("fails when the relay gives no answer, so the caller keeps the swap", () =>
    Effect.gen(function* () {
      const result = yield* withdraw({ cancel: "unavailable" });

      expect(result.outcome._tag).toBe("Failure");
      expect(result.relay).toContain(CANCEL);
    }),
  );

  it.effect("fails without a request when the session has no token", () =>
    Effect.gen(function* () {
      const result = yield* withdraw({ signedOut: true });

      expect(result.outcome._tag).toBe("Failure");
      expect(result.relay).toEqual([]);
    }),
  );
});
