/**
 * [INPUT]: EnvironmentAuth, SessionStore, ServerSecretStore, and mock Connect peer policies.
 * [OUTPUT]: Unit tests for Bottega Connect direct DPoP token renewal, link-instance binding, and open-socket access deadline invalidation.
 * [POS]: Verifies linked Connect hosts renew 1h DPoP tokens directly while unlinking, relinking, revocation, and peer disconnects block renewal and close sockets on expiry.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Digest from "effect/crypto/Digest";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import { resolveConnectLinkBinding } from "./connectTokenRenewal.ts";
import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  CLOUD_LINK_REVOKED,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";

const layerTestAuth = () =>
  EnvironmentAuth.layer.pipe(
    Layer.provide(ManagedPolicy.layerTest()),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provide(ServerEnvironment.layerIdentity),
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "bottega-connect-renewal-" })),
  );

const enrolledHost = () =>
  layerTestAuth().pipe(
    // TestClock drives both time sources. The Linux uptime path has separate clock samples.
    Layer.provide(Layer.succeed(HostProcess.Platform, "darwin")),
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown({ BOTTEGA_CONNECT_HOST_CHECKS: true })),
    ),
  );

const requestMetadata = {
  deviceType: "mobile" as const,
  os: "iOS",
  label: "Jimmy's iPhone",
};

const encode = (value: string) => new TextEncoder().encode(value);

it.layer(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))(
  "connectTokenRenewal",
  (it) => {
    it.effect("does not let a newly enrolled host authorize a login before its first check", () =>
      Effect.gen(function* () {
        const auth = yield* EnvironmentAuth.EnvironmentAuth;
        const secrets = yield* ServerSecretStore.ServerSecretStore;
        yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_1"));
        yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
        yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));
        const key = makeDpopKey();
        const mint = yield* auth
          .issueConnectCredential({
            proofKeyThumbprint: key.thumbprint,
            requireApproval: false,
          })
          .pipe(Effect.result);
        expect(mint._tag).toBe("Failure");
        expect(yield* auth.listSessions()).toEqual([]);
      }).pipe(Effect.provide(enrolledHost())),
    );

    it.effect(
      "limits the signed token and socket to the remaining 50 seconds and preserves the verified login",
      () =>
        Effect.gen(function* () {
          const auth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;
          const secrets = yield* ServerSecretStore.ServerSecretStore;
          const key = makeDpopKey();
          const account = "user_linked_1";
          yield* secrets.set(CLOUD_LINKED_USER_ID, encode(account));
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
          yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));
          const binding = Option.getOrThrow(
            yield* resolveConnectLinkBinding(secrets, yield* Digest.Digest),
          );
          const checks = yield* auth.connectChecks;
          const checkedAt = "1970-01-01T00:00:00.000Z";
          yield* TestClock.adjust("7150 seconds");
          yield* checks.start(
            Effect.succeed({
              binding,
              account,
              onCurrentLink: (body) => body,
              check: () =>
                Effect.succeed({
                  environmentId: checks.environmentId,
                  userId: account,
                  version: 0,
                  count: 0,
                  complete: true,
                  unchanged: false,
                  checkedAt,
                  records: [],
                }),
              apply: () => Effect.die("Unexpected revocation"),
              acknowledge: () => Effect.die("Unexpected receipt"),
            }),
          );
          expect((yield* checks.awaitWindow)?.remaining).toBe(50_000);
          const mint = yield* auth.issueConnectCredential({
            proofKeyThumbprint: key.thumbprint,
            requireApproval: false,
            relay: { userId: account, signInId: connectSignInId("verified") },
          });
          const initial = yield* auth.exchangeBootstrapCredentialForAccessToken(
            mint.credential,
            undefined,
            requestMetadata,
            { proofKeyThumbprint: key.thumbprint },
          );
          expect(initial).toMatchObject({
            connect_checked_at: checkedAt,
            connect_renewal_capped: true,
            expires_in: 50,
          });
          const session = yield* sessions.verify(initial.access_token);
          expect(session.client.signInId).toBe(connectSignInId("verified"));
          const notification = yield* sessions
            .connectNotifications(session.sessionId)
            .pipe(Stream.runHead);
          expect(Option.getOrThrow(notification)).toEqual({ checkedAt });
          const invalidated = yield* Effect.forkChild(
            sessions.awaitInvalidation(session.sessionId, key.thumbprint),
          );
          yield* TestClock.adjust("10 seconds");
          const renewed = yield* auth.renewAccessToken(
            initial.access_token,
            key.thumbprint,
            Effect.void,
          );
          expect(renewed).toMatchObject({
            connect_checked_at: checkedAt,
            connect_renewal_capped: true,
            expires_in: 40,
          });
          expect((yield* sessions.verify(renewed.access_token)).expiresAt?.epochMilliseconds).toBe(
            7_200_000,
          );
          yield* TestClock.adjust("39500 millis");
          expect(
            (yield* auth
              .renewAccessToken(renewed.access_token, key.thumbprint, Effect.void)
              .pipe(Effect.flip))._tag,
          ).toBe("ConnectCheckPending");
          expect(invalidated.pollUnsafe()).toBeUndefined();
          yield* TestClock.adjust("500 millis");
          yield* Fiber.join(invalidated);
          expect((yield* sessions.verify(renewed.access_token).pipe(Effect.result))._tag).toBe(
            "Failure",
          );
        }).pipe(Effect.provide(enrolledHost())),
    );

    it.effect(
      "renews a Connect DPoP token past 1h on the same link, and refuses after unlink, relink to another account or credential, revocation, or peer disconnect",
      () =>
        Effect.gen(function* () {
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;
          const secrets = yield* ServerSecretStore.ServerSecretStore;
          const key = makeDpopKey();

          yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_1"));
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
          // An open computer: remote control is on only while a runtime config is present.
          yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));

          const issued = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: key.thumbprint,
            requireApproval: false,
          });
          const initial = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            issued.credential,
            undefined,
            requestMetadata,
            { proofKeyThumbprint: key.thumbprint },
          );
          const initialSession = yield* sessions.verify(initial.access_token);

          // Advance past the 1h token TTL while staying within the 30d renewal window.
          yield* TestClock.adjust("2 hours");
          const expiredFailure = yield* sessions.verify(initial.access_token).pipe(Effect.flip);
          expect(expiredFailure._tag).toBe("SessionTokenExpiredError");

          // Linked host renews in place on the same session without Relay.
          const renewed = yield* serverAuth.renewAccessToken(
            initial.access_token,
            key.thumbprint,
            Effect.void,
          );
          const verifiedRenewed = yield* sessions.verify(renewed.access_token);
          expect(verifiedRenewed.sessionId).toBe(initialSession.sessionId);

          // Disconnected Connect peer is refused with structured connectRefusalReason.
          const disconnected = yield* serverAuth
            .renewAccessToken(renewed.access_token, key.thumbprint, Effect.void, {
              connectPeerPolicy: {
                evaluate: () =>
                  Effect.succeed({ refused: true, refusalReason: "disconnected" as const }),
                clearSuperseded: () => Effect.void,
              },
            })
            .pipe(Effect.flip);
          expect(disconnected).toMatchObject({
            _tag: "ServerAuthInvalidCredentialError",
            connectRefusalReason: "disconnected",
          });

          // Revoking the Connect link blocks renewal immediately.
          yield* secrets.set(CLOUD_LINK_REVOKED, encode("true"));
          const linkRevoked = yield* serverAuth
            .renewAccessToken(
              renewed.access_token,
              key.thumbprint,
              Effect.die("Refused renewal must not consume the DPoP proof."),
            )
            .pipe(Effect.flip);
          expect(linkRevoked._tag).toBe("ServerAuthInvalidCredentialError");

          // Unlinking and relinking to a different account never revives old sessions for renewal.
          yield* secrets.remove(CLOUD_LINK_REVOKED);
          yield* secrets.remove(CLOUD_LINKED_USER_ID);
          yield* secrets.remove(RELAY_ENVIRONMENT_CREDENTIAL_SECRET);
          yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_2"));
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-2"));
          const relinkedOtherAccount = yield* serverAuth
            .renewAccessToken(
              renewed.access_token,
              key.thumbprint,
              Effect.die("Relinked account must not consume the DPoP proof."),
            )
            .pipe(Effect.flip);
          expect(relinkedOtherAccount._tag).toBe("ServerAuthInvalidCredentialError");

          // Relinking even to the same account with a rotated link credential blocks old sessions.
          yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_1"));
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-rotated"));
          const rotatedLinkCred = yield* serverAuth
            .renewAccessToken(
              renewed.access_token,
              key.thumbprint,
              Effect.die("Rotated link credential must not consume the DPoP proof."),
            )
            .pipe(Effect.flip);
          expect(rotatedLinkCred._tag).toBe("ServerAuthInvalidCredentialError");

          // Restoring original binding then revoking device reports session_revoked.
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
          expect(
            yield* serverAuth.revokeConnectDevice(key.thumbprint, { connectSessionsOnly: true }),
          ).toBe(true);
          const revoked = yield* serverAuth
            .renewAccessToken(renewed.access_token, key.thumbprint, Effect.void)
            .pipe(Effect.flip);
          expect(revoked).toMatchObject({
            _tag: "ServerAuthInvalidCredentialError",
            credentialFailureReason: "session_revoked",
          });
        }).pipe(Effect.provide(layerTestAuth())),
    );

    it.effect(
      "keeps an open Connect socket alive across successful renewal and invalidates it at 1h when renewal is refused",
      () =>
        Effect.gen(function* () {
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessions = yield* SessionStore.SessionStore;
          const secrets = yield* ServerSecretStore.ServerSecretStore;
          const key = makeDpopKey();

          yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_1"));
          yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
          // An open computer: remote control is on only while a runtime config is present.
          yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));

          const issued = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: key.thumbprint,
            requireApproval: false,
          });
          const initial = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            issued.credential,
            undefined,
            requestMetadata,
            { proofKeyThumbprint: key.thumbprint },
          );
          const session = yield* sessions.verify(initial.access_token);

          const invalidation = yield* Effect.forkChild(
            sessions.awaitInvalidation(session.sessionId, key.thumbprint),
          );
          yield* Effect.yieldNow;

          // Renew before the 1h access deadline: socket stays open past the original 1h mark.
          yield* TestClock.adjust("50 minutes");
          const renewed = yield* serverAuth.renewAccessToken(
            initial.access_token,
            key.thumbprint,
            Effect.void,
          );
          yield* TestClock.adjust("20 minutes");
          expect(invalidation.pollUnsafe()).toBeUndefined();

          // Refuse the next renewal (e.g. peer disconnected), then let the renewed 1h token expire:
          // awaitInvalidation must complete instead of waiting out the 30d renewal window.
          const refused = yield* serverAuth
            .renewAccessToken(renewed.access_token, key.thumbprint, Effect.void, {
              connectPeerPolicy: {
                evaluate: () =>
                  Effect.succeed({ refused: true, refusalReason: "disconnected" as const }),
                clearSuperseded: () => Effect.void,
              },
            })
            .pipe(Effect.flip);
          expect(refused._tag).toBe("ServerAuthInvalidCredentialError");

          yield* TestClock.adjust("41 minutes");
          yield* Fiber.join(invalidation);
        }).pipe(Effect.provide(layerTestAuth())),
    );
  },
);
