import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import { RelayManagedEndpoint } from "@t3tools/contracts/relay";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { ConnectionAttemptError } from "../connection/model.ts";

export class RemoteDpopAccessToken extends Schema.Class<RemoteDpopAccessToken>(
  "@t3tools/client-runtime/authorization/RemoteDpopAccessToken",
)({
  environmentId: EnvironmentId,
  accountId: Schema.optionalKey(Schema.String),
  label: Schema.String,
  endpoint: RelayManagedEndpoint,
  accessToken: Schema.String,
  expiresAtEpochMs: Schema.Number,
  dpopThumbprint: Schema.String,
  /** Its tunnel gave no answer, so only direct addresses still use it. */
  tunnelFailed: Schema.optionalKey(Schema.Boolean),
  // bottega: Persist the verified HTTPS descriptor alongside the Connect token to skip cold-start descriptor RTTs.
  descriptor: Schema.optionalKey(ExecutionEnvironmentDescriptor),
  // bottega: Keep the login, verified tunnel and host check tied to this exact credential.
  signInId: Schema.optionalKey(Schema.String),
  verifiedConnectOrigin: Schema.optionalKey(Schema.String),
  connectCheckedAt: Schema.optionalKey(Schema.String),
  connectRenewalCapped: Schema.optionalKey(Schema.Literal(true)),
}) {}

// bottega: Match a complete revision even after secure storage decodes a new object.
export const sameTokenRevision = Schema.toEquivalence(Schema.UndefinedOr(RemoteDpopAccessToken));

export class RemoteDpopAccessTokenStore extends Context.Service<
  RemoteDpopAccessTokenStore,
  {
    readonly get: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<Option.Option<RemoteDpopAccessToken>, ConnectionAttemptError>;
    // bottega: Compare the revision again inside the platform's catalog update.
    readonly put: (
      token: RemoteDpopAccessToken,
      expected: RemoteDpopAccessToken | undefined,
    ) => Effect.Effect<void, ConnectionAttemptError>;
    readonly remove: (
      environmentId: EnvironmentId,
      expected: RemoteDpopAccessToken,
    ) => Effect.Effect<void, ConnectionAttemptError>;
  }
>()("@t3tools/client-runtime/authorization/tokenStore/RemoteDpopAccessTokenStore") {}

export const make = (service: RemoteDpopAccessTokenStore["Service"]) =>
  RemoteDpopAccessTokenStore.of(service);
