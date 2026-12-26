/**
 * [INPUT]: Peer identity, bearer session access and the current address revision.
 * [OUTPUT]: Read-only delegation check, health and address refresh contracts.
 * [POS]: Shared protocol for a single direction between two linked environments.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import { AuthMcpClientAccess } from "./auth.ts";
import { EnvironmentId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const PeerLinkAuthorization = Schema.Literals([
  "verified",
  "unresponsive",
  "timeout",
  "unsupported",
  "unverified",
  "forbidden",
  "invalid",
  "revoked",
  "no_route",
]);
export type PeerLinkAuthorization = typeof PeerLinkAuthorization.Type;

export const PeerLinkCheck = Schema.Struct({
  sourceEnvironmentId: EnvironmentId,
  targetEnvironmentId: EnvironmentId,
  access: AuthMcpClientAccess,
});
export type PeerLinkCheck = typeof PeerLinkCheck.Type;

export class PeerLinkRejected extends Schema.TaggedError<PeerLinkRejected>()(
  "PeerLinkRejected",
  { reason: Schema.Literals(["invalid", "revoked"]) },
  { httpApiStatus: 401 },
) {}

/** Only a client with access management may replace a known machine's address set. */
export const PeerLinkRoutes = Schema.Struct({
  environmentId: EnvironmentId,
  revision: TrimmedNonEmptyString,
  urls: Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(64)),
});
export type PeerLinkRoutes = typeof PeerLinkRoutes.Type;
