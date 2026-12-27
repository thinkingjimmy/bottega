/**
 * [INPUT]: The relay's refusal of one connection attempt and the saved routes of its computer.
 * [OUTPUT]: pausedRelayRefusal: the plan refusal that ends an attempt of a relay-only computer, stamped with its time.
 * [POS]: Where the connection driver follows a pause. remoteControlResume.ts ends it, and environmentAvailability.ts decides what a screen shows.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import { ConnectionBlockedError, type ConnectionAttemptError } from "../connection/model.ts";
import { isRelayOnlyConnection } from "./connectCompatibility.ts";

/** The refusal with its time: only a listing that is newer than it ends the pause. */
export const stampPauseRefusal = Effect.fnUntraced(function* (
  relayRefused: ConnectionBlockedError,
) {
  return new ConnectionBlockedError({
    reason: relayRefused.reason,
    detail: relayRefused.detail,
    ...(relayRefused.i18nMessage !== undefined ? { i18nMessage: relayRefused.i18nMessage } : {}),
    ...(relayRefused.traceId !== undefined ? { traceId: relayRefused.traceId } : {}),
    ...(relayRefused.hop !== undefined ? { hop: relayRefused.hop } : {}),
    ...(relayRefused.failureCause !== undefined ? { failureCause: relayRefused.failureCause } : {}),
    refusedAt: yield* Clock.currentTimeMillis,
  });
});

/**
 * The failure of an attempt that the relay refused because the account's plan has ended, for
 * a computer whose other routes were all learned through the relay. A learned route that
 * failed for an ordinary reason does not change the answer: the computer lets no device in.
 * Undefined for a computer with a route of its own (direct or SSH), which stays retryable.
 */
export const pausedRelayRefusal = Effect.fnUntraced(function* (
  entry: ConnectionCatalogEntry,
  relayRefused: ConnectionAttemptError | undefined,
) {
  if (
    relayRefused?._tag !== "ConnectionBlockedError" ||
    relayRefused.failureCause !== "remote_control_paused" ||
    !isRelayOnlyConnection(entry)
  ) {
    return undefined;
  }
  return yield* stampPauseRefusal(relayRefused);
});
