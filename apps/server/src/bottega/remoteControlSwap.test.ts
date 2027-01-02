/**
 * [INPUT]: makeRemoteControlSwapConfirmation with an in-memory secret store, a connector and a reachability check the test decides, and a relay whose answers the test decides.
 * [OUTPUT]: Tests for what the confirmation waits for and what ends it: the public address must answer before every request, a lost answer is asked for again with the same request id while the tunnel stays connected, and a newer link takes the confirmation over and keeps its id.
 * [POS]: Proves the host-side half of "switch to this computer" never confirms for a computer that cannot be reached or for a link that is no longer the stored one. remoteControlSwap.lifecycle.testkit.ts covers the path through the link service.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentConnectReachability } from "@t3tools/contracts/environmentHttp";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import { RelayRequestError } from "../cloud/relayResponse.ts";
import {
  CLOUD_REMOTE_CONTROL_SWAP_SECRET,
  makeRemoteControlSwapConfirmation,
} from "./remoteControlSwap.ts";

const SWAP_ID = "rcs_0123456789abcdefghij";
const encode = (value: string) => new TextEncoder().encode(value);
const text = (bytes: Uint8Array | undefined) =>
  bytes === undefined ? undefined : new TextDecoder().decode(bytes);

/** A linked computer with its tunnel configured and a swap that waits for its confirmation. */
const makeSecrets = () => {
  const values = new Map<string, Uint8Array>(
    [
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, "{}"],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_REMOTE_CONTROL_SWAP_SECRET, SWAP_ID],
    ].map(([name, value]) => [name!, encode(value!)] as const),
  );
  const store: ServerSecretStore.ServerSecretStore["Service"] = {
    get: (name) => Effect.sync(() => Option.fromNullishOr(values.get(name))),
    set: (name, value) => Effect.sync(() => void values.set(name, value)),
    create: (name, value) => Effect.sync(() => void values.set(name, value)),
    getOrCreateRandom: (name, byteLength) =>
      Effect.sync(() => values.get(name) ?? new Uint8Array(byteLength)),
    remove: (name) => Effect.sync(() => void values.delete(name)),
  };
  return { store, values };
};

const rejected = new RelayRequestError({
  rejection: "rejected",
  description: "The remote control swap is no longer valid.",
});
const unavailable = new RelayRequestError({
  rejection: "unavailable",
  description: "The relay did not respond in time.",
});

const reachable: EnvironmentConnectReachability = {
  status: "reachable",
  checkedAt: "2026-08-25T12:00:00.000Z",
  readyConnections: 1,
  protocol: "quic",
};
const unreachable: EnvironmentConnectReachability = {
  status: "unreachable",
  checkedAt: "2026-08-25T12:00:00.000Z",
  cause: "origin_unreachable",
  reason: "The tunnel is up, but it cannot reach the Bottega server on this machine.",
  hint: null,
  fix: "Restart Bottega.",
};

/** Starts the confirmation of the stored swap against a relay that gives `answers` in order. */
const confirmAgainst = Effect.fnUntraced(function* (
  answers: ReadonlyArray<RelayRequestError | "ok">,
  options?: { readonly relayAnswersAfter?: Deferred.Deferred<void> },
) {
  const { store, values } = makeSecrets();
  const world: { connections: number; reachability: EnvironmentConnectReachability } = {
    connections: 1,
    reachability: reachable,
  };
  const asked = answers.map(() => Deferred.makeUnsafe<void>());
  const stateChecked = Deferred.makeUnsafe<void>();
  const confirmations: Array<unknown> = [];
  let reachabilityChecks = 0;
  const swap = yield* makeRemoteControlSwapConfirmation({
    secrets: store,
    endpointRuntime: {
      inspectConnector: Effect.sync(() => ({
        pid: 123,
        readyConnections: world.connections,
        hostname: null,
        origin: null,
        protocol: "quic",
        connectedOrConfiguredAt: Effect.succeed(0),
        tunnelChanged: Effect.succeed(false),
      })),
      withLinkStateLock: (effect) => effect,
    },
    scope: yield* Effect.scope,
    environmentId: Effect.succeed("env_123"),
    checkReachability: Effect.sync(() => {
      reachabilityChecks += 1;
      return world.reachability;
    }),
    confirm: (request) =>
      Effect.suspend(() => {
        const attempt = confirmations.push(request);
        const answer = answers[attempt - 1] ?? "ok";
        return Deferred.succeed(asked[attempt - 1]!, undefined).pipe(
          Effect.andThen(
            options?.relayAnswersAfter ? Deferred.await(options.relayAnswersAfter) : Effect.void,
          ),
          Effect.andThen(answer === "ok" ? Effect.void : Effect.fail(answer)),
        );
      }),
    checkState: Deferred.succeed(stateChecked, undefined),
  });
  return {
    swap,
    world,
    values,
    asked,
    stateChecked,
    confirmations,
    reachabilityChecks: () => reachabilityChecks,
  };
});

const confirmation = {
  url: "https://relay.example.test/v1/environments/env_123/remote-control-swap",
  token: "environment-credential",
  payload: { cloudUserId: "user-123", requestId: SWAP_ID },
};

