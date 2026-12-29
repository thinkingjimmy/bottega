import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import {
  // bottega: UI type bound at issue or first eligible renewal.
  AppClientSurface,
  AuthClientMetadataDeviceType,
  AuthEnvironmentScopes,
  ServerAuthSessionMethod,
} from "@t3tools/contracts/auth";
// bottega: Persist client_environment_id on auth_sessions for offline peer-link revocation.
import { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";

import {
  type AuthSessionRepositoryError,
  PersistenceDecodeError,
  type PersistenceErrorCorrelation,
  PersistenceSqlError,
} from "./Errors.ts";

// bottega: Decode client surface values from legacy and current sessions.
const isAppClientSurface = Schema.is(AppClientSurface);

export const AuthSessionClientMetadataRecord = Schema.Struct({
  label: Schema.NullOr(Schema.String),
  ipAddress: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
  deviceType: AuthClientMetadataDeviceType,
  os: Schema.NullOr(Schema.String),
  browser: Schema.NullOr(Schema.String),
  // bottega: Persist peer-link environmentId on auth sessions for offline Connect sign-out/disconnect revocation.
  environmentId: Schema.optionalKey(Schema.NullOr(EnvironmentId)),
  // bottega: Persist the peer-link identity so Connect revocation ends unattributed peer links too.
  peerLink: Schema.optionalKey(Schema.Boolean),
  // bottega: A delayed sign-out applies to one login on this device.
  signInId: Schema.optionalKey(Schema.String),
  // bottega: A legacy session may not have reported its surface yet.
  surface: Schema.optionalKey(AppClientSurface),
});
export type AuthSessionClientMetadataRecord = typeof AuthSessionClientMetadataRecord.Type;

export const AuthSessionRecord = Schema.Struct({
  sessionId: AuthSessionId,
  // bottega: Keep the device key with both the initial snapshot and later session updates.
  proofKeyThumbprint: Schema.optionalKey(Schema.String),
  subject: Schema.String,
  scopes: AuthEnvironmentScopes,
  method: ServerAuthSessionMethod,
  client: AuthSessionClientMetadataRecord,
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  lastConnectedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  revokedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});
export type AuthSessionRecord = typeof AuthSessionRecord.Type;

export const CreateAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  subject: Schema.String,
  scopes: AuthEnvironmentScopes,
  method: ServerAuthSessionMethod,
  client: AuthSessionClientMetadataRecord,
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  proofKeyThumbprint: Schema.optionalKey(Schema.String),
});
export type CreateAuthSessionInput = typeof CreateAuthSessionInput.Type;

export const CreateReplacingActiveAuthSessionInput = Schema.Struct({
  session: CreateAuthSessionInput,
  revokedAt: Schema.DateTimeUtcFromString,
  replaceSessionId: Schema.optionalKey(AuthSessionId),
});
export type CreateReplacingActiveAuthSessionInput =
  typeof CreateReplacingActiveAuthSessionInput.Type;

export const GetAuthSessionByIdInput = Schema.Struct({
  sessionId: AuthSessionId,
});
export type GetAuthSessionByIdInput = typeof GetAuthSessionByIdInput.Type;

export const ListActiveAuthSessionsInput = Schema.Struct({
  now: Schema.DateTimeUtcFromString,
  connectedSessionIds: Schema.optionalKey(Schema.Array(AuthSessionId)),
});
export type ListActiveAuthSessionsInput = typeof ListActiveAuthSessionsInput.Type;

export const RevokeAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeAuthSessionInput = typeof RevokeAuthSessionInput.Type;

export const ExtendAuthSessionInput = Schema.Struct({
  // bottega: Only fill a missing value.
  clientSurface: Schema.optionalKey(AppClientSurface),
  sessionId: AuthSessionId,
  expiresAt: Schema.DateTimeUtcFromString,
  now: Schema.DateTimeUtcFromString,
  /** When set, only a row whose expiry is at or before this is moved. */
  onlyIfExpiresBy: Schema.optional(Schema.DateTimeUtcFromString),
});
export type ExtendAuthSessionInput = typeof ExtendAuthSessionInput.Type;

