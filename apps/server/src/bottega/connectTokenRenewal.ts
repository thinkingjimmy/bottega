/**
 * [INPUT]: Bootstrap grant metadata, ServerSecretStore, Effect Digest service, and Connect peer access policy.
 * [OUTPUT]: Connect link-binding digest, renewal eligibility check, and post-verification Connect renewal guard for EnvironmentAuth.
 * [POS]: Lets trusted Bottega Connect devices renew 1h DPoP tokens directly with linked hosts while enforcing exact link instance and peer revocation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT } from "@t3tools/contracts/auth";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Option from "effect/Option";

import {
  ServerAuthInvalidCredentialError,
  ServerAuthLinkedCloudAccountReadError,
  type ServerAuthInternalError,
} from "../auth/EnvironmentAuth.ts";
import type { ServerSecretStore } from "../auth/ServerSecretStore.ts";
import {
  CLOUD_LINKED_USER_ID,
  CLOUD_LINK_REVOKED,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import type { ConnectPeerExchangePolicy } from "./connectPeerAccess.ts";
import { isRemoteControlOn } from "./remoteControl.ts";

const LINK_BINDING_PREFIX = new TextEncoder().encode("bottega-connect-link-binding:");

/**
 * Computes an opaque digest binding a renewable Connect session to the exact linked user
 * and relay environment credential active when the session was issued. Unlinking, revoking,
 * relinking to another account, or rotating the link credential changes or clears the digest.
 */
export const resolveConnectLinkBinding = Effect.fn("connectTokenRenewal.resolveConnectLinkBinding")(
  function* (
    secretStore: ServerSecretStore["Service"],
    digest: Digest.Digest["Service"],
    options?: { readonly includeDisabled: boolean },
  ): Effect.fn.Return<Option.Option<string>, ServerAuthLinkedCloudAccountReadError> {
    const [linkedUserId, relayEnvironmentCredential, linkRevoked] = yield* Effect.all(
      [
        secretStore.get(CLOUD_LINKED_USER_ID),
        secretStore.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET),
        secretStore.get(CLOUD_LINK_REVOKED),
      ],
      { concurrency: 3 },
    ).pipe(Effect.mapError((cause) => new ServerAuthLinkedCloudAccountReadError({ cause })));
    if (
      Option.isNone(linkedUserId) ||
      Option.isNone(relayEnvironmentCredential) ||
      Option.isSome(linkRevoked) ||
      // A computer whose remote control is off keeps the link and credential above, so the
      // binding alone cannot tell it apart; the runtime config's absence does.
      (!options?.includeDisabled &&
        !(yield* isRemoteControlOn(secretStore).pipe(
          Effect.mapError((cause) => new ServerAuthLinkedCloudAccountReadError({ cause })),
        )))
    ) {
      return Option.none();
    }
    const credentialBytes = relayEnvironmentCredential.value;
    const payload = new Uint8Array(
      LINK_BINDING_PREFIX.length + linkedUserId.value.length + 1 + credentialBytes.length,
    );
    payload.set(LINK_BINDING_PREFIX, 0);
    payload.set(linkedUserId.value, LINK_BINDING_PREFIX.length);
    payload[LINK_BINDING_PREFIX.length + linkedUserId.value.length] = 0;
    payload.set(credentialBytes, LINK_BINDING_PREFIX.length + linkedUserId.value.length + 1);
    const hash = yield* digest.digest(Digest.sha256, payload);
    return Option.some(Base64Url.encode(hash));
  },
);

/**
 * Plain DPoP pairing links and Bottega Connect sessions both issue renewable 1h DPoP tokens.
 * Connect sessions are only renewable when bound to an active Connect link at exchange time.
 */
export function isRenewableDpopGrant(
  grant: { readonly method: string; readonly subject: string },
  proofKeyThumbprint: string | undefined,
  pairingLinkSubject: string,
  connectLinkBinding: Option.Option<string>,
): boolean {
  if (proofKeyThumbprint === undefined) return false;
  if (grant.method === "one-time-token" && grant.subject === pairingLinkSubject) {
    return true;
  }
  return grant.subject === CLOUD_CONNECT_SUBJECT && Option.isSome(connectLinkBinding);
}

/**
 * Verifies that a host is still actively linked to the exact Connect link that issued the session
 * and that the renewing peer has not been disconnected or signed out on this host.
 */
export const authorizeConnectTokenRenewal = Effect.fn(
  "connectTokenRenewal.authorizeConnectTokenRenewal",
)(function* (input: {
  readonly subject: string;
  readonly linkBinding?: string | undefined;
  readonly secretStore: ServerSecretStore["Service"];
  readonly digest: Digest.Digest["Service"];
  readonly connectPeerPolicy?: ConnectPeerExchangePolicy | undefined;
  readonly secureTransport?: boolean | undefined;
  readonly signInId?: string | undefined;
}): Effect.fn.Return<void, ServerAuthInvalidCredentialError | ServerAuthInternalError> {
  if (input.subject !== CLOUD_CONNECT_SUBJECT) {
    return;
  }
  if (input.secureTransport === false) return yield* new ServerAuthInvalidCredentialError({});
  const currentBinding = yield* resolveConnectLinkBinding(input.secretStore, input.digest);
  if (
    Option.isNone(currentBinding) ||
    input.linkBinding === undefined ||
    currentBinding.value !== input.linkBinding
  ) {
    return yield* new ServerAuthInvalidCredentialError({
      diagnostic: "Bottega Connect link is inactive or replaced.",
    });
  }
  if (input.connectPeerPolicy !== undefined) {
    const decision = yield* input.connectPeerPolicy.evaluate(input.signInId);
    if (decision.refused) {
      return yield* new ServerAuthInvalidCredentialError(
        decision.refusalReason !== undefined
          ? { connectRefusalReason: decision.refusalReason }
          : {},
      );
    }
  }
});
