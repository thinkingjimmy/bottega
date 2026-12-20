/**
 * [INPUT]: The relay client, the environment link steps of cloud/linkEnvironment, and the computer's membership.
 * [OUTPUT]: linkEnvironmentAtSignIn: joins the account and turns remote control on only when the relay reserved it for this computer, and the toast when the tunnel program install fails.
 * [POS]: Bottega Connect sign-in: the first computer of an account turns remote control on; every other computer joins with it off and is asked nothing.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";

import {
  CloudEnvironmentLinkError,
  type CloudLinkTarget,
  ensureRelayClientAvailable,
  linkEnvironmentToCloud,
} from "~/cloud/linkEnvironment";
import { toastManager } from "~/components/ui/toast";

export type SignInRemoteControl = "on" | "off";

const isRelayRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);

const relayFailure = (cause: ManagedRelay.ManagedRelayClientError) => {
  const traceId = "traceId" in cause ? cause.traceId : undefined;
  return new CloudEnvironmentLinkError({
    message: cause.message,
    i18nMessage: cause.i18nMessage,
    cause,
    ...(traceId ? { traceId } : {}),
  });
};

/** The relay refused the link because another computer took the turn-on in the meantime. */
const reservationRefused = (error: CloudEnvironmentLinkError) =>
  isRelayRequestFailed(error.cause) &&
  error.cause.relayError?._tag === "RelayRemoteControlReservationInvalidError";

/**
 * `onRemoteControl` reports the reading as soon as it is known: "on" when the relay reserved
 * the turn-on (the tunnel program and the link follow), "off" when the computer joins without it.
 */
export const linkEnvironmentAtSignIn = Effect.fn("bottega.access.linkEnvironmentAtSignIn")(
  function* (input: {
    readonly target: CloudLinkTarget;
    readonly clerkToken: string;
    /** The computer already has a link without a tunnel, so joining with remote control off changes nothing. */
    readonly member: boolean;
    readonly onRemoteControl?: (remoteControl: SignInRemoteControl) => void;
  }) {
    const { target, clerkToken } = input;
    const environmentId = target.environmentId;
    const relayClient = yield* ManagedRelay.ManagedRelayClient;
    const report = (remoteControl: SignInRemoteControl) =>
      Effect.sync(() => input.onRemoteControl?.(remoteControl));
    // A link without a tunnel needs no tunnel program, so this path never asks to install one.
    const joinWithRemoteControlOff = Effect.gen(function* () {
      yield* report("off");
      if (!input.member) {
        yield* linkEnvironmentToCloud({ target, clerkToken, mode: "publish_only" });
      }
      return "off" as const;
    });

    const reservation = yield* relayClient
      .reserveEnvironmentRemoteControl({ clerkToken, environmentId })
      .pipe(Effect.mapError(relayFailure));
    if (reservation.decision === "closed") return yield* joinWithRemoteControlOff;

    // The relay forgets an unreleased reservation after 15 minutes; until then the account's
    // other computers would sign in with remote control off for nothing.
    const release = relayClient
      .releaseEnvironmentRemoteControlReservation({
        clerkToken,
        environmentId,
        requestId: reservation.requestId,
      })
      .pipe(Effect.ignore);

    const turnOn = Effect.gen(function* () {
      yield* report("on");
      // Only the computer that holds the reservation is asked to install the tunnel program.
      const installed = yield* ensureRelayClientAvailable(environmentId).pipe(Effect.result);
      if (installed._tag === "Failure") {
        yield* release;
        // The computer joins with remote control off either way; a user who cancelled knows,
        // but an install that failed on its own would otherwise stay silent.
        if (installed.failure.installCancelled !== true) {
          const m = yield* Effect.promise(() => getMessages());
          yield* Effect.sync(() =>
            toastManager.add({
              type: "warning",
              title: m(msg("Remote control is off")),
              description: m(
                msg(
                  "The connection helper could not be installed. Turn remote control on here to try again.",
                ),
              ),
            }),
          );
        }
        return yield* joinWithRemoteControlOff;
      }
      const linked = yield* linkEnvironmentToCloud({
        target,
        clerkToken,
        mode: "managed",
        remoteControlReservationId: reservation.requestId,
      }).pipe(Effect.result);
      if (linked._tag === "Success") return "on" as const;
      if (reservationRefused(linked.failure)) return yield* joinWithRemoteControlOff;
      yield* release;
      return yield* linked.failure;
    });
    return yield* turnOn.pipe(Effect.onInterrupt(() => release));
  },
);
