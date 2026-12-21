/**
 * [INPUT]: The relay client, the environment link steps of cloud/linkEnvironment, and the session's token source.
 * [OUTPUT]: linkEnvironmentAtSignIn: joins the account and turns remote control on only when the relay reserved it for this computer and the account's plan has a place for it, and the toast when the tunnel program install fails.
 * [POS]: Bottega Connect sign-in: the first computer of an account turns remote control on; every other computer joins with it off and is asked nothing.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { decodeRelayJwt } from "@t3tools/shared/relayJwt";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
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

/** A relay request's failure, as the link steps report theirs. */
export const relayFailure = (cause: ManagedRelay.ManagedRelayClientError) => {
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
 * The relay refused the link for the account's plan: it has ended, or its computers are all
 * in use. The reservation still holds then, unlike in the case above.
 */
const planRefused = (error: CloudEnvironmentLinkError) => {
  const refusal = isRelayRequestFailed(error.cause) ? error.cause.relayError?._tag : undefined;
  return refusal === "RelayPlanExpiredError" || refusal === "RelayPlanFullError";
};

/** The account a session token belongs to, when the token says. */
const tokenAccount = (clerkToken: string) =>
  decodeRelayJwt(clerkToken).pipe(
    Effect.map((claims) =>
      typeof claims.sub === "string" && claims.sub.length > 0
        ? Option.some(claims.sub)
        : Option.none<string>(),
    ),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

/**
 * `onRemoteControl` reports the reading as soon as it is known: "on" when the relay reserved
 * the turn-on (the tunnel program and the link follow), "off" when the computer joins without it.
 * The caller decides that the computer joins at all: a computer with a link is not sent here.
 */
export const linkEnvironmentAtSignIn = Effect.fn("bottega.access.linkEnvironmentAtSignIn")(
  function* (input: {
    readonly target: CloudLinkTarget;
    readonly clerkToken: string;
    /** The session's current token; `clerkToken` can end its life while the install prompt is open. */
    readonly freshClerkToken: () => Promise<string | null | undefined>;
    readonly onRemoteControl?: (remoteControl: SignInRemoteControl) => void;
  }) {
    const { target } = input;
    const environmentId = target.environmentId;
    const relayClient = yield* ManagedRelay.ManagedRelayClient;
    const m = yield* Effect.promise(() => getMessages());
    // Replaced after the install step; the steps below read it when they run.
    let clerkToken = input.clerkToken;
    const report = (remoteControl: SignInRemoteControl) =>
      Effect.sync(() => input.onRemoteControl?.(remoteControl));
    // A link without a tunnel needs no tunnel program, so this path never asks to install one.
    const joinWithRemoteControlOff = Effect.gen(function* () {
      yield* report("off");
      yield* linkEnvironmentToCloud({ target, clerkToken, mode: "publish_only" });
      return "off" as const;
    });

    const reservation = yield* relayClient
      .reserveEnvironmentRemoteControl({ clerkToken, environmentId })
      .pipe(Effect.mapError(relayFailure));
    if (reservation.decision === "closed") return yield* joinWithRemoteControlOff;

    // The relay forgets an unreleased reservation after 15 minutes; until then the account's
    // other computers would sign in with remote control off for nothing.
    const release = Effect.suspend(() =>
      relayClient.releaseEnvironmentRemoteControlReservation({
        clerkToken,
        environmentId,
        requestId: reservation.requestId,
      }),
    ).pipe(Effect.ignore);

    const signedOut = (cause?: unknown) =>
      new CloudEnvironmentLinkError({
        message: m(msg("Sign in to Bottega Connect before enabling this.")),
        ...(cause === undefined ? {} : { cause }),
      });
    // The user can take minutes at the install prompt. What follows it runs with a token read
    // after it, and only for the account that got the reservation.
    const tokenAfterInstall = Effect.gen(function* () {
      const token = yield* Effect.tryPromise({
        try: () => input.freshClerkToken(),
        catch: signedOut,
      });
      if (!token) return yield* signedOut();
      const [before, after] = yield* Effect.all([
        tokenAccount(input.clerkToken),
        tokenAccount(token),
      ]);
      if (Option.isSome(before) && Option.isSome(after) && before.value !== after.value) {
        return yield* signedOut();
      }
      return token;
    });

    const turnOn = Effect.gen(function* () {
      yield* report("on");
      // Only the computer that holds the reservation is asked to install the tunnel program.
      const installed = yield* ensureRelayClientAvailable(environmentId).pipe(Effect.result);
      // Without a token of this account nothing below can run. The reservation is given back
      // first, with the token from before the prompt: it may still work, and it is never the
      // token of another account.
      clerkToken = yield* tokenAfterInstall.pipe(Effect.tapError(() => release));
      if (installed._tag === "Failure") {
        yield* release;
        // The computer joins with remote control off either way; a user who cancelled knows,
        // but an install that failed on its own would otherwise stay silent.
        if (installed.failure.installCancelled !== true) {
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
        relayClientChecked: true,
      }).pipe(Effect.result);
      if (linked._tag === "Success") return "on" as const;
      // The relay starts the join below with a teardown of what this computer left. That is
      // safe because the refused attempt was this computer's only one: the sign-in link runs
      // as a serial command per computer, so no newer attempt of it can be in flight.
      if (reservationRefused(linked.failure)) return yield* joinWithRemoteControlOff;
      yield* release;
      // The plan gives this computer no place. It still joins the account, with remote control off.
      if (planRefused(linked.failure)) return yield* joinWithRemoteControlOff;
      return yield* linked.failure;
    });
    return yield* turnOn.pipe(Effect.onInterrupt(() => release));
  },
);
