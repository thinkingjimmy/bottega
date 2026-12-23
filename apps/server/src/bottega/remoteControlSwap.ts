/**
 * [INPUT]: The server secret store, the managed endpoint runtime's link-state lock and connector facts, the Connect reachability check, the relay request of CloudLink, and the remote control state check.
 * [OUTPUT]: storeRemoteControlSwap, which keeps the swap of a link with that link, and makeRemoteControlSwapConfirmation, which confirms the stored swap with the relay once this computer answers through its tunnel and converges through the state check when the relay refuses.
 * [POS]: Bottega's host-side half of "switch to this computer": the other computer of the account turns off only after this one proved that it can be reached.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentConnectReachability } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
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
const CONNECTOR_POLL_INTERVAL = Duration.millis(250);
// The reachability check asks the public address, so a failed one waits longer. The first
// retry is sooner: a tunnel that is up answers within a moment, and the user is waiting.
const REACHABILITY_FIRST_RETRY_INTERVAL = Duration.seconds(1);
const REACHABILITY_RETRY_INTERVAL = Duration.seconds(3);
const CONFIRM_RETRY_MAX_DELAY = Duration.seconds(30);
// With the delay capped at 30 seconds, this many retries cover the relay's window.
const CONFIRM_RETRIES = 40;

const bytesToString = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const stringToBytes = (value: string) => new TextEncoder().encode(value);

type Secrets = ServerSecretStore.ServerSecretStore["Service"];

/**
 * Stores the swap that a link belongs to, or clears the one an earlier link left. The caller
 * holds the link-state lock and writes the link's tunnel config after this. A server that
 * stops in between keeps an id without a tunnel, which confirms nothing.
 */
export const storeRemoteControlSwap = (secrets: Secrets, requestId: string | undefined) =>
  requestId === undefined
    ? secrets.remove(CLOUD_REMOTE_CONTROL_SWAP_SECRET)
    : secrets.set(CLOUD_REMOTE_CONTROL_SWAP_SECRET, stringToBytes(requestId));

/** One link that waits for its confirmation: the swap and the credential that link installed. */
interface PendingLink {
  readonly requestId: string;
  readonly credential: string;
  readonly relayUrl: string;
  readonly cloudUserId: string;
}

