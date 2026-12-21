/**
 * [INPUT]: EnvironmentAuth, SessionStore, and ServerSecretStore with a linked computer's secrets.
 * [OUTPUT]: Tests for the remote control entrances and the Connect access revocation a computer that is not on runs.
 * [POS]: Proves a computer whose remote control is off or paused refuses renewal and exchange, while revocation ends access without touching device trust. cloud/CloudLink.test.ts covers minting.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodePlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as DateTime from "effect/DateTime";

import { EnvironmentId } from "@t3tools/contracts";

import { makeDpopKey } from "../auth/dpop.testkit.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SessionStore from "../auth/SessionStore.ts";
import {
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_LINKED_USER_ID,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
} from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { CLOUD_REMOTE_CONTROL_PAUSED } from "./remoteControl.ts";

const layerTestAuth = () =>
  EnvironmentAuth.layer.pipe(
    Layer.provide(ManagedPolicy.layerTest()),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provide(ServerEnvironment.layerIdentity),
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "bottega-remote-control-" })),
  );

const requestMetadata = {
  deviceType: "mobile" as const,
  os: "iOS",
  label: "Jimmy's iPhone",
};

const encode = (value: string) => new TextEncoder().encode(value);

const linkComputer = Effect.fnUntraced(function* (
  secrets: ServerSecretStore.ServerSecretStore["Service"],
) {
  yield* secrets.set(CLOUD_LINKED_USER_ID, encode("user_linked_1"));
  yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, encode("env-cred-1"));
  yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));
});

it.layer(Layer.mergeAll(NodeServices.layer, NodePlatformCrypto.layer))("remoteControl", (it) => {
  it.effect.each([
    {
      // The account turns remote control off: the link and credential stay, the runtime config goes.
      name: "off, without its runtime config",
      leaveOn: (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
        secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG),
    },
    {
      // The account's plan ended. The mark decides, also over a runtime config that a server
      // which stopped half-way left behind.
      name: "paused, by its mark alone",
      leaveOn: (secrets: ServerSecretStore.ServerSecretStore["Service"]) =>
        secrets.set(CLOUD_REMOTE_CONTROL_PAUSED, encode("true")),
    },
  ])(
    "a computer that is $name refuses renewal and the exchange of an unused credential",
    ({ leaveOn }) =>
      Effect.gen(function* () {
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const secrets = yield* ServerSecretStore.ServerSecretStore;
        const phone = makeDpopKey();
        const latePhone = makeDpopKey();
        yield* linkComputer(secrets);

        const issued = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: phone.thumbprint,
          requireApproval: false,
        });
        const session = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
          issued.credential,
          undefined,
          requestMetadata,
          { proofKeyThumbprint: phone.thumbprint },
        );
        const pending = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: latePhone.thumbprint,
          requireApproval: false,
        });

        yield* leaveOn(secrets);

        const exchangedWhileOff = yield* serverAuth
          .exchangeBootstrapCredentialForAccessToken(
            pending.credential,
            undefined,
            requestMetadata,
            {
              proofKeyThumbprint: latePhone.thumbprint,
            },
          )
          .pipe(Effect.flip);
        expect(exchangedWhileOff).toMatchObject({
          _tag: "ServerAuthInvalidCredentialError",
          diagnostic: "Remote control is off.",
        });

        yield* TestClock.adjust("2 hours");
        const renewalWhileOff = yield* serverAuth
          .renewAccessToken(session.access_token, phone.thumbprint, Effect.void)
          .pipe(Effect.flip);
        expect(renewalWhileOff._tag).toBe("ServerAuthInvalidCredentialError");
      }).pipe(Effect.provide(layerTestAuth())),
  );

  it.effect(
    "revokeConnectAccess ends Connect and peer-link access but keeps trust, plain links, and ordinary MCP clients",
    () =>
      Effect.gen(function* () {
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;
        const secrets = yield* ServerSecretStore.ServerSecretStore;
        const phone = makeDpopKey();
        yield* linkComputer(secrets);

        // A connected phone, and an unused Connect credential waiting in another device.
        const phoneCredential = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: phone.thumbprint,
          requireApproval: false,
        });
        const phoneSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
          phoneCredential.credential,
          undefined,
          requestMetadata,
          { proofKeyThumbprint: phone.thumbprint },
        );
        const unspent = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: makeDpopKey().thumbprint,
          requireApproval: false,
        });

        // A peer-link bot session attributed to a source computer, and one without attribution.
        const peerLink = yield* serverAuth.issueMcpClientSession({
          label: "peer computer",
          access: "read-only",
          peerLink: true,
          client: { deviceType: "bot", environmentId: EnvironmentId.make("env_source") },
        });
        const unattributed = yield* serverAuth.issueMcpClientSession({
          label: "legacy bot",
          access: "read-only",
          peerLink: true,
          client: { deviceType: "bot" },
        });
        // An ordinary MCP client session, as a local agent tool holds one.
        const ordinaryMcp = yield* serverAuth.issueMcpClientSession({
          label: "local agent tool",
          access: "read-only",
          peerLink: false,
          client: { deviceType: "bot" },
        });

        // A plain pairing-link session, as a browser on the local network holds one.
        const plain = yield* serverAuth.issuePairingCredential();
        const plainSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
          plain.credential,
          undefined,
          requestMetadata,
        );

        const revoked = yield* serverAuth.revokeConnectAccess();
        expect(revoked.sessions).toBe(3);
        expect(revoked.pairingLinks).toBe(1);

        // Connect access is gone: the phone's session and the unspent credential are dead.
        const phoneVerify = yield* sessions.verify(phoneSession.access_token).pipe(Effect.flip);
        expect(phoneVerify._tag).toBe("SessionTokenRevokedError");
        const unspentExchange = yield* serverAuth
          .exchangeBootstrapCredentialForAccessToken(
            unspent.credential,
            undefined,
            requestMetadata,
            {
              proofKeyThumbprint: makeDpopKey().thumbprint,
            },
          )
          .pipe(Effect.flip);
        expect(unspentExchange._tag).toBe("ServerAuthInvalidCredentialError");

        // Both peer-link sessions are revoked, attributed or not; the ordinary MCP session
        // and the plain session survive.
        const peerVerify = yield* sessions.verify(peerLink.token).pipe(Effect.flip);
        expect(peerVerify._tag).toBe("SessionTokenRevokedError");
        const unattributedVerify = yield* sessions.verify(unattributed.token).pipe(Effect.flip);
        expect(unattributedVerify._tag).toBe("SessionTokenRevokedError");
        expect(yield* sessions.verify(ordinaryMcp.token)).toMatchObject({
          subject: "mcp-client",
        });
        expect((yield* sessions.verify(plainSession.access_token)).sessionId).toBeDefined();

        // The phone stays trusted, so turning remote control back on needs no new approval.
        expect((yield* serverAuth.listConnectDevices()).length).toBe(1);
        yield* secrets.set(CLOUD_ENDPOINT_RUNTIME_CONFIG, encode("{}"));
        const again = yield* serverAuth.issueConnectCredential({
          proofKeyThumbprint: phone.thumbprint,
          requireApproval: true,
        });
        // A trusted device gets the 2-minute credential; an untrusted one would wait 10 minutes.
        const ttlMillis =
          again.expiresAt.epochMilliseconds - DateTime.toEpochMillis(yield* DateTime.now);
        expect(ttlMillis).toBeLessThan(10 * 60 * 1000);
      }).pipe(Effect.provide(layerTestAuth())),
  );

  it.effect("startup revokes the Connect sessions an interrupted turn-off left behind", () =>
    Effect.scoped(
      Effect.gen(function* () {
        // One shared infra: both boots read the same database and secret store, the way two
        // process starts of one computer do. The infra builds once; only EnvironmentAuth
        // constructs again for the second boot.
        const infraContext = yield* Layer.build(
          Layer.provideMerge(ServerSecretStore.layer, SqlitePersistence.layerMemory).pipe(
            Layer.provide(ServerEnvironment.layerIdentity),
            Layer.provide(
              ServerConfig.layerTest(process.cwd(), { prefix: "bottega-remote-control-" }),
            ),
          ),
        );
        const bootLayer = EnvironmentAuth.layer.pipe(
          Layer.provide(ManagedPolicy.layerTest()),
          Layer.provideMerge(Layer.succeedContext(infraContext)),
          Layer.provide(ServerEnvironment.layerIdentity),
          Layer.provide(
            ServerConfig.layerTest(process.cwd(), { prefix: "bottega-remote-control-" }),
          ),
        );

        // First boot while remote control is still on: a Connect session and a peer-link session.
        const tokens = yield* Effect.gen(function* () {
          const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const secrets = yield* ServerSecretStore.ServerSecretStore;
          const phone = makeDpopKey();
          yield* linkComputer(secrets);
          const issued = yield* serverAuth.issueConnectCredential({
            proofKeyThumbprint: phone.thumbprint,
            requireApproval: false,
          });
          const phoneSession = yield* serverAuth.exchangeBootstrapCredentialForAccessToken(
            issued.credential,
            undefined,
            requestMetadata,
            { proofKeyThumbprint: phone.thumbprint },
          );
          const peerLink = yield* serverAuth.issueMcpClientSession({
            label: "peer computer",
            access: "read-only",
            peerLink: true,
            client: { deviceType: "bot" },
          });
          // The state a failed revocation leaves: the runtime config is already gone,
          // but both sessions are still alive.
          yield* secrets.remove(CLOUD_ENDPOINT_RUNTIME_CONFIG);
          return { phoneToken: phoneSession.access_token, peerToken: peerLink.token };
        }).pipe(Effect.provide(bootLayer));

        // The next boot closes both sessions before serving anything.
        yield* Effect.gen(function* () {
          const sessions = yield* SessionStore.SessionStore;
          const phoneVerify = yield* sessions.verify(tokens.phoneToken).pipe(Effect.flip);
          expect(phoneVerify._tag).toBe("SessionTokenRevokedError");
          const peerVerify = yield* sessions.verify(tokens.peerToken).pipe(Effect.flip);
          expect(peerVerify._tag).toBe("SessionTokenRevokedError");
        }).pipe(Effect.provide(bootLayer));
      }),
    ),
  );
});
