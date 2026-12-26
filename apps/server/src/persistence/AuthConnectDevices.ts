import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

// bottega: Track an event for every login, even when the same proof key returns.
import { ConnectDeviceNotice, ConnectNoticeIdentity } from "@t3tools/contracts/bottega";
import { recordConnectNotice } from "../bottega/connectNoticeStore.ts";
import { AuthClientMetadata } from "@t3tools/contracts/auth";

import { type AuthPairingLinkRepositoryError, PersistenceSqlError } from "./Errors.ts";

export const AuthConnectDeviceRecord = Schema.Struct({
  // bottega: A pre-upgrade key has no notice until it connects again.
  notice: Schema.NullOr(Schema.fromJsonString(ConnectDeviceNotice)),
  proofKeyThumbprint: Schema.String,
  client: Schema.NullOr(Schema.fromJsonString(AuthClientMetadata)),
  approvedAt: Schema.DateTimeUtcFromString,
});
export type AuthConnectDeviceRecord = typeof AuthConnectDeviceRecord.Type;

const TrustInput = Schema.Struct({
  // bottega: Never infer a verified account from the device label or client metadata.
  identity: Schema.optionalKey(ConnectNoticeIdentity),
  proofKeyThumbprint: Schema.String,
  client: Schema.NullOr(Schema.fromJsonString(AuthClientMetadata)),
  approvedAt: Schema.DateTimeUtcFromString,
});

const TrustFromActiveConnectRequestInput = Schema.Struct({
  pairingLinkId: Schema.String,
  approvedAt: Schema.DateTimeUtcFromString,
});

const ThumbprintInput = Schema.Struct({ proofKeyThumbprint: Schema.String });

const RemoveAllExceptInput = Schema.Struct({
  keepProofKeyThumbprint: Schema.NullOr(Schema.String),
});

/** T3 Connect device keys this environment lets in without asking. A key leaves when revoked. */
export class AuthConnectDeviceRepository extends Context.Service<
  AuthConnectDeviceRepository,
  {
    /** Adds the key, or refreshes how an already trusted key describes itself. */
    readonly trust: (
      input: typeof TrustInput.Type,
    ) => Effect.Effect<void, AuthPairingLinkRepositoryError>;
    /** Atomically trusts the device key only if its approval-waiting pairing link is still active. */
    readonly trustFromActiveConnectRequest: (
      input: typeof TrustFromActiveConnectRequestInput.Type,
    ) => Effect.Effect<boolean, AuthPairingLinkRepositoryError>;
    readonly isTrusted: (
      proofKeyThumbprint: string,
    ) => Effect.Effect<boolean, AuthPairingLinkRepositoryError>;
    readonly list: () => Effect.Effect<
      ReadonlyArray<AuthConnectDeviceRecord>,
      AuthPairingLinkRepositoryError
    >;
    readonly remove: (
      proofKeyThumbprint: string,
    ) => Effect.Effect<boolean, AuthPairingLinkRepositoryError>;
    readonly removeAllExcept: (
      keepProofKeyThumbprint: string | null,
    ) => Effect.Effect<number, AuthPairingLinkRepositoryError>;
  }
>()("bottega/persistence/AuthConnectDevices/AuthConnectDeviceRepository") {}