export const makeRemoteControlSwapConfirmation = Effect.fnUntraced(function* <CheckError>(deps: {
  readonly secrets: Secrets;
  readonly endpointRuntime: Pick<
    CloudManagedEndpointRuntime["Service"],
    "inspectConnector" | "withLinkStateLock"
  >;
  /** The confirmation outlives the request that linked the computer. */
  readonly scope: Scope.Scope;
  readonly environmentId: Effect.Effect<string>;
  /** Asks this computer's public address through the tunnel, as other devices do. */
  readonly checkReachability: Effect.Effect<EnvironmentConnectReachability>;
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
  let running: { readonly link: PendingLink; readonly fiber: Fiber.Fiber<void> } | null = null;

  const readSecret = (name: string) =>
    secrets
      .get(name)
      .pipe(Effect.map((bytes) => (Option.isSome(bytes) ? bytesToString(bytes.value) : null)));

  /**
   * The stored swap with the link it belongs to, read under the link-state lock so the id and
   * the credential are of one link. An id without a complete link with a tunnel is dropped.
   */
  const readPendingLink = deps.endpointRuntime.withLinkStateLock(
    Effect.gen(function* () {
      const requestId = yield* readSecret(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
      if (requestId === null) return null;
      const [credential, relayUrl, cloudUserId, on] = yield* Effect.all([
        readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
        readSecret(RELAY_URL_SECRET),
        readSecret(CLOUD_LINKED_USER_ID),
        isRemoteControlOn(secrets),
      ]);
      if (credential === null || relayUrl === null || cloudUserId === null || !on) {
        yield* secrets.remove(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
        return null;
      }
      return { requestId, credential, relayUrl, cloudUserId } satisfies PendingLink;
    }),
  );

  const sameLink = (left: PendingLink, right: PendingLink | null) =>
    right !== null && left.requestId === right.requestId && left.credential === right.credential;

  /** A newer link, a turn-off, or an unlink ends the wait: only the stored link counts. */
  const isCurrent = (link: PendingLink) =>
    readPendingLink.pipe(Effect.map((stored) => sameLink(link, stored)));

  const connectorReady = deps.endpointRuntime.inspectConnector.pipe(
    Effect.map((connector) => (connector?.readyConnections ?? 0) > 0),
  );

  /** The proof the relay asks for: this computer answers at its public address. */
  const awaitReachable = Effect.fnUntraced(function* (link: PendingLink) {
    const deadline = (yield* Clock.currentTimeMillis) + Duration.toMillis(SWAP_WINDOW);
    let reachabilityTries = 0;
    while (true) {
      if (!(yield* isCurrent(link))) return "superseded" as const;
      const ready = yield* connectorReady;
      if (ready) {
        reachabilityTries += 1;
        if ((yield* deps.checkReachability).status === "reachable") {
          return "reachable" as const;
        }
      }
      if ((yield* Clock.currentTimeMillis) >= deadline) return "expired" as const;
      yield* Effect.sleep(
        !ready
          ? CONNECTOR_POLL_INTERVAL
          : reachabilityTries === 1
            ? REACHABILITY_FIRST_RETRY_INTERVAL
            : REACHABILITY_RETRY_INTERVAL,
      );
    }
  });

  const confirmWithRelay = Effect.fnUntraced(function* (link: PendingLink) {
    const environmentId = yield* deps.environmentId;
    for (let attempt = 0; attempt <= CONFIRM_RETRIES; attempt += 1) {
      if (attempt > 0) {
        yield* Effect.sleep(
          Duration.min(Duration.seconds(2 ** Math.min(attempt - 1, 5)), CONFIRM_RETRY_MAX_DELAY),
        );
        // What was true before the first request may have ended during the wait. A computer
        // that cannot be reached any more must not turn the other one off: the public address
        // is asked again before every request.
        if (!(yield* isCurrent(link))) return "superseded" as const;
        if (!(yield* connectorReady)) return "stopped" as const;
        if ((yield* deps.checkReachability).status !== "reachable") return "stopped" as const;
      }
      // The same request id every time: a confirmation whose answer was lost succeeds again.
      const answer = yield* deps
        .confirm({
          url: `${link.relayUrl}/v1/environments/${encodeURIComponent(environmentId)}/remote-control-swap`,
          token: link.credential,
          payload: { cloudUserId: link.cloudUserId, requestId: link.requestId },
        })
        .pipe(Effect.result);
      if (answer._tag === "Success") return "confirmed" as const;
      if (!isRelayUnavailable(answer.failure)) {
        yield* Effect.logWarning("Bottega Connect did not confirm the switch to this computer", {
          rejection: answer.failure.rejection,
        });
        return "refused" as const;
      }
    }
    return "refused" as const;
  });

  /** Clears the stored id only for the link this worker started for: a newer link may reuse the id. */
  const forget = (link: PendingLink) =>
    deps.endpointRuntime.withLinkStateLock(
      Effect.gen(function* () {
        const [requestId, credential] = yield* Effect.all([
          readSecret(CLOUD_REMOTE_CONTROL_SWAP_SECRET),
          readSecret(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
        ]);
        if (requestId === link.requestId && credential === link.credential) {
          yield* secrets.remove(CLOUD_REMOTE_CONTROL_SWAP_SECRET);
        }
      }),
    );

  const run = Effect.fnUntraced(function* (link: PendingLink) {
    const reachable = yield* awaitReachable(link);
    const outcome = reachable === "reachable" ? yield* confirmWithRelay(link) : reachable;
    yield* forget(link);
    // A newer link owns the stored id now, and its own worker finishes it.
    if (outcome === "superseded") return;
    if (outcome === "confirmed") {
      yield* Effect.logInfo("Bottega Connect switched remote control to this computer");
    }
    // The relay has withdrawn this computer, or will: its answer to the state check says
    // which, and a "remote control off" answer turns the computer off here. A computer that
    // stopped because its tunnel dropped leaves the swap to expire or to be cancelled.
    if (outcome === "refused" || outcome === "expired") yield* deps.checkState;
  });

  const start = (link: PendingLink) =>
    run(link).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.interrupt
          : Effect.logWarning("Failed to finish the switch of remote control to this computer", {
              errors: Cause.prettyErrors(cause).map((error) => error.message),
            }),
      ),
      Effect.forkIn(deps.scope),
      Effect.map((fiber) => {
        running = { link, fiber };
      }),
    );

  /**
   * Starts the confirmation of the stored swap, for the link it was stored with, and stops
   * the one of any other link. Called after each link change and once when the server starts,
   * so a server that restarted between the link and the confirmation finishes the swap.
   */
  const resume = Effect.gen(function* () {
    const stored = yield* readPendingLink;
    const current = running;
    if (current !== null && sameLink(current.link, stored)) return;
    running = null;
    if (current !== null) yield* Fiber.interrupt(current.fiber);
    if (stored !== null) yield* start(stored);
  }).pipe(
    // Without a confirmation the relay withdraws this computer when the swap expires.
    Effect.catch((error) =>
      Effect.logWarning("Could not start the switch of remote control to this computer", {
        errorTag: error._tag,
      }),
    ),
  );

  yield* resume;

  return { resume };
});
