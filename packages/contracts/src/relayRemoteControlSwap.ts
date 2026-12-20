/**
 * [INPUT]: Effect Schema and the shared identifiers.
 * [OUTPUT]: The wire shapes of a remote control swap: its id, the prepare request and answer, the cancel parameters, the confirm request, and the four refusals.
 * [POS]: Bottega Connect contract for "switch to this computer" on a full account; relay.ts adds the endpoints.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

import { EnvironmentId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const RelayRemoteControlSwapId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^rcs_[A-Za-z0-9_-]{16,59}$/u),
);
export type RelayRemoteControlSwapId = typeof RelayRemoteControlSwapId.Type;

/** The computer of the account that turns off when the swap is confirmed. */
export const RelayRemoteControlSwapPrepareRequest = Schema.Struct({
  replacedEnvironmentId: EnvironmentId,
});
export type RelayRemoteControlSwapPrepareRequest = typeof RelayRemoteControlSwapPrepareRequest.Type;

/**
 * The swap is pending until `expiresAt`. The new computer names `requestId` in its link request
 * and, once its tunnel is connected, in its confirmation.
 */
export const RelayRemoteControlSwapPrepareResponse = Schema.Struct({
  requestId: RelayRemoteControlSwapId,
  expiresAt: TrimmedNonEmptyString,
});
export type RelayRemoteControlSwapPrepareResponse =
  typeof RelayRemoteControlSwapPrepareResponse.Type;

/** The request id is part of the address: a late cancel with an old id finds nothing to cancel. */
export const RelayRemoteControlSwapParams = Schema.Struct({
  environmentId: EnvironmentId,
  requestId: RelayRemoteControlSwapId,
});

/** Sent by the new computer itself, with its environment credential. */
export const RelayRemoteControlSwapConfirmRequest = Schema.Struct({
  cloudUserId: TrimmedNonEmptyString,
  requestId: RelayRemoteControlSwapId,
});
export type RelayRemoteControlSwapConfirmRequest = typeof RelayRemoteControlSwapConfirmRequest.Type;

/** The account has room: the computer turns remote control on with an ordinary link. */
export class RelayRemoteControlSwapNotFullError extends Schema.TaggedError<RelayRemoteControlSwapNotFullError>()(
  "RelayRemoteControlSwapNotFullError",
  {
    code: Schema.Literal("remote_control_swap_not_full"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The account has room for this computer, so nothing needs to be replaced";
  }
}

/** The computer to replace does not have remote control on in this account. */
export class RelayRemoteControlSwapReplacedNotOnError extends Schema.TaggedError<RelayRemoteControlSwapReplacedNotOnError>()(
  "RelayRemoteControlSwapReplacedNotOnError",
  {
    code: Schema.Literal("remote_control_swap_replaced_not_on"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "Remote control is not on for the computer to replace";
  }
}

/** One of the two computers is part of another swap that is not finished. */
export class RelayRemoteControlSwapPendingError extends Schema.TaggedError<RelayRemoteControlSwapPendingError>()(
  "RelayRemoteControlSwapPendingError",
  {
    code: Schema.Literal("remote_control_swap_pending"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "Another remote control swap of this account is not finished";
  }
}

/**
 * The swap with this request id does not hold: it is unknown, expired, cancelled, or the two
 * computers are no longer as they were. The relay has withdrawn what the swap made, and the
 * computer to replace is untouched.
 */
export class RelayRemoteControlSwapInvalidError extends Schema.TaggedError<RelayRemoteControlSwapInvalidError>()(
  "RelayRemoteControlSwapInvalidError",
  {
    code: Schema.Literal("remote_control_swap_invalid"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The remote control swap is no longer valid";
  }
}
