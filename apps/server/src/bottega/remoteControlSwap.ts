/**
 * [INPUT]: The server secret store, the managed endpoint runtime's connector facts, the relay request of CloudLink, and the remote control state check.
 * [OUTPUT]: makeRemoteControlSwapConfirmation: remembers the swap a link belongs to, confirms it with the relay once the tunnel connection is registered, and converges through the state check when the relay refuses.
 * [POS]: Bottega's host-side half of "switch to this computer": the other computer of the account turns off only after this one proved that it can be reached.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import {
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_URL_SECRET,
} from "../cloud/config.ts";
import type { CloudManagedEndpointRuntime } from "../cloud/ManagedEndpointRuntime.ts";
import { isRelayUnavailable, type RelayRequestError } from "../cloud/relayResponse.ts";
import { isRemoteControlOn } from "./remoteControl.ts";

/** Stored beside the link's other secrets, so a restart between link and confirmation keeps it. */
export const CLOUD_REMOTE_CONTROL_SWAP_SECRET = "cloud-remote-control-swap";

// The relay keeps a pending swap for 15 minutes. After that its answer is a refusal, and
// asking again cannot change it.
const SWAP_WINDOW = Duration.minutes(15);
const CONNECTOR_POLL_INTERVAL = Duration.seconds(1);
const CONFIRM_RETRY_MAX_DELAY = Duration.seconds(30);
// With the delay capped at 30 seconds, this many retries cover the relay's window.
const CONFIRM_RETRIES = 40;

const bytesToString = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const stringToBytes = (value: string) => new TextEncoder().encode(value);

export const makeRemoteControlSwapConfirmation = Effect.fnUntraced(function* <CheckError>(deps: {
  readonly secrets: ServerSecretStore.ServerSecretStore["Service"];
  readonly endpointRuntime: Pick<CloudManagedEndpointRuntime["Service"], "inspectConnector">;
  /** The confirmation outlives the request that linked the computer. */
  readonly scope: Scope.Scope;
  readonly environmentId: Effect.Effect<string>;
  /** The confirmation request, with the computer's environment credential. */
  readonly confirm: (input: {
    readonly url: string;
    readonly token: string;
    readonly payload: { readonly cloudUserId: string; readonly requestId: string };
  }) => Effect.Effect<unknown, RelayRequestError>;
  /** Asks the relay for this computer's state; a "remote control off" answer turns it off here. */
  readonly checkState: Effect.Effect<unknown, CheckError>;
}) {
  const { secrets } = deps;
  let running: Fiber.Fiber<void> | null = null;

  const readSecret = (name: string) =>
    secrets
      .get(name)
      .pipe(Effect.map((bytes) => (Option.isSome(bytes) ? bytesToString(bytes.value) : null)));

  /** A newer link, a turn-off, or an unlink ends the wait: the stored id is the one that counts. */
  const stillPending = Effect.fnUntraced(function* (requestId: string) {
    return (
      (yield* readSecret(CLOUD_REMOTE_CONTROL_SWAP_SECRET)) === requestId &&
      (yield* isRemoteControlOn(secrets))
    );
  });

  const forget = Effect.fnUntraced(function* (requestId: string) {
    if ((yield* readSecret(CLOUD_REMOTE_CONTROL_SWAP_SECRET)) === requestId) {
      yield* secrets.remove(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
    }
  });

  /** A registered connection is the proof that other devices can reach this computer. */
  const awaitRegistered = Effect.fnUntraced(function* (requestId: string) {
    const deadline = (yield* Clock.currentTimeMillis) + Duration.toMillis(SWAP_WINDOW);
    while (true) {
      if (!(yield* stillPending(requestId))) return "superseded" as const;
      const connector = yield* deps.endpointRuntime.inspectConnector;
      if ((connector?.readyConnections ?? 0) > 0) return "registered" as const;
      if ((yield* Clock.currentTimeMillis) >= deadline) return "timed-out" as const;
      yield* Effect.sleep(CONNECTOR_POLL_INTERVAL);
    }
  });

  const confirmWithRelay = Effect.fnUntraced(function* (requestId: string) {
    const [relayUrl, cloudUserId, credential] = yield* Effect.all([
      readSecret(RELAY_URL_SECRET),
      readSecret(CLOUD_LINKED_USER_ID),
      readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
    ]);
    if (relayUrl === null || cloudUserId === null || credential === null) return "refused" as const;
    const environmentId = yield* deps.environmentId;
    return yield* deps
      .confirm({
        url: `${relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/remote-control-swap`,
        token: credential,
        payload: { cloudUserId, requestId },
      })
      .pipe(
        // The same request id every time: a confirmation whose answer was lost succeeds again.
        Effect.retry({
          while: isRelayUnavailable,
          times: CONFIRM_RETRIES,
          schedule: Schedule.exponential("1 second").pipe(
            Schedule.modifyDelay(({ duration }) =>
              Effect.succeed(Duration.min(duration, CONFIRM_RETRY_MAX_DELAY)),
            ),
            Schedule.jittered,
          ),
        }),
        Effect.as("confirmed" as const),
        Effect.catch((error) =>
          Effect.logWarning("Bottega Connect did not confirm the switch to this computer", {
            rejection: error.rejection,
          }).pipe(Effect.as("refused" as const)),
        ),
      );
  });

  const run = Effect.fnUntraced(function* (requestId: string) {
    const registered = yield* awaitRegistered(requestId);
    const outcome =
      registered === "registered"
        ? yield* confirmWithRelay(requestId)
        : registered === "timed-out"
          ? ("refused" as const)
          : ("superseded" as const);
    yield* forget(requestId);
    if (outcome === "confirmed") {
      yield* Effect.logInfo("Bottega Connect switched remote control to this computer");
    }
    // The relay has withdrawn this computer, or will: its answer to the state check says
    // which, and a "remote control off" answer turns the computer off here.
    if (outcome === "refused") yield* deps.checkState;
  });

  const start = (requestId: string) =>
    run(requestId).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.interrupt
          : Effect.logWarning("Failed to finish the switch of remote control to this computer", {
              errors: Cause.prettyErrors(cause).map((error) => error.message),
            }),
      ),
      Effect.forkIn(deps.scope),
      Effect.map((fiber) => {
        running = fiber;
      }),
    );

  const stop = Effect.suspend(() => {
    const fiber = running;
    running = null;
    return fiber === null ? Effect.void : Fiber.interrupt(fiber);
  });

  // A server that restarted between the link and the confirmation finishes the swap.
  const stored = yield* readSecret(CLOUD_REMOTE_CONTROL_SWAP_SECRET).pipe(
    Effect.orElseSucceed(() => null),
  );
  if (stored !== null) yield* start(stored);

  return {
    /**
     * Called with what each applied relay configuration says: the swap it belongs to, or
     * nothing. A configuration without a swap ends the wait for an earlier one.
     */
    track: Effect.fnUntraced(function* (requestId: string | undefined) {
      yield* stop;
      if (requestId === undefined) {
        yield* secrets.remove(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
        return;
      }
      yield* secrets.set(CLOUD_REMOTE_CONTROL_SWAP_SECRET, stringToBytes(requestId));
      yield* start(requestId);
    }),
  };
});
