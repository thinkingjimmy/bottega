/**
 * [INPUT]: A verified Connect sign-in and the host's device trust event.
 * [OUTPUT]: Device notice identity, access snapshot metadata and host and relay sync messages.
 * [POS]: Notice receipts are separate from pairing requests, access grants and revocations.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const CONNECT_NOTICE_LIFETIME_MS = 30 * 86_400_000;

const OpaqueId = Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/u));
const DeviceKey = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u));

/** Only the verified mint supplies this identity. Client metadata alone never does. */
export const ConnectNoticeIdentity = Schema.Struct({
  userId: TrimmedNonEmptyString.check(Schema.isMaxLength(191)),
  signInId: OpaqueId,
});
export type ConnectNoticeIdentity = typeof ConnectNoticeIdentity.Type;

export const ConnectDeviceNotice = Schema.Struct({
  eventId: OpaqueId,
  occurredAt: NonNegativeInt,
  approved: Schema.Boolean,
  reauthorized: Schema.Boolean,
  verified: Schema.Boolean,
});
export type ConnectDeviceNotice = typeof ConnectDeviceNotice.Type;

/** The host checks the exact event before saving a persistent incoming block.
 * Legacy devices have only the original approval time.
 */
export const DisconnectDeviceNotice = Schema.Struct({
  proofKeyThumbprint: TrimmedNonEmptyString,
  eventId: Schema.NullOr(OpaqueId),
  occurredAt: NonNegativeInt,
});
export type DisconnectDeviceNotice = typeof DisconnectDeviceNotice.Type;

/** The host resolves every other field from its access records. */
export const ConnectNoticeRequest = Schema.Struct({
  eventId: OpaqueId,
  action: Schema.Literals(["inspect", "read", "confirm"]),
});
export type ConnectNoticeRequest = typeof ConnectNoticeRequest.Type;

export const ConnectNoticeResult = Schema.Struct({
  eventId: OpaqueId,
  status: Schema.Literals(["unread", "read", "recognized", "unavailable"]),
  canConfirm: Schema.Boolean,
  // A manager can lack permission to confirm an event that is only read.
  confirmed: Schema.optionalKey(Schema.Literal(true)),
});
export type ConnectNoticeResult = typeof ConnectNoticeResult.Type;

/** The environment credential identifies the reporting computer. */
export const RelayDeviceNoticeRequest = Schema.Struct({
  ...ConnectNoticeIdentity.fields,
  proofKeyThumbprint: DeviceKey,
  eventId: OpaqueId,
  action: Schema.Literals(["inspect", "read", "confirm", "forget"]),
  reauthorized: Schema.Boolean,
  occurredAt: NonNegativeInt,
});
export type RelayDeviceNoticeRequest = typeof RelayDeviceNoticeRequest.Type;
