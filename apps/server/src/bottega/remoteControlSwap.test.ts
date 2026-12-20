/**
 * [INPUT]: makeRemoteControlSwapConfirmation with an in-memory secret store, a connector that reports a connection, and a relay whose answers the test decides.
 * [OUTPUT]: Tests for the confirmation's retry: a lost answer is asked for again with the same request id, and a refusal is not.
 * [POS]: Proves the host-side half of "switch to this computer" keeps one request id across retries. CloudLink.lifecycle.test.ts covers the path through the link service.
 * [PROTOCOL]: Update this header when making changes.
 */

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

/** A linked computer with its tunnel configured and a swap that waits for its confirmation. */
const makeSecrets = () => {
  const values = new Map<string, Uint8Array>(
    [
      [CLOUD_ENDPOINT_RUNTIME_CONFIG, "{}"],
      [RELAY_URL_SECRET, "https://relay.example.test"],
      [CLOUD_LINKED_USER_ID, "user-123"],
      [RELAY_ENVIRONMENT_CREDENTIAL_SECRET, "environment-credential"],
      [CLOUD_REMOTE_CONTROL_SWAP_SECRET, SWAP_ID],
    ].map(([name, value]) => [name!, new TextEncoder().encode(value)] as const),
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

const unavailable = new RelayRequestError({
  rejection: "unavailable",
  description: "The relay did not respond in time.",
});
const rejected = new RelayRequestError({
  rejection: "rejected",
  description: "The remote control swap is no longer valid.",
});

/** Starts the confirmation of the stored swap against a relay that gives `answers` in order. */
const confirmAgainst = Effect.fnUntraced(function* (
  answers: ReadonlyArray<RelayRequestError | "ok">,
) {
  const { store, values } = makeSecrets();
  const asked = answers.map(() => Deferred.makeUnsafe<void>());
  const stateChecked = Deferred.makeUnsafe<void>();
  const confirmations: Array<unknown> = [];
  yield* makeRemoteControlSwapConfirmation({
    secrets: store,
    endpointRuntime: {
      inspectConnector: Effect.succeed({
        pid: 123,
        readyConnections: 1,
        hostname: null,
        origin: null,
        protocol: "quic",
      }),
    },
    scope: yield* Effect.scope,
    environmentId: Effect.succeed("env_123"),
    confirm: (request) =>
      Effect.suspend(() => {
        const attempt = confirmations.push(request);
        const answer = answers[attempt - 1] ?? "ok";
        return Deferred.succeed(asked[attempt - 1]!, undefined).pipe(
          Effect.andThen(answer === "ok" ? Effect.void : Effect.fail(answer)),
        );
      }),
    checkState: Deferred.succeed(stateChecked, undefined),
  });
  return { values, asked, stateChecked, confirmations };
});

const confirmation = {
  url: "https://relay.example.test/v1/environments/env_123/remote-control-swap",
  token: "environment-credential",
  payload: { cloudUserId: "user-123", requestId: SWAP_ID },
};

it.effect("a lost answer is asked for again with the same request id", () =>
  Effect.gen(function* () {
    const swap = yield* confirmAgainst([unavailable, unavailable, "ok"]);

    // Each wait is jittered around one and then two seconds.
    yield* Deferred.await(swap.asked[0]!);
    yield* TestClock.adjust("2 seconds");
    yield* Deferred.await(swap.asked[1]!);
    yield* TestClock.adjust("3 seconds");
    yield* Deferred.await(swap.asked[2]!);

    expect(swap.confirmations).toEqual([confirmation, confirmation, confirmation]);
    // Confirmed: the id is forgotten, the tunnel stays, and nobody asks for the state.
    expect(swap.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
    expect(swap.values.has(CLOUD_ENDPOINT_RUNTIME_CONFIG)).toBe(true);
    expect(yield* Deferred.isDone(swap.stateChecked)).toBe(false);
  }).pipe(Effect.scoped),
);

it.effect("a refusal is not asked again: the computer asks for its state instead", () =>
  Effect.gen(function* () {
    const swap = yield* confirmAgainst([rejected]);

    yield* Deferred.await(swap.stateChecked);
    expect(swap.confirmations).toEqual([confirmation]);
    expect(swap.values.has(CLOUD_REMOTE_CONTROL_SWAP_SECRET)).toBe(false);
  }).pipe(Effect.scoped),
);
