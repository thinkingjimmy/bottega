/**
 * [INPUT]: The relay client, the environment link steps of cloud/linkEnvironment, and the session's token source.
 * [OUTPUT]: switchRemoteControlHere: on a full account, the connection helper first, then the swap and its link; and withdrawRemoteControlSwitch, which asks the relay to end a swap and says what the relay answered.
 * [POS]: Bottega Connect "switch to this computer": the client's requests of the two-step swap. remoteControlSwitch.ts decides when each one is sent. The computer confirms the swap itself, and the other computer stays on until then.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { RelayRemoteControlSwapId } from "@t3tools/contracts/bottega";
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

export type RemoteControlSwitchLink =
  /** The link is made; the computer confirms the swap once it can be reached. */
  | { readonly outcome: "linked" }
  /** The account has room after all: the caller turns remote control on the ordinary way. */
  | { readonly outcome: "not-full" }
  /** The user cancelled the install of the connection helper: nothing changed, nothing to report. */
  | { readonly outcome: "install-cancelled" };

type FreshClerkToken = () => Promise<string | null | undefined>;

const isRelayRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);

const accountHasRoom = (cause: ManagedRelay.ManagedRelayClientError) =>
  isRelayRequestFailed(cause) && cause.relayError?._tag === "RelayRemoteControlSwapNotFullError";

/** The session's current token. The user can take minutes at a prompt, so it is read when needed. */
const readClerkToken = Effect.fnUntraced(function* (freshClerkToken: FreshClerkToken) {
  const m = yield* Effect.promise(() => getMessages());
  const signedOut = (cause?: unknown) =>
    new CloudEnvironmentLinkError({
      message: m(msg("Sign in to Bottega Connect before enabling this.")),
      ...(cause === undefined ? {} : { cause }),
    });
  const clerkToken = yield* Effect.tryPromise({ try: () => freshClerkToken(), catch: signedOut });
  return clerkToken ? clerkToken : yield* signedOut();
});

export const switchRemoteControlHere = Effect.fn("bottega.access.switchRemoteControlHere")(
  function* (input: {
    readonly target: CloudLinkTarget;
    /** The computer of the account that turns off when this one confirms. */
    readonly replacedEnvironmentId: EnvironmentId;
    readonly freshClerkToken: FreshClerkToken;
    /**
     * Hears the swap's id as soon as the relay recorded it, before the link is made. A
     * failure after this call leaves a swap that the caller has to withdraw.
     */
    readonly onPrepared: (requestId: RelayRemoteControlSwapId) => void;
  }) {
    const { target } = input;
    const environmentId = target.environmentId;
    const relayClient = yield* ManagedRelay.ManagedRelayClient;

    // Local first: an install that the user cancels, or that fails, changes nothing on the relay.
    const installed = yield* ensureRelayClientAvailable(environmentId).pipe(Effect.result);
    if (installed._tag === "Failure") {
      if (installed.failure.installCancelled === true) {
        return { outcome: "install-cancelled" } as const;
      }
      return yield* installed.failure;
    }

    const clerkToken = yield* readClerkToken(input.freshClerkToken);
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
    input.onPrepared(requestId);

    yield* linkEnvironmentToCloud({
      target,
      clerkToken,
      mode: "managed",
      remoteControlSwapId: requestId,
      relayClientChecked: true,
    });
    return { outcome: "linked" } as const;
  },
);

/**
 * Asks the relay to end a swap, with a token read now. "withdrawn": the relay withdrew it.
 * "not-pending": it was confirmed or had ended already. A failure means the relay gave no
 * answer, so the swap may still be live.
 */
export const withdrawRemoteControlSwitch = Effect.fn("bottega.access.withdrawRemoteControlSwitch")(
  function* (input: {
    readonly environmentId: EnvironmentId;
    readonly requestId: RelayRemoteControlSwapId;
    readonly freshClerkToken: FreshClerkToken;
  }) {
    const relayClient = yield* ManagedRelay.ManagedRelayClient;
    const clerkToken = yield* readClerkToken(input.freshClerkToken);
    const cancelled = yield* relayClient
      .cancelEnvironmentRemoteControlSwap({
        clerkToken,
        environmentId: input.environmentId,
        requestId: input.requestId,
      })
      .pipe(Effect.mapError(relayFailure));
    return cancelled.ok ? ("withdrawn" as const) : ("not-pending" as const);
  },
);