export const RevokeOtherAuthSessionsInput = Schema.Struct({
  currentSessionId: AuthSessionId,
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeOtherAuthSessionsInput = typeof RevokeOtherAuthSessionsInput.Type;

export const RevokeAuthSessionsByProofKeyInput = Schema.Struct({
  proofKeyThumbprint: Schema.String,
  // bottega: Optionally scope proof-key revocation to one session subject (e.g. cloud-connect).
  subject: Schema.optionalKey(Schema.String),
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeAuthSessionsByProofKeyInput = typeof RevokeAuthSessionsByProofKeyInput.Type;

export const SetAuthSessionLastConnectedAtInput = Schema.Struct({
  sessionId: AuthSessionId,
  lastConnectedAt: Schema.DateTimeUtcFromString,
});
export type SetAuthSessionLastConnectedAtInput = typeof SetAuthSessionLastConnectedAtInput.Type;

export class AuthSessionRepository extends Context.Service<
  AuthSessionRepository,
  {
    readonly create: (
      input: CreateAuthSessionInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    readonly createReplacingActive: (
      input: CreateReplacingActiveAuthSessionInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    readonly createIfAbsent: (
      input: CreateAuthSessionInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    readonly getById: (
      input: GetAuthSessionByIdInput,
    ) => Effect.Effect<Option.Option<AuthSessionRecord>, AuthSessionRepositoryError>;
    readonly listActive: (
      input: ListActiveAuthSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionRecord>, AuthSessionRepositoryError>;
    readonly revoke: (
      input: RevokeAuthSessionInput,
    ) => Effect.Effect<boolean, AuthSessionRepositoryError>;
    /** Moves a live session's expiry; false when it is revoked, expired, missing or past `onlyIfExpiresBy`. */
    readonly extend: (
      input: ExtendAuthSessionInput,
    ) => Effect.Effect<boolean, AuthSessionRepositoryError>;
    readonly revokeAllExcept: (
      input: RevokeOtherAuthSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    readonly setLastConnectedAt: (
      input: SetAuthSessionLastConnectedAtInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    readonly getProofKeyThumbprint: (
      input: GetAuthSessionByIdInput,
    ) => Effect.Effect<Option.Option<string>, AuthSessionRepositoryError>;
    readonly revokeByProofKey: (
      input: RevokeAuthSessionsByProofKeyInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
  }
>()("bottega/persistence/AuthSessions/AuthSessionRepository") {}

const AuthSessionDbRow = Schema.Struct({
  sessionId: AuthSessionId,
  // bottega: Existing sessions already store this public identifier.
  proofKeyThumbprint: Schema.NullOr(Schema.String),
  subject: Schema.String,
  scopes: Schema.fromJsonString(AuthEnvironmentScopes),
  method: ServerAuthSessionMethod,
  clientLabel: Schema.NullOr(Schema.String),
  clientIpAddress: Schema.NullOr(Schema.String),
  clientUserAgent: Schema.NullOr(Schema.String),
  clientDeviceType: Schema.Literals(["desktop", "mobile", "tablet", "bot", "unknown"]),
  clientOs: Schema.NullOr(Schema.String),
  clientBrowser: Schema.NullOr(Schema.String),
  // bottega: Decode persisted peer-link environmentId on auth sessions.
  clientEnvironmentId: Schema.NullOr(EnvironmentId),
  // bottega: Decode the persisted peer-link identity (SQLite integer).
  clientPeerLink: Schema.NullOr(Schema.Number),
  // bottega: Sessions from before login tracking have no id.
  // bottega: Ignore unknown legacy values when determining App access.
  clientSurface: Schema.Unknown,
  clientSignInId: Schema.NullOr(Schema.String),
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  lastConnectedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  revokedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});

const AuthSessionRawDbRow = Schema.Struct({
  sessionId: Schema.String,
  // bottega: Decode the key with the rest of the session.
  proofKeyThumbprint: Schema.Unknown,
  subject: Schema.Unknown,
  scopes: Schema.Unknown,
  method: Schema.Unknown,
  clientLabel: Schema.Unknown,
  clientIpAddress: Schema.Unknown,
  clientUserAgent: Schema.Unknown,
  clientDeviceType: Schema.Unknown,
  clientOs: Schema.Unknown,
  clientBrowser: Schema.Unknown,
  // bottega: Decode persisted peer-link environmentId on auth sessions.
  clientEnvironmentId: Schema.Unknown,
  // bottega: Decode the persisted peer-link identity.
  clientPeerLink: Schema.Unknown,
  // bottega: Read the login together with the session.
  // bottega: Ignore unknown legacy values when determining App access.
  clientSurface: Schema.Unknown,
  clientSignInId: Schema.Unknown,
  issuedAt: Schema.Unknown,
  expiresAt: Schema.Unknown,
  lastConnectedAt: Schema.Unknown,
  revokedAt: Schema.Unknown,
});

const decodeAuthSessionDbRow = Schema.decodeUnknownEffect(AuthSessionDbRow);

function toAuthSessionRecord(row: typeof AuthSessionDbRow.Type): AuthSessionRecord {
  return {
    sessionId: row.sessionId,
    // bottega: Unbound sessions have no device key.
    ...(row.proofKeyThumbprint ? { proofKeyThumbprint: row.proofKeyThumbprint } : {}),
    subject: row.subject,
    scopes: row.scopes,
    method: row.method,
    client: {
      // bottega: Unknown surfaces have no restricted App access.
      ...(isAppClientSurface(row.clientSurface) ? { surface: row.clientSurface } : {}),
      label: row.clientLabel,
      ipAddress: row.clientIpAddress,
      userAgent: row.clientUserAgent,
      deviceType: row.clientDeviceType,
      os: row.clientOs,
      browser: row.clientBrowser,
      // bottega: Expose persisted peer-link environmentId on session metadata when present.
      ...(row.clientEnvironmentId ? { environmentId: row.clientEnvironmentId } : {}),
      // bottega: Expose the persisted peer-link identity when present.
      ...(row.clientPeerLink ? { peerLink: true } : {}),
      // bottega: Never infer a previous login from the current device record.
      ...(row.clientSignInId ? { signInId: row.clientSignInId } : {}),
    },
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    lastConnectedAt: row.lastConnectedAt,
    revokedAt: row.revokedAt,
  };
}

function toPersistenceSqlOrDecodeError(
  sqlOperation: string,
  decodeOperation: string,
  correlation?: PersistenceErrorCorrelation,
) {
  return (cause: unknown): AuthSessionRepositoryError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause, correlation)
      : new PersistenceSqlError({
          operation: sqlOperation,
          ...(correlation === undefined ? {} : { correlation }),
          cause,
        });
}

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const insertSessionRow = (ignoreExisting: boolean) =>
    SqlSchema.void({
      Request: CreateAuthSessionInput,
      execute: (input) =>
        sql`
        INSERT INTO auth_sessions (
          session_id,
          subject,
          scopes,
          method,
          client_label,
          client_ip_address,
          client_user_agent,
          client_device_type,
          client_os,
          client_browser,
          -- bottega: Persist peer-link environmentId on auth_sessions.
          client_environment_id,
          -- bottega: Persist the peer-link identity on auth_sessions.
          client_peer_link,
          -- bottega: Record login provenance at session issuance.
          client_surface, -- bottega: authenticated client
          client_sign_in_id,
          issued_at,
          expires_at,
          revoked_at,
          proof_key_thumbprint
        )
        VALUES (
          ${input.sessionId},
          ${input.subject},
          ${JSON.stringify(input.scopes)},
          ${input.method},
          ${input.client.label},
          ${input.client.ipAddress},
          ${input.client.userAgent},
          ${input.client.deviceType},
          ${input.client.os},
          ${input.client.browser},
          ${input.client.environmentId ?? null}, -- bottega: linking peer environmentId
          ${input.client.peerLink === true ? 1 : 0}, -- bottega: peer-link identity
          ${input.client.surface ?? null}, -- bottega: authenticated client
          ${input.client.signInId ?? null}, -- bottega: Connect login
          ${input.issuedAt},
          ${input.expiresAt},
          NULL,
          ${input.proofKeyThumbprint ?? null}
        )
        ${ignoreExisting ? sql`ON CONFLICT(session_id) DO NOTHING` : sql``}
      `,
    });
  const createSessionRow = insertSessionRow(false);
  const createSessionRowIfAbsent = insertSessionRow(true);

  const getSessionRowById = SqlSchema.findOneOption({
    Request: GetAuthSessionByIdInput,
    Result: AuthSessionRawDbRow,
    execute: ({ sessionId }) =>
      sql`
        SELECT
          -- bottega: Live updates carry the same device identity as the snapshot.
          proof_key_thumbprint AS "proofKeyThumbprint",
          session_id AS "sessionId",
          subject AS "subject",
          scopes AS "scopes",
          method AS "method",
          client_label AS "clientLabel",
          client_ip_address AS "clientIpAddress",
          client_user_agent AS "clientUserAgent",
          client_device_type AS "clientDeviceType",
          client_os AS "clientOs",
          client_browser AS "clientBrowser",
          client_environment_id AS "clientEnvironmentId", -- bottega: linking peer environmentId
          client_peer_link AS "clientPeerLink", -- bottega: peer-link identity
          client_surface AS "clientSurface", -- bottega: authenticated client
          client_sign_in_id AS "clientSignInId", -- bottega: Connect login
          issued_at AS "issuedAt",
          expires_at AS "expiresAt",
          last_connected_at AS "lastConnectedAt",
          revoked_at AS "revokedAt"
        FROM auth_sessions
        WHERE session_id = ${sessionId}
      `,
  });

  const revokeActiveSessionsForReplacement = SqlSchema.findAll({
    Request: CreateReplacingActiveAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ session, revokedAt, replaceSessionId }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE ${
          replaceSessionId === undefined
            ? sql`subject = ${session.subject}`
            : sql`session_id = ${replaceSessionId}`
        }
          AND method = ${session.method}
          AND revoked_at IS NULL
          AND expires_at > ${revokedAt}
        RETURNING session_id AS "sessionId"
      `,
  });

  const listActiveSessionRows = SqlSchema.findAll({
    Request: ListActiveAuthSessionsInput,
    Result: AuthSessionRawDbRow,
    execute: ({ now, connectedSessionIds = [] }) =>
      sql`
        SELECT
          -- bottega: Read device identity in the same query as session activity.
          proof_key_thumbprint AS "proofKeyThumbprint",
          session_id AS "sessionId",
          subject AS "subject",
          scopes AS "scopes",
          method AS "method",
          client_label AS "clientLabel",
          client_ip_address AS "clientIpAddress",
          client_user_agent AS "clientUserAgent",
          client_device_type AS "clientDeviceType",
          client_os AS "clientOs",
          client_browser AS "clientBrowser",
          client_environment_id AS "clientEnvironmentId", -- bottega: linking peer environmentId
          client_peer_link AS "clientPeerLink", -- bottega: peer-link identity
          client_surface AS "clientSurface", -- bottega: authenticated client
          client_sign_in_id AS "clientSignInId", -- bottega: Connect login
          issued_at AS "issuedAt",
          expires_at AS "expiresAt",
          last_connected_at AS "lastConnectedAt",
          revoked_at AS "revokedAt"
        FROM auth_sessions
        WHERE revoked_at IS NULL
          AND (expires_at > ${now} OR ${sql.in("session_id", connectedSessionIds)})
        ORDER BY issued_at DESC, session_id DESC
      `,
  });

  const setLastConnectedAtRow = SqlSchema.void({
    Request: SetAuthSessionLastConnectedAtInput,
    execute: ({ sessionId, lastConnectedAt }) =>
      sql`
        UPDATE auth_sessions
        SET last_connected_at = ${lastConnectedAt}
        WHERE session_id = ${sessionId}
          AND revoked_at IS NULL
      `,
  });

  const revokeSessionRows = SqlSchema.findAll({
    Request: RevokeAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ sessionId, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE session_id = ${sessionId}
          AND revoked_at IS NULL
        RETURNING session_id AS "sessionId"
      `,
  });

  const extendSessionRows = SqlSchema.findAll({
    Request: ExtendAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    // bottega: The first renewed surface wins atomically. A conflicting renewal must reconnect.
    execute: ({ sessionId, expiresAt, now, onlyIfExpiresBy, clientSurface }) =>
      sql`
        UPDATE auth_sessions
        SET expires_at = ${expiresAt},
            client_surface = COALESCE(client_surface, ${clientSurface ?? null})
        WHERE session_id = ${sessionId}
          AND (${clientSurface ?? null} IS NULL OR client_surface IS NULL OR client_surface = ${clientSurface ?? null})
          AND revoked_at IS NULL
          AND expires_at > ${now}
          AND (${onlyIfExpiresBy ?? null} IS NULL OR expires_at <= ${onlyIfExpiresBy ?? null})
        RETURNING session_id AS "sessionId"
      `,
  });

  const proofKeyThumbprintRows = SqlSchema.findAll({
    Request: GetAuthSessionByIdInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ sessionId }) =>
      sql`
        SELECT proof_key_thumbprint AS "proofKeyThumbprint"
        FROM auth_sessions
        WHERE session_id = ${sessionId}
          AND proof_key_thumbprint IS NOT NULL
      `,
  });

  const revokeByProofKeyRows = SqlSchema.findAll({
    Request: RevokeAuthSessionsByProofKeyInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ proofKeyThumbprint, subject, revokedAt }) =>
      // bottega: Support subject-scoped proof-key revocation so Connect sign-out leaves direct pairing sessions active.
      subject !== undefined
        ? sql`
            UPDATE auth_sessions
            SET revoked_at = ${revokedAt}
            WHERE proof_key_thumbprint = ${proofKeyThumbprint}
              AND subject = ${subject}
              AND revoked_at IS NULL
            RETURNING session_id AS "sessionId"
          `
        : sql`
            UPDATE auth_sessions
            SET revoked_at = ${revokedAt}
            WHERE proof_key_thumbprint = ${proofKeyThumbprint}
              AND revoked_at IS NULL
            RETURNING session_id AS "sessionId"
          `,
  });

  const revokeOtherSessionRows = SqlSchema.findAll({
    Request: RevokeOtherAuthSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ currentSessionId, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE session_id <> ${currentSessionId}
          AND revoked_at IS NULL
        RETURNING session_id AS "sessionId"
      `,
  });

  const create: AuthSessionRepository["Service"]["create"] = (input) =>
    createSessionRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.create:query",
          "AuthSessionRepository.create:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const createReplacingActive: AuthSessionRepository["Service"]["createReplacingActive"] = (
    input,
  ) =>
    sql
      .withTransaction(
        revokeActiveSessionsForReplacement(input).pipe(
          Effect.flatMap((revokedRows) =>
            createSessionRow(input.session).pipe(
              Effect.as(revokedRows.map((row) => row.sessionId)),
            ),
          ),
        ),
      )
      .pipe(
        Effect.mapError(
          toPersistenceSqlOrDecodeError(
            "AuthSessionRepository.createReplacingActive:query",
            "AuthSessionRepository.createReplacingActive:encodeRequest",
            { sessionId: input.session.sessionId },
          ),
        ),
      );

  const createIfAbsent: AuthSessionRepository["Service"]["createIfAbsent"] = (input) =>
    createSessionRowIfAbsent(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.createIfAbsent:query",
          "AuthSessionRepository.createIfAbsent:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const getById: AuthSessionRepository["Service"]["getById"] = (input) =>
    getSessionRowById(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.getById:query",
          "AuthSessionRepository.getById:decodeRow",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.flatMap((rowOption) =>
        Option.match(rowOption, {
          onNone: () => Effect.succeedNone,
          onSome: (row) =>
            decodeAuthSessionDbRow(row).pipe(
              Effect.mapError((cause) =>
                PersistenceDecodeError.fromSchemaError(
                  "AuthSessionRepository.getById:decodeRow",
                  cause,
                  { sessionId: input.sessionId },
                ),
              ),
              Effect.map((decodedRow) => Option.some(toAuthSessionRecord(decodedRow))),
            ),
        }),
      ),
    );

  const listActive: AuthSessionRepository["Service"]["listActive"] = (input) =>
    listActiveSessionRows(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.listActive:query",
          "AuthSessionRepository.listActive:decodeRows",
        ),
      ),
      Effect.flatMap((rows) =>
        Effect.forEach(rows, (row) =>
          decodeAuthSessionDbRow(row).pipe(
            Effect.mapError((cause) =>
              PersistenceDecodeError.fromSchemaError(
                "AuthSessionRepository.listActive:decodeRows",
                cause,
                { sessionId: row.sessionId },
              ),
            ),
            Effect.map(toAuthSessionRecord),
          ),
        ),
      ),
    );

  const revoke: AuthSessionRepository["Service"]["revoke"] = (input) =>
    revokeSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revoke:query",
          "AuthSessionRepository.revoke:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => rows.length > 0),
    );

  const extend: AuthSessionRepository["Service"]["extend"] = (input) =>
    extendSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.extend:query",
          "AuthSessionRepository.extend:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => rows.length > 0),
    );

  const revokeAllExcept: AuthSessionRepository["Service"]["revokeAllExcept"] = (input) =>
    revokeOtherSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeAllExcept:query",
          "AuthSessionRepository.revokeAllExcept:decodeRows",
          { currentSessionId: input.currentSessionId },
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  const setLastConnectedAt: AuthSessionRepository["Service"]["setLastConnectedAt"] = (input) =>
    setLastConnectedAtRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.setLastConnectedAt:query",
          "AuthSessionRepository.setLastConnectedAt:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const getProofKeyThumbprint: AuthSessionRepository["Service"]["getProofKeyThumbprint"] = (
    input,
  ) =>
    proofKeyThumbprintRows(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.getProofKeyThumbprint:query",
          "AuthSessionRepository.getProofKeyThumbprint:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => Option.fromNullishOr(rows[0]?.proofKeyThumbprint)),
    );

  const revokeByProofKey: AuthSessionRepository["Service"]["revokeByProofKey"] = (input) =>
    revokeByProofKeyRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeByProofKey:query",
          "AuthSessionRepository.revokeByProofKey:decodeRows",
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  return {
    create,
    createReplacingActive,
    createIfAbsent,
    getById,
    listActive,
    revoke,
    extend,
    revokeAllExcept,
    setLastConnectedAt,
    getProofKeyThumbprint,
    revokeByProofKey,
  } satisfies AuthSessionRepository["Service"];
});

export const layer = Layer.effect(AuthSessionRepository, make);
