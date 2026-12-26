/**
 * [INPUT]: A linked account, an opaque login id, a device key and a host's last applied version.
 * [OUTPUT]: Account submissions, host checks, receipts and the check time shared with tokens and sockets.
 * [POS]: Shared relay, host and client contract. Only a complete check can advance the host clock.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import {
  EnvironmentId,
  NonNegativeInt,
  PositiveInt,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

const identifier = TrimmedNonEmptyString.check(Schema.isMaxLength(191));
export const ConnectRevocationTarget = Schema.Struct({
  proofKeyThumbprint: identifier,
  signInId: identifier,
  environmentId: Schema.optionalKey(EnvironmentId),
});
export type ConnectRevocationTarget = typeof ConnectRevocationTarget.Type;

export const ConnectRevocationRecord = Schema.Struct({
  ...ConnectRevocationTarget.fields,
  version: PositiveInt,
});
export type ConnectRevocationRecord = typeof ConnectRevocationRecord.Type;

export const ConnectRevocationCheck = Schema.Struct({
  userId: identifier,
  version: Schema.NullOr(NonNegativeInt),
});
export type ConnectRevocationCheck = typeof ConnectRevocationCheck.Type;

export const ConnectCheckTime = Schema.String.check(
  Schema.makeFilter(
    (s) => Number.isFinite(Date.parse(s)) && DateTime.formatIso(DateTime.makeUnsafe(s)) === s,
  ),
);

/** A hint to renew on this socket's grant, never an authorization in itself. */
export const ConnectCheckNotification = Schema.Struct({ checkedAt: ConnectCheckTime });
export type ConnectCheckNotification = typeof ConnectCheckNotification.Type;

export const ConnectRevocationSnapshot = Schema.Struct({
  userId: identifier,
  environmentId: EnvironmentId,
  version: NonNegativeInt,
  checkedAt: ConnectCheckTime,
  complete: Schema.Literal(true),
  unchanged: Schema.Boolean,
  count: NonNegativeInt,
  records: Schema.Array(ConnectRevocationRecord),
}).check(
  Schema.makeFilter(
    ({ records, count, version, unchanged }) =>
      count === records.length &&
      (!unchanged || count === 0) &&
      records.every(
        (record, index) =>
          record.version <= version && record.version > (records[index - 1]?.version ?? 0),
      ),
  ),
);
export type ConnectRevocationSnapshot = typeof ConnectRevocationSnapshot.Type;

export const ConnectRevocationReceipt = Schema.Struct({
  userId: identifier,
  version: PositiveInt,
  applied: Schema.Boolean,
});
export type ConnectRevocationReceipt = typeof ConnectRevocationReceipt.Type;

export const ConnectRevocationAcknowledgement = Schema.Struct({
  version: PositiveInt,
  acknowledged: Schema.Boolean,
});
export type ConnectRevocationAcknowledgement = typeof ConnectRevocationAcknowledgement.Type;

export const ConnectRevocationSubmission = Schema.Struct({
  userId: identifier,
  target: ConnectRevocationTarget,
  // Compare cached hosts with the account inventory. A hint never authorizes delivery.
  expectedHosts: Schema.optionalKey(Schema.Array(EnvironmentId)),
  removeLink: Schema.optionalKey(Schema.Literal(true)),
});
export type ConnectRevocationSubmission = typeof ConnectRevocationSubmission.Type;

export const ConnectRevocationProgress = Schema.Struct({
  userId: identifier,
  version: PositiveInt,
  complete: Schema.Literal(true),
  count: NonNegativeInt,
  unverifiedHosts: Schema.Array(EnvironmentId),
  linkStatus: Schema.optionalKey(Schema.Literals(["removed", "replaced", "unverified", "failed"])),
  pending: Schema.Array(
    Schema.Struct({
      environmentId: EnvironmentId,
      status: Schema.Literals(["pending", "failed"]),
    }),
  ),
}).check(
  Schema.makeFilter(
    ({ count, pending }) =>
      count === pending.length && new Set(pending.map((row) => row.environmentId)).size === count,
  ),
);
export type ConnectRevocationProgress = typeof ConnectRevocationProgress.Type;
