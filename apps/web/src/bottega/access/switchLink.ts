/**
 * [INPUT]: The relay client, the environment link steps of cloud/linkEnvironment, and the session's token source.
 * [OUTPUT]: switchRemoteControlHere: on a full account, moves remote control from a chosen computer to this one (connection helper first, then the swap and its link; a failed link cancels the swap), and cancelRemoteControlSwitch for a switch that this client gives up on.
 * [POS]: Bottega Connect "switch to this computer": the client's part of the two-step swap. The computer confirms the swap itself, and the other computer stays on until then.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/relay";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";

import {
  CloudEnvironmentLinkError,
  type CloudLinkTarget,
  ensureRelayClientAvailable,
  linkEnvironmentToCloud,
} from "~/cloud/linkEnvironment";
import { relayFailure } from "./signInLink";

export type RemoteControlSwitch =
  /** The link is made; the computer confirms the swap once its tunnel is connected. */
  | { readonly outcome: "switching"; readonly requestId: RelayRemoteControlSwapId }
  /** The account has room after all: the caller turns remote control on the ordinary way. */
  | { readonly outcome: "not-full" }
  /** The user cancelled the install of the connection helper: nothing changed, nothing to report. */
  | { readonly outcome: "install-cancelled" };

const isRelayRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);

const accountHasRoom = (cause: ManagedRelay.ManagedRelayClientError) =>
  isRelayRequestFailed(cause) && cause.relayError?._tag === "RelayRemoteControlSwapNotFullError";

export const switchRemoteControlHere = Effect.fn("bottega.access.switchRemoteControlHere")(
  function* (input: {
    readonly target: CloudLinkTarget;
    /** The computer of the account that turns off when this one confirms. */
    readonly replacedEnvironmentId: EnvironmentId;
    /** The session's current token; the user can take minutes at the install prompt. */
    readonly freshClerkToken: () => Promise<string | null | undefined>;
  }) {
    const { target } = input;
    const environmentId = target.environmentId;
    const relayClient = yield* ManagedRelay.ManagedRelayClient;
    const m = yield* Effect.promise(() => getMessages());

    // Local first: an install that the user cancels, or that fails, changes nothing on the relay.
    const installed = yield* ensureRelayClientAvailable(environmentId).pipe(Effect.result);
    if (installed._tag === "Failure") {
      if (installed.failure.installCancelled === true) {
        return { outcome: "install-cancelled" } as const;
      }
      return yield* installed.failure;
    }

    const signedOut = (cause?: unknown) =>
      new CloudEnvironmentLinkError({
        message: m(msg("Sign in to Bottega Connect before enabling this.")),
        ...(cause === undefined ? {} : { cause }),
      });
    const clerkToken = yield* Effect.tryPromise({
      try: () => input.freshClerkToken(),
      catch: signedOut,
    });
    if (!clerkToken) return yield* signedOut();

    const prepared = yield* relayClient
      .prepareEnvironmentRemoteControlSwap({
        clerkToken,
        environmentId,
        replacedEnvironmentId: input.replacedEnvironmentId,
      })
      .pipe(Effect.result);
    if (prepared._tag === "Failure") {
      if (accountHasRoom(prepared.failure)) return { outcome: "not-full" } as const;
      return yield* relayFailure(prepared.failure);
    }
    const { requestId } = prepared.success;

    // The relay forgets an unconfirmed swap after 15 minutes; until then the computer to
    // replace could not be replaced by anything else, and this one would keep a tunnel.
    const cancel = relayClient
      .cancelEnvironmentRemoteControlSwap({ clerkToken, environmentId, requestId })
      .pipe(Effect.ignore);
    yield* linkEnvironmentToCloud({
      target,
      clerkToken,
      mode: "managed",
      remoteControlSwapId: requestId,
      relayClientChecked: true,
    }).pipe(Effect.onError(() => cancel));
    return { outcome: "switching", requestId } as const;
  },
);

/** True when the relay withdrew the swap; false when it was confirmed or gone already. */
export const cancelRemoteControlSwitch = Effect.fn("bottega.access.cancelRemoteControlSwitch")(
  function* (input: {
    readonly clerkToken: string;
    readonly environmentId: EnvironmentId;
    readonly requestId: RelayRemoteControlSwapId;
  }) {
    const relayClient = yield* ManagedRelay.ManagedRelayClient;
    const cancelled = yield* relayClient
      .cancelEnvironmentRemoteControlSwap(input)
      .pipe(Effect.mapError(relayFailure));
    return cancelled.ok;
  },
);
