/**
 * [INPUT]: The relay's two client endpoints of a remote control swap and ManagedRelayClient's request helpers.
 * [OUTPUT]: The prepare and cancel requests of ManagedRelayClient, their action and activity names, and the text of their failures.
 * [POS]: Bottega Connect "switch to this computer": the client asks the relay to move remote control from another computer of a full account. relay/managedRelay.ts spreads these into its client.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  RelayRemoteControlSwapId,
  RelayRemoteControlSwapPrepareResponse,
} from "@t3tools/contracts/bottega";
import type { RelayClientEnvironmentRecord, RelayOkResponse } from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import { msg } from "gt-i18n";

type EnvironmentId = RelayClientEnvironmentRecord["environmentId"];

export const REMOTE_CONTROL_SWAP_ACTIONS = [
  "prepare relay environment remote control swap",
  "cancel relay environment remote control swap",
] as const;
type Action = (typeof REMOTE_CONTROL_SWAP_ACTIONS)[number];

export const REMOTE_CONTROL_SWAP_ACTIVITIES = [
  "Relay environment remote control swap",
  "Relay environment remote control swap cancellation",
] as const;
type Activity = (typeof REMOTE_CONTROL_SWAP_ACTIVITIES)[number];

// Prepare and cancel are two steps of one switch that the user never names apart.
const TIMED_OUT = msg("Switching remote control to this computer timed out.");
const FAILED = {
  failed: msg("Could not switch remote control to this computer."),
  failedWithDetail: msg("Could not switch remote control to this computer:"),
};

export const REMOTE_CONTROL_SWAP_TIMED_OUT_TEXT: Record<Activity, string> = {
  "Relay environment remote control swap": TIMED_OUT,
  "Relay environment remote control swap cancellation": TIMED_OUT,
};

export const REMOTE_CONTROL_SWAP_FAILED_TEXT: Record<Action, typeof FAILED> = {
  "prepare relay environment remote control swap": FAILED,
  "cancel relay environment remote control swap": FAILED,
};

/** `E` is the relay client's own error. */
export interface RemoteControlSwapRequests<E> {
  /** `environmentId` takes the place of `replacedEnvironmentId` once it confirms. */
  readonly prepareEnvironmentRemoteControlSwap: (input: {
    readonly clerkToken: string;
    readonly environmentId: EnvironmentId;
    readonly replacedEnvironmentId: EnvironmentId;
  }) => Effect.Effect<RelayRemoteControlSwapPrepareResponse, E>;
  /** The request id is required: a late cancel must not end a newer swap. */
  readonly cancelEnvironmentRemoteControlSwap: (input: {
    readonly clerkToken: string;
    readonly environmentId: EnvironmentId;
    readonly requestId: RelayRemoteControlSwapId;
  }) => Effect.Effect<RelayOkResponse, E>;
}

type BearerHeaders = { readonly authorization: string };

export const makeRemoteControlSwapRequests = <Cause, E>(relay: {
  readonly endpoints: {
    readonly prepareEnvironmentRemoteControlSwap: (request: {
      readonly headers: BearerHeaders;
      readonly params: { readonly environmentId: EnvironmentId };
      readonly payload: { readonly replacedEnvironmentId: EnvironmentId };
    }) => Effect.Effect<RelayRemoteControlSwapPrepareResponse, Cause>;
    readonly cancelEnvironmentRemoteControlSwap: (request: {
      readonly headers: BearerHeaders;
      readonly params: {
        readonly environmentId: EnvironmentId;
        readonly requestId: RelayRemoteControlSwapId;
      };
    }) => Effect.Effect<RelayOkResponse, Cause>;
  };
  readonly bearerHeaders: (clerkToken: string) => BearerHeaders;
  readonly failed: (action: Action) => (cause: Cause) => E;
  readonly timeout: (activity: Activity) => <A>(effect: Effect.Effect<A, E>) => Effect.Effect<A, E>;
}): RemoteControlSwapRequests<E> => ({
  prepareEnvironmentRemoteControlSwap: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .prepareEnvironmentRemoteControlSwap({
        headers: relay.bearerHeaders(input.clerkToken),
        params: { environmentId: input.environmentId },
        payload: { replacedEnvironmentId: input.replacedEnvironmentId },
      })
      .pipe(
        Effect.mapError(relay.failed("prepare relay environment remote control swap")),
        relay.timeout("Relay environment remote control swap"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.prepareEnvironmentRemoteControlSwap")),
  cancelEnvironmentRemoteControlSwap: Effect.fnUntraced(function* (input) {
    return yield* relay.endpoints
      .cancelEnvironmentRemoteControlSwap({
        headers: relay.bearerHeaders(input.clerkToken),
        params: { environmentId: input.environmentId, requestId: input.requestId },
      })
      .pipe(
        Effect.mapError(relay.failed("cancel relay environment remote control swap")),
        relay.timeout("Relay environment remote control swap cancellation"),
      );
  }, Effect.withSpan("clientRuntime.managedRelay.cancelEnvironmentRemoteControlSwap")),
});

/** The same two requests for a client without a usable relay URL. */
export const unavailableRemoteControlSwapRequests = <E>(
  unavailable: (spanName: string) => () => Effect.Effect<never, E>,
): RemoteControlSwapRequests<E> => ({
  prepareEnvironmentRemoteControlSwap: unavailable(
    "clientRuntime.managedRelay.prepareEnvironmentRemoteControlSwap",
  ),
  cancelEnvironmentRemoteControlSwap: unavailable(
    "clientRuntime.managedRelay.cancelEnvironmentRemoteControlSwap",
  ),
});
