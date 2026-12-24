/**
 * [INPUT]: The relay's two reservation endpoints and ManagedRelayClient's request helpers.
 * [OUTPUT]: The reserve and release requests of ManagedRelayClient, their action and activity names, and the text of their failures.
 * [POS]: Bottega Connect sign-in: the client asks the relay whether this computer turns remote control on. relay/managedRelay.ts spreads these into its client.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  RelayRemoteControlReservationId,
  RelayRemoteControlReservationResponse,
} from "@t3tools/contracts/bottega";
import type { RelayClientEnvironmentRecord, RelayOkResponse } from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import { msg } from "gt-i18n";

type EnvironmentId = RelayClientEnvironmentRecord["environmentId"];

export const REMOTE_CONTROL_RESERVATION_ACTIONS = [
  "reserve relay environment remote control",
  "release relay environment remote control reservation",
] as const;
type Action = (typeof REMOTE_CONTROL_RESERVATION_ACTIONS)[number];

export const REMOTE_CONTROL_RESERVATION_ACTIVITIES = [
  "Relay environment remote control reservation",
  "Relay environment remote control reservation release",
] as const;
type Activity = (typeof REMOTE_CONTROL_RESERVATION_ACTIVITIES)[number];

// Reserve and release are two steps of one check that the user never names apart.
const TIMED_OUT = msg("Checking whether this computer turns remote control on timed out.");
const FAILED = {
  failed: msg("Could not check whether this computer turns remote control on."),
  failedWithDetail: msg("Could not check whether this computer turns remote control on:"),
};

export const REMOTE_CONTROL_RESERVATION_TIMED_OUT_TEXT: Record<Activity, string> = {
  "Relay environment remote control reservation": TIMED_OUT,
  "Relay environment remote control reservation release": TIMED_OUT,
};

export const REMOTE_CONTROL_RESERVATION_FAILED_TEXT: Record<Action, typeof FAILED> = {
  "reserve relay environment remote control": FAILED,
  "release relay environment remote control reservation": FAILED,
};

/** `E` is the relay client's own error. */
export interface RemoteControlReservationRequests<E> {
  readonly reserveEnvironmentRemoteControl: (input: {
    readonly clerkToken: string;
    readonly environmentId: EnvironmentId;
  }) => Effect.Effect<RelayRemoteControlReservationResponse, E>;
  /** The request id is required: a late release must not drop a newer reservation. */
  readonly releaseEnvironmentRemoteControlReservation: (input: {
    readonly clerkToken: string;
    readonly environmentId: EnvironmentId;
    readonly requestId: RelayRemoteControlReservationId;
  }) => Effect.Effect<RelayOkResponse, E>;
}

type BearerHeaders = { readonly authorization: string };

export const makeRemoteControlReservationRequests = <Cause, E>(relay: {
  readonly endpoints: {
    readonly reserveEnvironmentRemoteControl: (request: {
      readonly headers: BearerHeaders;
      readonly params: { readonly environmentId: EnvironmentId };
    }) => Effect.Effect<RelayRemoteControlReservationResponse, Cause>;
    readonly releaseEnvironmentRemoteControlReservation: (request: {
      readonly headers: BearerHeaders;
      readonly params: {
        readonly environmentId: EnvironmentId;
        readonly requestId: RelayRemoteControlReservationId;
      };
    }) => Effect.Effect<RelayOkResponse, Cause>;
  };
  readonly bearerHeaders: (clerkToken: string) => BearerHeaders;
  readonly failed: (action: Action) => (cause: Cause) => E;
  readonly timeout: (activity: Activity) => <A>(effect: Effect.Effect<A, E>) => Effect.Effect<A, E>;
}): RemoteControlReservationRequests<E> => ({
  reserveEnvironmentRemoteControl: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .reserveEnvironmentRemoteControl({
        headers: relay.bearerHeaders(input.clerkToken),
        params: { environmentId: input.environmentId },
      })
      .pipe(
        Effect.mapError(relay.failed("reserve relay environment remote control")),
        relay.timeout("Relay environment remote control reservation"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.reserveEnvironmentRemoteControl")),
  releaseEnvironmentRemoteControlReservation: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .releaseEnvironmentRemoteControlReservation({
        headers: relay.bearerHeaders(input.clerkToken),
        params: { environmentId: input.environmentId, requestId: input.requestId },
      })
      .pipe(
        Effect.mapError(relay.failed("release relay environment remote control reservation")),
        relay.timeout("Relay environment remote control reservation release"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.releaseEnvironmentRemoteControlReservation")),
});

/** The same two requests for a client without a usable relay URL. */
export const unavailableRemoteControlReservationRequests = <E>(
  unavailable: (spanName: string) => () => Effect.Effect<never, E>,
): RemoteControlReservationRequests<E> => ({
  reserveEnvironmentRemoteControl: unavailable(
    "clientRuntime.managedRelay.reserveEnvironmentRemoteControl",
  ),
  releaseEnvironmentRemoteControlReservation: unavailable(
    "clientRuntime.managedRelay.releaseEnvironmentRemoteControlReservation",
  ),
});
