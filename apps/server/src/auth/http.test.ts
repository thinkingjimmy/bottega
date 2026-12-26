import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthTokenExchangeGrantType,
  AuthEnvironmentBootstrapTokenType,
  AuthAccessTokenType,
} from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { EnvironmentHttpApi } from "@t3tools/contracts/environmentHttp";
// bottega: Use the same opaque identifier that the relay signs on a new login.
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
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
import { linkComputerWithRemoteControlOn } from "./connectSecrets.testkit.ts";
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

// bottega: no config provide here — every composition supplies one at the merge level, so a
// test can hand several graphs one shared ServerConfig (and with it one secrets directory).
const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provide(SqlitePersistence.layerMemory),
  Layer.provide(ServerSecretStore.layer),
  Layer.provide(ServerEnvironment.layerIdentity),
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
    const secretStore = yield* ServerSecretStore.ServerSecretStore;
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, secretStore),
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
  }).pipe(
    Effect.provide(
      ServerSecretStore.layer.pipe(
        Layer.provide(layerConfig),
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
  ),
);

// The web handler runs on its own runtime, so proofs need wall-clock time.
it.live("checks token-endpoint DPoP proofs without writing replay state", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const baseSecretStore = yield* ServerSecretStore.ServerSecretStore;
    const written: Array<string> = [];
    const recordingSecretStore = ServerSecretStore.ServerSecretStore.of({
      ...baseSecretStore,
      create: (name, value) =>
        Effect.sync(() => void written.push(name)).pipe(
          Effect.andThen(baseSecretStore.create(name, value)),
        ),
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
  }).pipe(
    Effect.provide(
      ServerSecretStore.layer.pipe(
        Layer.provide(layerConfig),
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
  ),
);

// bottega: Remembered disconnects recorded by environmentId before a peer's first inbound connect must block token exchange.
it.live("rejects Connect token exchange when client_environment_id is in blockedConnectPeers", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const secretStore = yield* ServerSecretStore.ServerSecretStore;
    // One shared config context for every layer graph of this test: the file-backed secret
    // stores then agree on one directory, and the seeded open computer reaches the store the
    // auth layer captures. The layer's scoped temp directory is removed when the test ends.
    const sharedConfigContext = yield* Layer.build(
      layerConfig.pipe(Layer.provide(NodeServices.layer)),
    );
    const sharedSecrets = yield* ServerSecretStore.ServerSecretStore.pipe(
      Effect.provide(
        ServerSecretStore.layer.pipe(
          Layer.provide(Layer.succeedContext(sharedConfigContext)),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
    );
    yield* linkComputerWithRemoteControlOn(sharedSecrets);
    const sharedConfigLayer = Layer.succeedContext(sharedConfigContext);
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, secretStore),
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
      Layer.provide(sharedConfigLayer),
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
  }).pipe(
    Effect.provide(
      ServerSecretStore.layer.pipe(
        Layer.provide(layerConfig),
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
  ),
);

// bottega: A signed-out device is refused while it presents the remembered sign-in id (or none),
// and let back in when a fresh sign-in id shows the account signed in on it again.
it.live("enforces signed-out Connect devices by sign-in id on token exchange", () =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom;
    const secretStore = yield* ServerSecretStore.ServerSecretStore;
    const sharedConfigContext = yield* Layer.build(
      layerConfig.pipe(Layer.provide(NodeServices.layer)),
    );
    const sharedSecrets = yield* ServerSecretStore.ServerSecretStore.pipe(
      Effect.provide(
        ServerSecretStore.layer.pipe(
          Layer.provide(Layer.succeedContext(sharedConfigContext)),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
    );
    yield* linkComputerWithRemoteControlOn(sharedSecrets);
    const sharedConfigLayer = Layer.succeedContext(sharedConfigContext);
    const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
      Context.add(ServerSecretStore.ServerSecretStore, secretStore),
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
      Layer.provide(sharedConfigLayer),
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

          // (0) Unverified credentials and ordinary pairing links must never mutate Connect settings.
          const invalidAttempt = yield* Effect.promise(() =>
            environment.handler(
              postToken("bogus-bootstrap-token", sign(idlessKey), "signin-bogus"),
              requestContext,
            ),
          );
          expect(invalidAttempt.status).toBe(401);
          expect((yield* capturedSettings!.getSettings).signedOutConnectDevices).toContainEqual({
            key: idlessKey.thumbprint,
          });
          expect((yield* capturedSettings!.getSettings).signedOutConnectDevices).not.toContainEqual(
            { key: idlessKey.thumbprint, signInId: "signin-bogus" },
          );

          const pairingForIdless = yield* auth.createPairingLink({ subject: "one-time-token" });
          const pairingIdlessResp = yield* Effect.promise(() =>
            environment.handler(
              postToken(pairingForIdless.credential, sign(idlessKey), "signin-pairing"),
              requestContext,
            ),
          );
          expect(pairingIdlessResp.status).toBe(200);
          expect((yield* capturedSettings!.getSettings).signedOutConnectDevices).toContainEqual({
            key: idlessKey.thumbprint,
          });

          const pairingForSignedOut = yield* auth.createPairingLink({ subject: "one-time-token" });
          const pairingSignedOutResp = yield* Effect.promise(() =>
            environment.handler(
              postToken(pairingForSignedOut.credential, sign(signedOutKey), "signin-pairing-2"),
              requestContext,
            ),
          );
          expect(pairingSignedOutResp.status).toBe(200);
          expect((yield* capturedSettings!.getSettings).signedOutConnectDevices).toContainEqual({
            key: signedOutKey.thumbprint,
            signInId: "signin-a",
          });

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
          expect(yield* Effect.promise(() => rejectedSame.json())).toMatchObject({
            reason: "invalid_credential",
            connectRefusalReason: "signed_out",
          });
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
          expect(yield* Effect.promise(() => rejectedNone.json())).toMatchObject({
            reason: "invalid_credential",
            connectRefusalReason: "signed_out",
          });

          // (2) A fresh sign-in id is let in, recorded, and clears the stale signed-out rule.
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
          expect(
            (yield* capturedSettings!.getSettings).signedOutConnectDevices.some(
              (entry) => entry.key === signedOutKey.thumbprint,
            ),
          ).toBe(false);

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
          expect(yield* Effect.promise(() => rejectedDisconnected.json())).toMatchObject({
            reason: "invalid_credential",
            connectRefusalReason: "disconnected",
          });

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
          expect(yield* Effect.promise(() => rejectedLegacy.json())).toMatchObject({
            reason: "invalid_credential",
            connectRefusalReason: "signed_out",
          });
          expect(yield* storedEntries()).toContainEqual({
            key: legacyKey.thumbprint,
            signInId: "signin-l",
          });
          expect((yield* capturedSettings!.getSettings).blockedConnectPeers).not.toContain(
            legacyKey.thumbprint,
          );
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
          expect((yield* storedEntries()).some((entry) => entry.key === legacyKey.thumbprint)).toBe(
            false,
          );
        }),
      (environment) => Effect.promise(() => environment.dispose()),
    );
  }).pipe(
    Effect.provide(
      ServerSecretStore.layer.pipe(
        Layer.provide(layerConfig),
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
  ),
);

// bottega: Atomic Connect sign-out across two hosts revokes only Connect sessions, preserves
// concurrent disconnect rules and direct pairing sessions, and resolves outgoing-only identities.
it.live(
  "signs out Connect devices across two hosts without breaking direct pairing or concurrent rules",
  () =>
    Effect.gen(function* () {
      const random = yield* SecureRandom.SecureRandom;
      const secretStore = yield* ServerSecretStore.ServerSecretStore;
      // Each host is its own computer: one shared config context per host, so the store the
      // seeding writes and the store that host's auth layer captures agree on one directory.
      const buildHostConfigLayer = Effect.fnUntraced(function* () {
        const context = yield* Layer.build(layerConfig.pipe(Layer.provide(NodeServices.layer)));
        const secrets = yield* ServerSecretStore.ServerSecretStore.pipe(
          Effect.provide(
            ServerSecretStore.layer.pipe(
              Layer.provide(Layer.succeedContext(context)),
              Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
            ),
          ),
        );
        yield* linkComputerWithRemoteControlOn(secrets);
        return Layer.succeedContext(context);
      });
      const hostAConfigLayer = yield* buildHostConfigLayer();
      const hostBConfigLayer = yield* buildHostConfigLayer();
      const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
        Context.add(ServerSecretStore.ServerSecretStore, secretStore),
      );
      const phoneKey = makeDpopKey();
      const outgoingComputerKey = makeDpopKey();
      const outgoingComputerId = EnvironmentId.make("env-outgoing-computer");
      const otherDisconnectedKey = "jkt-keep-disconnected";

      const createHost = (
        initialSettings: Parameters<typeof ServerSettings.ServerSettingsService.layerTest>[0],
        hostConfigLayer: Layer.Layer<ServerConfig.ServerConfig>,
      ) => {
        let auth!: EnvironmentAuth.EnvironmentAuth["Service"];
        let settings!: ServerSettings.ServerSettingsService["Service"];
        const settingsLayer = ServerSettings.ServerSettingsService.layerTest(initialSettings);
        const routes = Layer.mergeAll(
          Layer.effectDiscard(
            EnvironmentAuth.EnvironmentAuth.pipe(
              Effect.tap((svc) =>
                Effect.sync(() => {
                  auth = svc;
                }),
              ),
            ),
          ),
          Layer.effectDiscard(
            ServerSettings.ServerSettingsService.pipe(
              Effect.tap((svc) =>
                Effect.sync(() => {
                  settings = svc;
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
          Layer.provide(hostConfigLayer),
          Layer.provideMerge(
            HttpPlatform.layer.pipe(
              Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
              Layer.provideMerge(Etag.layerWeak),
            ),
          ),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        );
        const web = HttpRouter.toWebHandler(routes, { disableLogger: true });
        return {
          handler: web.handler,
          dispose: web.dispose,
          getAuth: () => auth,
          getSettings: () => settings,
        };
      };

      const hostA = createHost({}, hostAConfigLayer);
      const hostB = createHost(
        {
          blockedConnectPeers: [otherDisconnectedKey],
          disconnectedConnectDevices: [
            { key: otherDisconnectedKey, label: "iPad", deviceType: "tablet" },
          ],
        },
        hostBConfigLayer,
      );
      const tokenUrl = "http://127.0.0.1/oauth/token";
      const signOutUrl = "http://127.0.0.1/api/auth/connect-devices/sign-out";
      const sessionUrl = "http://127.0.0.1/api/auth/session";
      const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1_000);

      const postToken = (
        subjectToken: string,
        key: typeof phoneKey,
        extra?: { readonly signInId?: string; readonly environmentId?: EnvironmentId },
      ) =>
        new Request(tokenUrl, {
          method: "POST",
          headers: {
            host: "127.0.0.1",
            dpop: key.sign({ method: "POST", url: tokenUrl, token: "", iat }),
          },
          body: new URLSearchParams({
            grant_type: AuthTokenExchangeGrantType,
            subject_token: subjectToken,
            subject_token_type: AuthEnvironmentBootstrapTokenType,
            requested_token_type: AuthAccessTokenType,
            client_label: "OPPO Find N5",
            ...(extra?.signInId ? { client_sign_in_id: extra.signInId } : {}),
            ...(extra?.environmentId ? { client_environment_id: extra.environmentId } : {}),
          }),
        });

      const checkSession = (host: typeof hostA, accessToken: string, key: typeof phoneKey) =>
        Effect.promise(() =>
          host.handler(
            new Request(sessionUrl, {
              method: "GET",
              headers: {
                host: "127.0.0.1",
                authorization: `DPoP ${accessToken}`,
                dpop: key.sign({ method: "GET", url: sessionUrl, token: accessToken, iat }),
              },
            }),
            requestContext,
          ),
        );

      // bottega: Exercise sign-out and persistent notice disconnect through the same manager.
      const callSignOut = (
        host: typeof hostA,
        payload: Record<string, unknown>,
        url = signOutUrl,
      ) =>
        Effect.promise(() =>
          host.handler(
            new Request(url, {
              method: "POST",
              headers: {
                host: "127.0.0.1",
                authorization: `Bearer ${DEV_TOKEN}`,
                "content-type": "application/json",
              },
              body: JSON.stringify(payload),
            }),
            requestContext,
          ),
        );

      return yield* Effect.acquireUseRelease(
        Effect.void,
        () =>
          Effect.gen(function* () {
            // Warm up both hosts so auth/settings refs are initialized.
            yield* Effect.promise(() =>
              hostA.handler(postToken("warmup", phoneKey), requestContext),
            );
            yield* Effect.promise(() =>
              hostB.handler(postToken("warmup", phoneKey), requestContext),
            );

            // Phone connects via Connect to BOTH hostA and hostB, AND holds an ordinary direct DPoP
            // pairing session on hostB using the same device key.
            const phoneConnectA = yield* hostA.getAuth().issueConnectCredential({
              proofKeyThumbprint: phoneKey.thumbprint,
              requireApproval: false,
            });
            const phoneTokenA = (yield* Effect.promise(async () => {
              const resp = await hostA.handler(
                postToken(phoneConnectA.credential, phoneKey, { signInId: "signin-phone-1" }),
                requestContext,
              );
              expect(resp.status).toBe(200);
              return (await resp.json()) as { access_token: string };
            })).access_token;

            const phoneConnectB = yield* hostB.getAuth().issueConnectCredential({
              proofKeyThumbprint: phoneKey.thumbprint,
              requireApproval: false,
            });
            const phoneTokenB = (yield* Effect.promise(async () => {
              const resp = await hostB.handler(
                postToken(phoneConnectB.credential, phoneKey, { signInId: "signin-phone-1" }),
                requestContext,
              );
              expect(resp.status).toBe(200);
              return (await resp.json()) as { access_token: string };
            })).access_token;

            const directPairingB = yield* hostB.getAuth().createPairingLink({
              subject: "one-time-token",
            });
            const directTokenB = (yield* Effect.promise(async () => {
              const resp = await hostB.handler(
                postToken(directPairingB.credential, phoneKey),
                requestContext,
              );
              expect(resp.status).toBe(200);
              return (await resp.json()) as { access_token: string };
            })).access_token;

            // Outgoing-only computer connects only to hostB (hostA has no local record of its key/signInId).
            const outgoingCredB = yield* hostB.getAuth().issueConnectCredential({
              proofKeyThumbprint: outgoingComputerKey.thumbprint,
              requireApproval: false,
            });
            expect(
              (yield* Effect.promise(() =>
                hostB.handler(
                  postToken(outgoingCredB.credential, outgoingComputerKey, {
                    signInId: "signin-comp-1",
                    environmentId: outgoingComputerId,
                  }),
                  requestContext,
                ),
              )).status,
            ).toBe(200);

            // 1) Sign out the phone on both hostA and hostB.
            const signOutPhoneA = yield* callSignOut(hostA, {
              proofKeyThumbprint: phoneKey.thumbprint,
              signInId: "signin-phone-1",
            });
            expect(signOutPhoneA.status).toBe(200);
            const signOutPhoneB = yield* callSignOut(hostB, {
              proofKeyThumbprint: phoneKey.thumbprint,
              signInId: "signin-phone-1",
            });
            expect(signOutPhoneB.status).toBe(200);

            // Phone's Connect sessions are revoked on BOTH hosts, while its direct pairing session on hostB survives.
            const sessionAuthenticated = (
              host: typeof hostA,
              accessToken: string,
              key: typeof phoneKey,
            ) =>
              checkSession(host, accessToken, key).pipe(
                Effect.flatMap((resp) =>
                  Effect.promise(
                    async () => ((await resp.json()) as { authenticated: boolean }).authenticated,
                  ),
                ),
              );
            expect(yield* sessionAuthenticated(hostA, phoneTokenA, phoneKey)).toBe(false);
            expect(yield* sessionAuthenticated(hostB, phoneTokenB, phoneKey)).toBe(false);
            expect(yield* sessionAuthenticated(hostB, directTokenB, phoneKey)).toBe(true);

            // hostB's concurrent disconnected device rule was preserved under the write lock.
            const hostBSettings = yield* hostB.getSettings().getSettings;
            expect(hostBSettings.blockedConnectPeers).toContain(otherDisconnectedKey);
            expect(hostBSettings.disconnectedConnectDevices).toContainEqual(
              expect.objectContaining({ key: otherDisconnectedKey }),
            );

            // Both hosts now refuse the phone's old sign-in id with structured signed_out refusal.
            for (const host of [hostA, hostB]) {
              const retryCred = yield* host.getAuth().issueConnectCredential({
                proofKeyThumbprint: phoneKey.thumbprint,
                requireApproval: false,
              });
              const retryResp = yield* Effect.promise(() =>
                host.handler(
                  postToken(retryCred.credential, phoneKey, { signInId: "signin-phone-1" }),
                  requestContext,
                ),
              );
              expect(retryResp.status).toBe(401);
              expect(yield* Effect.promise(() => retryResp.json())).toMatchObject({
                reason: "invalid_credential",
                connectRefusalReason: "signed_out",
              });
            }

            // bottega: Retrying a completed sign-out must not revoke a later login on the same key.
            const nextLogin = connectSignInId("signin-phone-2");
            const again = yield* hostB.getAuth().issueConnectCredential({
              relay: { userId: "user_linked_1", signInId: nextLogin },
              proofKeyThumbprint: phoneKey.thumbprint,
              requireApproval: false,
            });
            const login = yield* Effect.promise(() =>
              hostB.handler(
                postToken(again.credential, phoneKey, { signInId: nextLogin }),
                requestContext,
              ),
            );
            const newer = (yield* Effect.promise(() => login.json())) as { access_token: string };
            expect(login.status).toBe(200);
            yield* callSignOut(hostB, {
              proofKeyThumbprint: phoneKey.thumbprint,
              signInId: "signin-phone-1",
            });
            expect(yield* sessionAuthenticated(hostB, newer.access_token, phoneKey)).toBe(true);
            expect(yield* sessionAuthenticated(hostB, directTokenB, phoneKey)).toBe(true);

            // bottega: A stale notification must not disconnect a newer login or a direct pairing.
            const notice = (yield* hostB.getAuth().listConnectDevices()).find(
              (device) => device.proofKeyThumbprint === phoneKey.thumbprint,
            )!;
            const disconnect = (occurredAt: number) =>
              callSignOut(
                hostB,
                {
                  proofKeyThumbprint: phoneKey.thumbprint,
                  eventId: notice.notice?.eventId ?? null,
                  occurredAt,
                },
                "http://127.0.0.1/api/auth/connect-devices/disconnect",
              );
            const occurredAt = notice.notice?.occurredAt ?? notice.approvedAt.epochMilliseconds;
            const stale = yield* disconnect(occurredAt + 1);
            expect(stale.status).toBe(200);
            expect(yield* Effect.promise(() => stale.json())).toEqual({ revoked: false });
            expect(yield* sessionAuthenticated(hostB, newer.access_token, phoneKey)).toBe(true);
            const disconnected = yield* disconnect(occurredAt);
            expect(yield* Effect.promise(() => disconnected.json())).toEqual({ revoked: true });
            expect(yield* sessionAuthenticated(hostB, newer.access_token, phoneKey)).toBe(false);
            expect(yield* sessionAuthenticated(hostB, directTokenB, phoneKey)).toBe(true);
            const reconnect = yield* hostB.getAuth().issueConnectCredential({
              relay: { userId: "user_linked_1", signInId: nextLogin },
              proofKeyThumbprint: phoneKey.thumbprint,
              requireApproval: false,
            });
            const reconnectResponse = yield* Effect.promise(() =>
              hostB.handler(
                postToken(reconnect.credential, phoneKey, { signInId: nextLogin }),
                requestContext,
              ),
            );
            expect(yield* Effect.promise(() => reconnectResponse.json())).toMatchObject({
              connectRefusalReason: "disconnected",
            });

            // 2) Sign out the outgoing-only computer by environmentId only: hostB resolves its
            // proof key and sign-in id so hostA can record the exact same rule too.
            const signOutCompB = yield* callSignOut(hostB, { environmentId: outgoingComputerId });
            expect(signOutCompB.status).toBe(200);
            const resolvedComp = (yield* Effect.promise(() => signOutCompB.json())) as {
              revoked: boolean;
              resolvedProofKeyThumbprint?: string;
              resolvedSignInId?: string;
            };
            expect(resolvedComp).toEqual({
              revoked: true,
              resolvedProofKeyThumbprint: outgoingComputerKey.thumbprint,
              resolvedSignInId: "signin-comp-1",
            });
            const signOutCompA = yield* callSignOut(hostA, {
              environmentId: outgoingComputerId,
              proofKeyThumbprint: resolvedComp.resolvedProofKeyThumbprint,
              signInId: resolvedComp.resolvedSignInId,
            });
            expect(signOutCompA.status).toBe(200);
            expect((yield* hostA.getSettings().getSettings).signedOutConnectDevices).toContainEqual(
              {
                key: outgoingComputerKey.thumbprint,
                signInId: "signin-comp-1",
                environmentId: outgoingComputerId,
              },
            );

            // Retrying an environmentId-only sign-out on hostB AFTER hostB already revoked the
            // computer's device/session still resolves its proof key and sign-in id from
            // signedOutConnectDevices.
            const retrySignOutCompB = yield* callSignOut(hostB, {
              environmentId: outgoingComputerId,
            });
            expect(retrySignOutCompB.status).toBe(200);
            expect(yield* Effect.promise(() => retrySignOutCompB.json())).toEqual({
              revoked: false,
              resolvedProofKeyThumbprint: outgoingComputerKey.thumbprint,
              resolvedSignInId: "signin-comp-1",
            });

            // 3) An environmentId-only sign-out (or one echoing environmentId as proofKeyThumbprint)
            // when the host does not know the target's proof key returns revoked: false and preserves
            // remembered disconnects untouched.
            const unknownDisconnectedComputerId = EnvironmentId.make("env-disconnected-unknown");
            yield* hostA.getSettings().updateSettings({
              blockedConnectPeers: [unknownDisconnectedComputerId],
              disconnectedConnectDevices: [
                {
                  key: unknownDisconnectedComputerId,
                  label: "Offline Mac",
                  deviceType: "desktop",
                  environmentId: unknownDisconnectedComputerId,
                  disconnectedAt: 2_000,
                },
              ],
            });
            for (const payload of [
              { environmentId: unknownDisconnectedComputerId },
              {
                environmentId: unknownDisconnectedComputerId,
                proofKeyThumbprint: unknownDisconnectedComputerId,
              },
            ]) {
              const signOutUnknown = yield* callSignOut(hostA, payload);
              expect(signOutUnknown.status).toBe(200);
              expect(yield* Effect.promise(() => signOutUnknown.json())).toEqual({
                revoked: false,
              });
            }
            const hostASettingsAfterUnknown = yield* hostA.getSettings().getSettings;
            expect(hostASettingsAfterUnknown.blockedConnectPeers).toContain(
              unknownDisconnectedComputerId,
            );
            expect(hostASettingsAfterUnknown.disconnectedConnectDevices).toContainEqual(
              expect.objectContaining({
                key: unknownDisconnectedComputerId,
                environmentId: unknownDisconnectedComputerId,
              }),
            );
            // 4) Signing out a computer by environmentId also revokes its active incoming peer-link
            // MCP bot session even when the peer computer never held a direct Connect DPoP session
            // on hostA, while leaving unrelated MCP app sessions intact.
            const linkedPeerEnvId = EnvironmentId.make("env-offline-linked-peer");
            const peerBotSession = yield* hostA.getAuth().issueMcpClientSession({
              label: "Offline Linked Mac",
              access: "approval-required",
              peerLink: true,
              client: { deviceType: "bot", environmentId: linkedPeerEnvId },
            });
            const unrelatedMcpSession = yield* hostA.getAuth().issueMcpClientSession({
              label: "Claude Desktop",
              access: "read-only",
              peerLink: false,
              client: { deviceType: "bot" },
            });
            const signOutLinkedPeer = yield* callSignOut(hostA, {
              environmentId: linkedPeerEnvId,
            });
            expect(signOutLinkedPeer.status).toBe(200);
            expect(yield* Effect.promise(() => signOutLinkedPeer.json())).toEqual({
              revoked: true,
            });
            const sessionsAfterPeerSignOut = yield* hostA.getAuth().listSessions();
            expect(
              sessionsAfterPeerSignOut.some((s) => s.sessionId === peerBotSession.sessionId),
            ).toBe(false);
            expect(
              sessionsAfterPeerSignOut.some((s) => s.sessionId === unrelatedMcpSession.sessionId),
            ).toBe(true);

            // 5) Revoking peer-link sessions by environmentId revokes only incoming peer-link bot
            // sessions for that computer while keeping Connect DPoP and unrelated MCP sessions active.
            const disconnectedPeerEnvId = EnvironmentId.make("env-disconnected-linked-peer");
            const disconnectedPeerBot = yield* hostA.getAuth().issueMcpClientSession({
              label: "Disconnected Linked Mac",
              access: "auto",
              peerLink: true,
              client: { deviceType: "bot", environmentId: disconnectedPeerEnvId },
            });
            const revokePeerSessions = yield* Effect.promise(() =>
              hostA.handler(
                new Request("http://127.0.0.1/api/auth/peer-link-sessions/revoke", {
                  method: "POST",
                  headers: {
                    host: "127.0.0.1",
                    authorization: `Bearer ${DEV_TOKEN}`,
                    "content-type": "application/json",
                  },
                  body: JSON.stringify({ environmentId: disconnectedPeerEnvId }),
                }),
                requestContext,
              ),
            );
            expect(revokePeerSessions.status).toBe(200);
            expect(yield* Effect.promise(() => revokePeerSessions.json())).toEqual({
              revokedCount: 1,
              unattributedRemaining: 1,
            });
            const sessionsAfterPeerRevoke = yield* hostA.getAuth().listSessions();
            expect(
              sessionsAfterPeerRevoke.some((s) => s.sessionId === disconnectedPeerBot.sessionId),
            ).toBe(false);
            expect(
              sessionsAfterPeerRevoke.some((s) => s.sessionId === unrelatedMcpSession.sessionId),
            ).toBe(true);
            yield* hostA.getAuth().revokeClient(unrelatedMcpSession.sessionId);
            const revokeWhenClean = yield* Effect.promise(() =>
              hostA.handler(
                new Request("http://127.0.0.1/api/auth/peer-link-sessions/revoke", {
                  method: "POST",
                  headers: {
                    host: "127.0.0.1",
                    authorization: `Bearer ${DEV_TOKEN}`,
                    "content-type": "application/json",
                  },
                  body: JSON.stringify({ environmentId: disconnectedPeerEnvId }),
                }),
                requestContext,
              ),
            );
            expect(revokeWhenClean.status).toBe(200);
            expect(yield* Effect.promise(() => revokeWhenClean.json())).toEqual({
              revokedCount: 0,
              unattributedRemaining: 0,
            });
          }),
        () =>
          Effect.promise(async () => {
            await hostA.dispose();
            await hostB.dispose();
          }),
      );
    }).pipe(
      Effect.provide(
        ServerSecretStore.layer.pipe(
          Layer.provide(layerConfig),
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
    ),
);

it.effect("reports expired and revoked sessions on 401 without revealing unverified tokens", () =>
  Effect.gen(function* () {
    const services = yield* Layer.build(
      HttpRouter.serve(layerRoutes, { disableListenLog: true, disableLogger: true }).pipe(
        Layer.provideMerge(layerEnvironmentAuth),
        Layer.provide(layerConfig),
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
