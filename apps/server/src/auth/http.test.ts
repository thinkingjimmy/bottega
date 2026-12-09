import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthTokenExchangeGrantType,
  AuthEnvironmentBootstrapTokenType,
  AuthAccessTokenType,
  EnvironmentHttpApi,
  EnvironmentId,
} from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Etag from "effect/http/Etag";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpRouter from "effect/http/HttpRouter";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import { makeDpopKey } from "./dpop.testkit.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as AuthHttp from "./http.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";

const DEV_TOKEN = "reusable-dev-auth-token-that-is-long-enough";
class AuthTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.auth) {}

const layerConfig = Layer.effect(
  ServerConfig.ServerConfig,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return {
      ...config,
      mode: "web",
      devUrl: new URL("http://127.0.0.1:5173"),
      devAuthToken: Redacted.make(DEV_TOKEN),
    } satisfies ServerConfig.ServerConfig["Service"];
  }),
).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-auth-http-test-" })));

const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provide(SqlitePersistence.layerMemory),
  Layer.provide(ServerSecretStore.layer),
  Layer.provide(ServerEnvironment.layerIdentity),
  Layer.provide(layerConfig),
);
const layerRoutes = HttpApiBuilder.layer(AuthTestApi).pipe(
  Layer.provide(AuthHttp.layer),
  Layer.provide(AuthHttp.layerAuthenticatedAuth),
  Layer.provide(ServerSettings.ServerSettingsService.layerTest()),
  Layer.provideMerge(layerEnvironmentAuth),
  Layer.provide(layerConfig),
  Layer.provideMerge(
    HttpPlatform.layer.pipe(
      Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      Layer.provideMerge(Etag.layerWeak),
    ),
  ),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const postJson = (path: string, body: unknown, headers?: Readonly<Record<string, string>>) =>
  new Request(`http://127.0.0.1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: encodeJson(body),
  });

it.effect("sets the selected browser session cookies through the HTTP route", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    return yield* Effect.acquireUseRelease(
      Effect.sync(
        () =>
          [
            HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
            HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
          ] as const,
      ),
      ([environmentA, environmentB]) =>
        Effect.promise(async () => {
          const devResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
            requestContext,
          );
          expect(devResponse.status).toBe(200);
          const retiredScopeResponse = await environmentA.handler(
            new Request("http://127.0.0.1/oauth/token", {
              method: "POST",
              body: new URLSearchParams({
                grant_type: AuthTokenExchangeGrantType,
                subject_token: DEV_TOKEN,
                subject_token_type: AuthEnvironmentBootstrapTokenType,
                requested_token_type: AuthAccessTokenType,
                scope: "review:write",
              }),
            }),
            requestContext,
          );
          expect(retiredScopeResponse.status).toBe(400);
          expect(await retiredScopeResponse.json()).toMatchObject({ reason: "invalid_scope" });

          const devCookies = devResponse.headers.getSetCookie();
          const devCookie = devCookies.find((cookie) => cookie.startsWith("t3_dev_session_"));
          expect(devCookie).toContain("HttpOnly");
          expect(devCookie).toContain(`=${DEV_TOKEN};`);
          expect(devCookies).toContainEqual(
            expect.stringMatching(/^t3_session_[^=]*=;.*Max-Age=0/),
          );
          expect(devCookies.filter((cookie) => /;\s*Secure/i.test(cookie))).toEqual([]);
          const httpsResponse = await environmentA.handler(
            postJson(
              "/api/auth/browser-session",
              { credential: DEV_TOKEN },
              { "x-forwarded-proto": "https" },
            ),
            requestContext,
          );
          const httpsCookies = httpsResponse.headers.getSetCookie();
          expect(httpsCookies).toHaveLength(2);
          for (const cookie of httpsCookies) expect(cookie).toMatch(/;\s*Secure/i);
          const devCookieHeader = devCookie?.split(";", 1)[0] ?? "";
          const environmentBSession = await environmentB.handler(
            new Request("http://127.0.0.1/api/auth/session", {
              headers: { cookie: devCookieHeader },
            }),
            requestContext,
          );
          expect(environmentBSession.status).toBe(200);
          expect(await environmentBSession.json()).toMatchObject({ authenticated: true });

          const pairingResponse = await environmentA.handler(
            postJson(
              "/api/auth/pairing-token",
              { scopes: ["orchestration:read"] },
              { cookie: devCookieHeader },
            ),
            requestContext,
          );
          expect(pairingResponse.status).toBe(200);
          // Only a session with a proof key can bind a code to it.
          const unboundKeyResponse = await environmentA.handler(
            postJson(
              "/api/auth/pairing-token",
              { bindToSessionKey: true },
              { cookie: devCookieHeader },
            ),
            requestContext,
          );
          expect(unboundKeyResponse.status).toBe(400);
          expect(await unboundKeyResponse.json()).toMatchObject({ reason: "session_key_required" });
          const pairing = (await pairingResponse.json()) as { credential: string };
          const restrictedResponse = await environmentA.handler(
            postJson("/api/auth/browser-session", { credential: pairing.credential }),
            requestContext,
          );
          expect(restrictedResponse.status).toBe(200);
          const restrictedCookies = restrictedResponse.headers.getSetCookie();
          expect(restrictedCookies).toHaveLength(1);
          expect(restrictedCookies[0]).toMatch(/^t3_session_/);
          expect(restrictedCookies[0]).not.toContain("t3_dev_session_");
        }),
      ([environmentA, environmentB]) =>
        Effect.promise(() => Promise.all([environmentA.dispose(), environmentB.dispose()])),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

// The web handler runs on its own runtime, so proofs need wall-clock time.
it.live("checks token-endpoint DPoP proofs without writing replay state", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const written: Array<string> = [];
    const recordingSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: (name) => Effect.sync(() => void written.push(name)),
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, recordingSecretStore),
    );
    const url = "http://127.0.0.1/oauth/token";
    const key = makeDpopKey();
    const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const tokenRequest = (subjectToken: string, proof: string) =>
      new Request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", dpop: proof },
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: subjectToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
        }),
      });
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => HttpRouter.toWebHandler(layerRoutes, { disableLogger: true })),
      (environment) =>
        Effect.promise(async () => {
          const unknownToken = await environment.handler(
            tokenRequest("not-a-pairing-token", key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(unknownToken.status).toBe(401);
          expect(await unknownToken.json()).not.toHaveProperty("dpopFailureReason");

          const accepted = await environment.handler(
            tokenRequest(DEV_TOKEN, key.sign({ method: "POST", url, token: "", iat })),
            requestContext,
          );
          expect(accepted.status).toBe(200);
          expect(await accepted.json()).toMatchObject({ token_type: "DPoP" });

          const badProof = await environment.handler(
            tokenRequest(DEV_TOKEN, "not-a-proof"),
            requestContext,
          );
          expect(badProof.status).toBe(401);
          expect(badProof.headers.get("www-authenticate")).toBe("DPoP");
          expect(written).toEqual([]);
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

// bottega: Remembered disconnects recorded by environmentId before a peer's first inbound connect must block token exchange.
it.live("rejects Connect token exchange when client_environment_id is in blockedConnectPeers", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    const blockedEnvId = EnvironmentId.make("env-blocked-peer");
    const allowedEnvId = EnvironmentId.make("env-allowed-peer");
    let capturedAuth: EnvironmentAuth.EnvironmentAuth["Service"] | null = null;
    const blockedSettingsLayer = ServerSettings.ServerSettingsService.layerTest({
      blockedConnectPeers: [blockedEnvId],
    });
    const routesWithBlockedPeer = Layer.mergeAll(
      Layer.effectDiscard(
        EnvironmentAuth.EnvironmentAuth.pipe(
          Effect.tap((auth) =>
            Effect.sync(() => {
              capturedAuth = auth;
            }),
          ),
        ),
      ),
      HttpApiBuilder.layer(AuthTestApi).pipe(
        Layer.provide(AuthHttp.layer),
        Layer.provide(AuthHttp.layerAuthenticatedAuth),
      ),
    ).pipe(
      Layer.provide(blockedSettingsLayer),
      Layer.provideMerge(layerEnvironmentAuth),
      Layer.provide(layerConfig),
      Layer.provideMerge(
        HttpPlatform.layer.pipe(
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          Layer.provideMerge(Etag.layerWeak),
        ),
      ),
      Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    );
    const url = "http://127.0.0.1/oauth/token";
    const blockedKey = makeDpopKey();
    const approvalKey = makeDpopKey();
    const allowedKey = makeDpopKey();
    const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const postToken = (subjectToken: string, proof: string, clientEnvironmentId: EnvironmentId) =>
      new Request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", dpop: proof },
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: subjectToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
          client_environment_id: clientEnvironmentId,
        }),
      });
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => HttpRouter.toWebHandler(routesWithBlockedPeer, { disableLogger: true })),
      (environment) =>
        Effect.gen(function* () {
          // Warm up the web handler runtime so capturedAuth is initialized.
          yield* Effect.promise(() =>
            environment.handler(
              postToken(
                "warmup-invalid",
                blockedKey.sign({ method: "POST", url, token: "", iat }),
                blockedEnvId,
              ),
              requestContext,
            ),
          );
          const auth = capturedAuth!;
          const connectCred = yield* auth.issueConnectCredential({
            proofKeyThumbprint: blockedKey.thumbprint,
            requireApproval: false,
          });
          const rejected = yield* Effect.promise(() =>
            environment.handler(
              postToken(
                connectCred.credential,
                blockedKey.sign({ method: "POST", url, token: "", iat }),
                blockedEnvId,
              ),
              requestContext,
            ),
          );
          expect(rejected.status).toBe(401);
          expect(yield* auth.listConnectDevices()).toEqual([]);

          const pendingCred = yield* auth.issueConnectCredential({
            proofKeyThumbprint: approvalKey.thumbprint,
            requireApproval: true,
          });
          const rejectedPending = yield* Effect.promise(() =>
            environment.handler(
              postToken(
                pendingCred.credential,
                approvalKey.sign({ method: "POST", url, token: "", iat }),
                blockedEnvId,
              ),
              requestContext,
            ),
          );
          expect(rejectedPending.status).toBe(401);
          expect(
            (yield* auth.listPairingLinks()).some(
              (link) => link.connectDeviceRequest !== undefined,
            ),
          ).toBe(false);

          const allowedCred = yield* auth.issueConnectCredential({
            proofKeyThumbprint: allowedKey.thumbprint,
            requireApproval: false,
          });
          const accepted = yield* Effect.promise(() =>
            environment.handler(
              postToken(
                allowedCred.credential,
                allowedKey.sign({ method: "POST", url, token: "", iat }),
                allowedEnvId,
              ),
              requestContext,
            ),
          );
          expect(accepted.status).toBe(200);
          expect((yield* auth.listConnectDevices()).map((d) => d.proofKeyThumbprint)).toEqual([
            allowedKey.thumbprint,
          ]);

          // Manual pairing links are not blocked by Connect peer disconnect entries.
          const pairingCred = yield* auth.issuePairingCredential({
            scopes: ["orchestration:read"],
          });
          const paired = yield* Effect.promise(() =>
            environment.handler(
              postToken(
                pairingCred.credential,
                blockedKey.sign({ method: "POST", url, token: "", iat }),
                blockedEnvId,
              ),
              requestContext,
            ),
          );
          expect(paired.status).toBe(200);
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

// bottega: A signed-out device is refused while it presents the remembered sign-in id (or none),
// and let back in when a fresh sign-in id shows the account signed in on it again.
it.live("enforces signed-out Connect devices by sign-in id on token exchange", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
      get: () => Effect.succeedNone,
      set: () => Effect.void,
      create: () => Effect.void,
      getOrCreateRandom: () => Effect.die("Not used by these routes."),
      remove: () => Effect.void,
    });
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
    );
    const signedOutKey = makeDpopKey();
    const idlessKey = makeDpopKey();
    const legacyKey = makeDpopKey();
    const disconnectedKey = makeDpopKey();
    let capturedAuth: EnvironmentAuth.EnvironmentAuth["Service"] | null = null;
    let capturedSettings: ServerSettings.ServerSettingsService["Service"] | null = null;
    const settingsLayer = ServerSettings.ServerSettingsService.layerTest({
      blockedConnectPeers: [disconnectedKey.thumbprint, legacyKey.thumbprint],
      disconnectedConnectDevices: [
        { key: disconnectedKey.thumbprint, label: "Phone", deviceType: "mobile" },
      ],
      signedOutConnectDevices: [
        { key: signedOutKey.thumbprint, signInId: "signin-a" },
        { key: idlessKey.thumbprint },
      ],
    });
    const routes = Layer.mergeAll(
      Layer.effectDiscard(
        EnvironmentAuth.EnvironmentAuth.pipe(
          Effect.tap((auth) =>
            Effect.sync(() => {
              capturedAuth = auth;
            }),
          ),
        ),
      ),
      Layer.effectDiscard(
        ServerSettings.ServerSettingsService.pipe(
          Effect.tap((service) =>
            Effect.sync(() => {
              capturedSettings = service;
            }),
          ),
        ),
      ),
      HttpApiBuilder.layer(AuthTestApi).pipe(
        Layer.provide(AuthHttp.layer),
        Layer.provide(AuthHttp.layerAuthenticatedAuth),
      ),
    ).pipe(
      Layer.provide(settingsLayer),
      Layer.provideMerge(layerEnvironmentAuth),
      Layer.provide(layerConfig),
      Layer.provideMerge(
        HttpPlatform.layer.pipe(
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          Layer.provideMerge(Etag.layerWeak),
        ),
      ),
      Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    );
    const url = "http://127.0.0.1/oauth/token";
    const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);
    const postToken = (subjectToken: string, proof: string, signInId?: string) =>
      new Request(url, {
        method: "POST",
        headers: { host: "127.0.0.1", dpop: proof },
        body: new URLSearchParams({
          grant_type: AuthTokenExchangeGrantType,
          subject_token: subjectToken,
          subject_token_type: AuthEnvironmentBootstrapTokenType,
          requested_token_type: AuthAccessTokenType,
          client_label: "Bottega Mobile",
          ...(signInId !== undefined ? { client_sign_in_id: signInId } : {}),
        }),
      });
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => HttpRouter.toWebHandler(routes, { disableLogger: true })),
      (environment) =>
        Effect.gen(function* () {
          yield* Effect.promise(() =>
            environment.handler(
              postToken(
                "warmup-invalid",
                signedOutKey.sign({ method: "POST", url, token: "", iat }),
              ),
              requestContext,
            ),
          );
          const auth = capturedAuth!;

          const sign = (key: typeof signedOutKey) =>
            key.sign({ method: "POST", url, token: "", iat });
          // (1) The remembered sign-in id is refused.
          const credA = yield* auth.issueConnectCredential({
            proofKeyThumbprint: signedOutKey.thumbprint,
            requireApproval: false,
          });
          const rejectedSame = yield* Effect.promise(() =>
            environment.handler(
              postToken(credA.credential, sign(signedOutKey), "signin-a"),
              requestContext,
            ),
          );
          expect(rejectedSame.status).toBe(401);
          expect(yield* auth.listConnectDevices()).toEqual([]);

          // No sign-in id at all is refused too.
          const credA2 = yield* auth.issueConnectCredential({
            proofKeyThumbprint: signedOutKey.thumbprint,
            requireApproval: false,
          });
          const rejectedNone = yield* Effect.promise(() =>
            environment.handler(postToken(credA2.credential, sign(signedOutKey)), requestContext),
          );
          expect(rejectedNone.status).toBe(401);

          // (2) A fresh sign-in id is let in and recorded.
          const credB = yield* auth.issueConnectCredential({
            proofKeyThumbprint: signedOutKey.thumbprint,
            requireApproval: false,
          });
          const acceptedNew = yield* Effect.promise(() =>
            environment.handler(
              postToken(credB.credential, sign(signedOutKey), "signin-b"),
              requestContext,
            ),
          );
          expect(acceptedNew.status).toBe(200);
          const devices = yield* auth.listConnectDevices();
          const record = devices.find((d) => d.proofKeyThumbprint === signedOutKey.thumbprint);
          expect(record?.client?.signInId).toBe("signin-b");

          // (3) A disconnected device stays refused even with a fresh sign-in id.
          const credC = yield* auth.issueConnectCredential({
            proofKeyThumbprint: disconnectedKey.thumbprint,
            requireApproval: false,
          });
          const rejectedDisconnected = yield* Effect.promise(() =>
            environment.handler(
              postToken(credC.credential, sign(disconnectedKey), "signin-new"),
              requestContext,
            ),
          );
          expect(rejectedDisconnected.status).toBe(401);

          // (4) An id-less signed-out entry adopts the first presented id and keeps it refused.
          const storedEntries = () =>
            Effect.map(
              capturedSettings!.getSettings,
              (settings) => settings.signedOutConnectDevices,
            );
          const credD = yield* auth.issueConnectCredential({
            proofKeyThumbprint: idlessKey.thumbprint,
            requireApproval: false,
          });
          const rejectedAdopt = yield* Effect.promise(() =>
            environment.handler(
              postToken(credD.credential, sign(idlessKey), "signin-x"),
              requestContext,
            ),
          );
          expect(rejectedAdopt.status).toBe(401);
          expect(yield* storedEntries()).toContainEqual({
            key: idlessKey.thumbprint,
            signInId: "signin-x",
          });

          // The adopted id stays refused; only a different sign-in is let in.
          const credD2 = yield* auth.issueConnectCredential({
            proofKeyThumbprint: idlessKey.thumbprint,
            requireApproval: false,
          });
          const rejectedAgain = yield* Effect.promise(() =>
            environment.handler(
              postToken(credD2.credential, sign(idlessKey), "signin-x"),
              requestContext,
            ),
          );
          expect(rejectedAgain.status).toBe(401);
          const credD3 = yield* auth.issueConnectCredential({
            proofKeyThumbprint: idlessKey.thumbprint,
            requireApproval: false,
          });
          const acceptedAfterReSignIn = yield* Effect.promise(() =>
            environment.handler(
              postToken(credD3.credential, sign(idlessKey), "signin-y"),
              requestContext,
            ),
          );
          expect(acceptedAfterReSignIn.status).toBe(200);

          // (5) A legacy blocked key without a card adopts the presented id the same way.
          const credE = yield* auth.issueConnectCredential({
            proofKeyThumbprint: legacyKey.thumbprint,
            requireApproval: false,
          });
          const rejectedLegacy = yield* Effect.promise(() =>
            environment.handler(
              postToken(credE.credential, sign(legacyKey), "signin-l"),
              requestContext,
            ),
          );
          expect(rejectedLegacy.status).toBe(401);
          expect(yield* storedEntries()).toContainEqual({
            key: legacyKey.thumbprint,
            signInId: "signin-l",
          });
          const credE2 = yield* auth.issueConnectCredential({
            proofKeyThumbprint: legacyKey.thumbprint,
            requireApproval: false,
          });
          const acceptedLegacy = yield* Effect.promise(() =>
            environment.handler(
              postToken(credE2.credential, sign(legacyKey), "signin-m"),
              requestContext,
            ),
          );
          expect(acceptedLegacy.status).toBe(200);
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

it.effect("reports expired and revoked sessions on 401 without revealing unverified tokens", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(
      HttpRouter.serve(layerRoutes, { disableListenLog: true, disableLogger: true }).pipe(
        Layer.provideMerge(layerEnvironmentAuth),
        Layer.provide(ServerSecretStore.layer.pipe(Layer.provide(layerConfig))),
        Layer.provideMerge(NodeHttpServer.layerTest),
      ),
    );
    const serverAuth = Context.get(services, EnvironmentAuth.EnvironmentAuth);
    const client = Context.get(services, HttpClient.HttpClient);

    const expired = yield* serverAuth.issueSession();
    const revoked = yield* serverAuth.issueSession();
    yield* serverAuth.revokeSession(revoked.sessionId);

    const ticket = (authorization: string) =>
      client
        .execute(
          HttpClientRequest.post("/api/auth/websocket-ticket/rpc").pipe(
            HttpClientRequest.setHeader("authorization", authorization),
          ),
        )
        .pipe(
          Effect.flatMap((response) =>
            response.json.pipe(Effect.map((body) => ({ status: response.status, body }))),
          ),
        );

    const revokedReply = yield* ticket(`Bearer ${revoked.token}`);
    expect(revokedReply.status).toBe(401);
    expect(revokedReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_revoked",
    });

    yield* TestClock.adjust("31 days");
    const expiredReply = yield* ticket(`Bearer ${expired.token}`);
    expect(expiredReply.status).toBe(401);
    expect(expiredReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
      credentialFailureReason: "session_expired",
    });

    const forgedReply = yield* ticket("Bearer forged.token");
    expect(forgedReply.status).toBe(401);
    expect(forgedReply.body).toMatchObject({
      code: "auth_invalid",
      reason: "invalid_credential",
    });
    expect(forgedReply.body).not.toHaveProperty("credentialFailureReason");
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
