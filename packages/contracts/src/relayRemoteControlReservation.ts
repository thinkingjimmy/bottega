/**
 * [INPUT]: Effect Schema and the shared identifiers.
 * [OUTPUT]: The wire shapes of a remote control reservation: its id, the reserve decision, the release parameters, and the link refusal.
 * [POS]: Bottega Connect contract for "only the first computer of an account turns remote control on at sign-in"; relay.ts adds the endpoints.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

import { EnvironmentId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const RelayRemoteControlReservationId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^rcr_[A-Za-z0-9_-]{16,59}$/u),
);
export type RelayRemoteControlReservationId = typeof RelayRemoteControlReservationId.Type;

/**
 * "open": no computer of the account has remote control on and no other computer holds a
 * reservation, so this computer may turn it on and names `requestId` in its link request.
 * "closed": the computer joins the account with remote control off.
 */
export const RelayRemoteControlReservationResponse = Schema.Union([
  Schema.Struct({
    decision: Schema.Literal("open"),
    requestId: RelayRemoteControlReservationId,
    expiresAt: TrimmedNonEmptyString,
  }),
  Schema.Struct({ decision: Schema.Literal("closed") }),
]);
export type RelayRemoteControlReservationResponse =
  typeof RelayRemoteControlReservationResponse.Type;

/** The request id is part of the address: a late release with an old id finds nothing to release. */
export const RelayRemoteControlReservationParams = Schema.Struct({
  environmentId: EnvironmentId,
  requestId: RelayRemoteControlReservationId,
});

/**
 * The link named a reservation that is missing, expired, or another computer's, and meanwhile
 * another computer turned remote control on or reserved it. The computer links without a tunnel.
 */
export class RelayRemoteControlReservationInvalidError extends Schema.TaggedError<RelayRemoteControlReservationInvalidError>()(
  "RelayRemoteControlReservationInvalidError",
  {
    code: Schema.Literal("remote_control_reservation_invalid"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The remote control reservation is no longer valid";
  }
}