it.effect("a lost answer is asked for again with the same request id", () =>
  Effect.gen(function* () {
    const test = yield* confirmAgainst([unavailable, unavailable, "ok"]);

    yield* Deferred.await(test.asked[0]!);
    yield* TestClock.adjust("1 second");
    yield* Deferred.await(test.asked[1]!);
    yield* TestClock.adjust("2 seconds");
    yield* Deferred.await(test.asked[2]!);

    expect(test.confirmations).toEqual([confirmation, confirmation, confirmation]);
    // Confirmed: the id is forgotten, the tunnel stays, and nobody asks for the state.
    expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
    expect(test.values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
    expect(yield* Deferred.isDone(test.stateChecked)).toBe(false);
  }).pipe(Effect.scoped),
);

it.effect("a tunnel that drops while the answer is lost ends the confirmation", () =>
  Effect.gen(function* () {
    const test = yield* confirmAgainst([unavailable, "ok"]);

    yield* Deferred.await(test.asked[0]!);
    // The other computer must stay on: this one cannot be reached any more.
    test.world.connections = 0;
    yield* TestClock.adjust("1 second");
    test.world.connections = 1;
    yield* TestClock.adjust("15 minutes");

    expect(test.confirmations).toEqual([confirmation]);
    expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
    expect(test.values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
    expect(yield* Deferred.isDone(test.stateChecked)).toBe(false);
  }).pipe(Effect.scoped),
);

it.effect(
  "a public address that stops answering while the answer is lost ends the confirmation",
  () =>
    Effect.gen(function* () {
      const test = yield* confirmAgainst([unavailable, "ok"]);

      yield* Deferred.await(test.asked[0]!);
      // The connector still reports its connection, but requests no longer reach the server.
      test.world.reachability = unreachable;
      yield* TestClock.adjust("1 second");
      test.world.reachability = reachable;
      yield* TestClock.adjust("15 minutes");

      expect(test.confirmations).toEqual([confirmation]);
      expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
      expect(yield* Deferred.isDone(test.stateChecked)).toBe(false);
    }).pipe(Effect.scoped),
);

it.effect("nothing is confirmed until the public address answers through the tunnel", () =>
  Effect.gen(function* () {
    const test = yield* confirmAgainst(["ok"]);
    // The connector has a connection, but a request to the address does not reach the server.
    test.world.reachability = unreachable;
    yield* TestClock.adjust("30 seconds");
    expect(test.reachabilityChecks()).toBeGreaterThan(1);
    expect(test.confirmations).toEqual([]);
    expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(true);

    test.world.reachability = reachable;
    yield* TestClock.adjust("3 seconds");
    yield* Deferred.await(test.asked[0]!);
    expect(test.confirmations).toEqual([confirmation]);
  }).pipe(Effect.scoped),
);

it.effect("a newer link takes the confirmation over, with its own credential", () =>
  Effect.gen(function* () {
    const test = yield* confirmAgainst([unavailable, "ok"]);
    yield* Deferred.await(test.asked[0]!);

    // Another link is installed while the first confirmation waits for its next try.
    const newer = "rcs_abcdefghij0123456789";
    test.values.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("newer-credential"));
    test.values.set(CLOUD_REMOTE_CONTROL_SWAP_SECRET, encode(newer));
    yield* test.swap.resume;
    yield* Deferred.await(test.asked[1]!);
    yield* TestClock.adjust("1 minute");

    // The first link's id is never sent again, and the newer id goes with the newer credential.
    expect(test.confirmations).toEqual([
      confirmation,
      {
        ...confirmation,
        token: "newer-credential",
        payload: { cloudUserId: "user-123", requestId: newer },
      },
    ]);
    expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
  }).pipe(Effect.scoped),
);

it.effect("a swap whose link is gone is dropped without a confirmation", () =>
  Effect.gen(function* () {
    const test = yield* confirmAgainst([unavailable, "ok"]);
    yield* Deferred.await(test.asked[0]!);

    // Remote control goes off here while the confirmation waits for its next try.
    test.values.delete(CLOUD_ENDPOINT_RUNTIME_CONFIG);
    yield* TestClock.adjust("1 minute");

    expect(test.confirmations).toEqual([confirmation]);
    expect(test.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
    expect(yield* Deferred.isDone(test.stateChecked)).toBe(false);
  }).pipe(Effect.scoped),
);

it.effect(
  "the confirmation of an earlier link does not clear the id that a newer link reuses",
  () =>
    Effect.gen(function* () {
      const relayAnswers = yield* Deferred.make<void>();
      const test = yield* confirmAgainst([rejected, "ok"], { relayAnswersAfter: relayAnswers });
      yield* Deferred.await(test.asked[0]!);

      // The computer is linked again for the same swap while the first request is in flight.
      // That link stored the same id with its own credential.
      test.values.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("newer-credential"));
      // The relay refuses the first request: its credential is the earlier link's.
      yield* Deferred.succeed(relayAnswers, undefined);
      yield* Deferred.await(test.stateChecked);
      expect(text(test.values.get(CLOUD_REMOTE_CONTROL_SWAP_SECRET))).toBe(SWAP_ID);

      // The newer link's own confirmation finds its id and confirms with its credential.
      yield* test.swap.resume;
      yield* Deferred.await(test.asked[1]!);
      expect(test.confirmations[1]).toEqual({ ...confirmation, token: "newer-credential" });
    }).pipe(Effect.scoped),
);