const sqlError = (operation: string) => (cause: unknown) =>
  new PersistenceSqlError({ operation, cause });

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const trustRow = SqlSchema.void({
    Request: TrustInput,
    execute: ({ proofKeyThumbprint, client, approvedAt }) =>
      sql`
        INSERT INTO auth_connect_devices (proof_key_thumbprint, client_json, approved_at)
        VALUES (${proofKeyThumbprint}, ${client}, ${approvedAt})
        ON CONFLICT (proof_key_thumbprint) DO UPDATE
          SET client_json = COALESCE(excluded.client_json, auth_connect_devices.client_json)
      `,
  });

  const trustFromActiveConnectRequestRows = SqlSchema.findAll({
    Request: TrustFromActiveConnectRequestInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ pairingLinkId, approvedAt }) =>
      sql`
        INSERT INTO auth_connect_devices (proof_key_thumbprint, client_json, approved_at)
        SELECT proof_key_thumbprint, requested_client_json, ${approvedAt}
        FROM auth_pairing_links
        WHERE id = ${pairingLinkId}
          AND requires_connect_approval = 1
          AND proof_key_thumbprint IS NOT NULL
          AND revoked_at IS NULL
          AND consumed_at IS NULL
          AND expires_at > ${approvedAt}
        ON CONFLICT (proof_key_thumbprint) DO UPDATE
          SET client_json = COALESCE(excluded.client_json, auth_connect_devices.client_json)
        RETURNING proof_key_thumbprint AS "proofKeyThumbprint"
      `,
  });

  const isTrustedRow = SqlSchema.findAll({
    Request: ThumbprintInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ proofKeyThumbprint }) =>
      sql`
        SELECT proof_key_thumbprint AS "proofKeyThumbprint"
        FROM auth_connect_devices
        WHERE proof_key_thumbprint = ${proofKeyThumbprint}
      `,
  });

  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: AuthConnectDeviceRecord,
    execute: () =>
      sql`
        SELECT
          d.proof_key_thumbprint AS "proofKeyThumbprint",
          d.client_json AS "client",
          d.approved_at AS "approvedAt",
          -- bottega: Keep the account id on the host.
          CASE WHEN n.event_id IS NOT NULL THEN json_object(
            'eventId', n.event_id, 'occurredAt', n.occurred_at,
            'approved', json(iif(n.approved, 'true', 'false')),
            'reauthorized', json(iif(n.reauthorized, 'true', 'false')),
            'verified', json(iif(n.user_id IS NOT NULL, 'true', 'false'))
          ) END AS notice
        FROM auth_connect_devices d
        LEFT JOIN bottega_connect_notices n ON d.proof_key_thumbprint = n.proof_key_thumbprint AND n.retired = 0
        ORDER BY d.approved_at DESC, d.proof_key_thumbprint
      `,
  });

  const removeRows = SqlSchema.findAll({
    Request: ThumbprintInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ proofKeyThumbprint }) =>
      sql`
        DELETE FROM auth_connect_devices
        WHERE proof_key_thumbprint = ${proofKeyThumbprint}
        RETURNING proof_key_thumbprint AS "proofKeyThumbprint"
      `,
  });

  const removeAllExceptRows = SqlSchema.findAll({
    Request: RemoveAllExceptInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ keepProofKeyThumbprint }) =>
      sql`
        DELETE FROM auth_connect_devices
        WHERE proof_key_thumbprint IS NOT ${keepProofKeyThumbprint}
        RETURNING proof_key_thumbprint AS "proofKeyThumbprint"
      `,
  });

  const trust: AuthConnectDeviceRepository["Service"]["trust"] = (input) =>
    // bottega: Preserve the original trust time but rotate the event on a new login.
    trustRow(input).pipe(
      Effect.andThen(
        recordConnectNotice(
          sql,
          input.proofKeyThumbprint,
          input.approvedAt.epochMilliseconds,
          false,
          input.identity,
        ),
      ),
      sql.withTransaction,
      Effect.mapError(sqlError("AuthConnectDeviceRepository.trust")),
    );

  const trustFromActiveConnectRequest: AuthConnectDeviceRepository["Service"]["trustFromActiveConnectRequest"] =
    (input) =>
      trustFromActiveConnectRequestRows(input).pipe(
        // bottega: Only this successful approval suppresses a warning for this grant.
        Effect.tap((rows) =>
          Effect.forEach(rows, (row) =>
            recordConnectNotice(
              sql,
              row.proofKeyThumbprint,
              input.approvedAt.epochMilliseconds,
              true,
            ),
          ),
        ),
        sql.withTransaction,
        Effect.map((rows) => rows.length > 0),
        Effect.mapError(sqlError("AuthConnectDeviceRepository.trustFromActiveConnectRequest")),
      );

  const isTrusted: AuthConnectDeviceRepository["Service"]["isTrusted"] = (proofKeyThumbprint) =>
    isTrustedRow({ proofKeyThumbprint }).pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows.length > 0),
      Effect.mapError(sqlError("AuthConnectDeviceRepository.isTrusted")),
    );

  const list: AuthConnectDeviceRepository["Service"]["list"] = () =>
    listRows(undefined).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(sqlError("AuthConnectDeviceRepository.list")),
    );

  const remove: AuthConnectDeviceRepository["Service"]["remove"] = (proofKeyThumbprint) =>
    removeRows({ proofKeyThumbprint }).pipe(
      Effect.map((rows) => rows.length > 0),
      Effect.mapError(sqlError("AuthConnectDeviceRepository.remove")),
    );

  const removeAllExcept: AuthConnectDeviceRepository["Service"]["removeAllExcept"] = (
    keepProofKeyThumbprint,
  ) =>
    removeAllExceptRows({ keepProofKeyThumbprint }).pipe(
      Effect.map((rows) => rows.length),
      Effect.mapError(sqlError("AuthConnectDeviceRepository.removeAllExcept")),
    );

  return {
    trust,
    trustFromActiveConnectRequest,
    isTrusted,
    list,
    remove,
    removeAllExcept,
  } satisfies AuthConnectDeviceRepository["Service"];
});

export const layer = Layer.effect(AuthConnectDeviceRepository, make);
