// bottega: retry the same retired session on the actual issuer.
import { revokeRetiredPeerSession } from "../bottega/revokeRetiredPeerSession.ts";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type * as Undici from "undici";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { loadUndici } from "../outboundHttp.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccess from "../mcp/McpToolAccess.ts";
import * as PeerLinks from "./PeerLinks.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  descriptorOf,
  layerLinkingEnvironment,
  servePeer,
  type ServedPeer,
} from "./PeerLinks.testkit.ts";
import * as PeerMcpClient from "./PeerMcpClient.ts";
import * as PeerNameLookup from "./PeerNameLookup.ts";

/** What B's probe saw: the calling client and the modes it may start work with. */
const Probe = Schema.Struct({ caller: Schema.String, modes: Schema.String });

const ProbeToolkit = Toolkit.make(
  Tool.make("probe", {
    description: "Reports the calling client and the modes it may start work with.",
    success: Probe,
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [McpInvocationContext.McpInvocationContext],
  }),
  Tool.make("refuse", {
    description: "Always refuses.",
    success: Probe,
    failure: OrchestratorMcpFailure,
    failureMode: "return",
  }),
);

const probeHandlers = McpToolAccess.toLayer(ProbeToolkit, {
  probe: McpToolAccess.reads(() =>
    McpInvocationContext.McpInvocationContext.pipe(
      Effect.map((scope) => {
        const modes = McpInvocationContext.clientModeCeiling(scope.client);
        return {
          caller: scope.client?.label ?? "none",
          modes: `${modes.runtimeMode}/${modes.interactionMode}`,
        };
      }),
    ),
  ),
  refuse: McpToolAccess.reads(() =>
    Effect.fail(
      new OrchestratorMcpFailure({ code: "thread_not_found", message: "No such thread." }),
    ),
  ),
});

const serveB = (descriptor: ExecutionEnvironmentDescriptor) =>
  servePeer(descriptor, McpHttpServer.toolkitRegistration(ProbeToolkit, probeHandlers));

/** Environment A, which links to B. */
const makeA = (
  descriptor: ExecutionEnvironmentDescriptor,
  secrets?: typeof ServerSecretStore.layer,
  httpClient?: Layer.Layer<HttpClient.HttpClient>,
) =>
  layerLinkingEnvironment(descriptor, secrets, undefined, undefined, httpClient).pipe(
    Layer.build,
    Effect.map((context) => ({
      links: Context.get(context, PeerLinks.PeerLinks),
      peer: Context.get(context, PeerMcpClient.PeerMcpClient),
      sql: Context.get(context, SqlClient.SqlClient),
      // bottega: Check that confirmation and secret cleanup survive separate failures.
      secrets: Context.get(context, ServerSecretStore.ServerSecretStore),
      settings: Context.get(context, ServerSettings.ServerSettingsService),
    })),
  );

/**
 * Routes TCP connections for `host` to 127.0.0.1 while keeping the original Host header.
 * `beforeRequest` runs before each request there, with its path.
 */
const layerRouteHostToLoopback = (
  host: string,
  beforeRequest: (path: string) => Effect.Effect<void>,
) =>
  Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const undici = loadUndici();
      const connect = undici.buildConnector({});
      const dispatcher = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            new undici.Agent({
              allowH2: false,
              connect: (options, callback) =>
                connect(
                  {
                    ...options,
                    hostname: options.hostname === host ? "127.0.0.1" : options.hostname,
                  },
                  callback,
                ),
            }),
        ),
        (agent) => Effect.promise(() => agent.destroy()),
      );
      const routedFetch = ((input, init) =>
        undici.fetch(
          input as Undici.RequestInfo,
          { ...init, dispatcher } as Undici.RequestInit,
        )) as typeof globalThis.fetch;
      const base = yield* HttpClient.HttpClient;
      return HttpClient.transform(base, (effect, request) => {
        const url = new URL(request.url);
        return Effect.provideService(
          url.hostname === host ? Effect.andThen(beforeRequest(url.pathname), effect) : effect,
          FetchHttpClient.Fetch,
          routedFetch,
        );
      });
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));

const laptop = descriptorOf("environment-laptop", "Laptop");
const box = descriptorOf("environment-box", "Box");
const probe = (
  a: Effect.Success<ReturnType<typeof makeA>>,
  limits: PeerMcpClient.PeerCallLimits = { runtimeMode: "full-access", interactionMode: "default" },
  tool = "probe",
) =>
  a.peer.call({
    environmentId: box.environmentId,
    tool,
    arguments: {},
    limits,
    success: Probe,
  });

const linkedSessions = (b: ServedPeer) => b.linkedSessions;

/** Another environment on a socket of its own, answering as `descriptor`. */
const serveApart = (descriptor: ExecutionEnvironmentDescriptor) =>
  Layer.build(Layer.fresh(NodeHttpServer.layerTest)).pipe(
    Effect.flatMap((server) => serveB(descriptor).pipe(Effect.provideContext(server))),
  );

it.effect("links with a pairing code, and the peer holds its agents to the limits they carry", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);

      const refused = yield* a.links
        .link({ url: b.url, pairingCode: "not-a-code", access: "auto" })
        .pipe(Effect.flip);
      expect(refused.reason).toBe("pairing_rejected");
      expect(yield* linkedSessions(b)).toEqual([]);

      const pairing = yield* b.auth.issuePairingCredential({
        access: "auto",
        purpose: "peer-link",
      });
      const linked = yield* a.links.link({
        url: b.url,
        pairingCode: pairing.credential,
        access: "auto",
      });
      expect(linked).toMatchObject({
        environmentId: box.environmentId,
        label: "Box",
        urls: [b.url],
        access: "auto",
      });
      // B lists the link under A's name, where it can be revoked.
      expect((yield* linkedSessions(b)).map((session) => session.client.label)).toEqual([
        "Bottega · Laptop",
      ]);
      expect(
        (yield* a.links.list).map(({ environmentId, status }) => [environmentId, status]),
      ).toEqual([[box.environmentId, "reachable"]]);

      // The caller's limits narrow the link's access; they never widen it.
      expect(
        yield* probe(a, { runtimeMode: "approval-required", interactionMode: "plan" }),
      ).toEqual({ caller: "Bottega · Laptop", modes: "approval-required/plan" });
      expect(yield* probe(a)).toEqual({ caller: "Bottega · Laptop", modes: "auto/default" });

      // A refusal keeps the peer's reason.
      const notFound = yield* probe(a, undefined, "refuse").pipe(Effect.flip);
      expect(notFound).toMatchObject({ code: "thread_not_found", message: "No such thread." });

      // Linking again ends the session it replaces on B.
      const again = yield* b.auth.issuePairingCredential({
        access: "read-only",
        purpose: "peer-link",
      });
      yield* a.links.link({ url: b.url, pairingCode: again.credential, access: "read-only" });
      expect(yield* linkedSessions(b)).toHaveLength(1);

      // Unlinking ends the session on B too, instead of leaving a live credential behind.
      expect(yield* a.links.unlink(box.environmentId)).toEqual({ removed: true, endedThere: true });
      expect(yield* linkedSessions(b)).toEqual([]);

      // An address that now answers as another environment never receives the token.
      const other = yield* serveApart(descriptorOf("environment-other", "Other"));
      const relink = yield* b.auth.issuePairingCredential({ access: "auto", purpose: "peer-link" });
      yield* a.links.link({ url: b.url, pairingCode: relink.credential, access: "auto" });
      // bottega: a failed revoke keeps only the issuer's original session id.
      const oldSession = (yield* linkedSessions(b))[0]!.sessionId;
      yield* a.sql`UPDATE peer_environment_links SET urls_json = ${JSON.stringify([other.url])}`;
      expect(yield* a.links.unlink(box.environmentId)).toEqual({
        removed: true,
        endedThere: false,
      });
      expect(yield* a.links.pendingRevocations).toEqual([
        { environmentId: box.environmentId, sessionId: oldSession },
      ]);
      const replacement = yield* b.auth.issuePairingCredential({
        access: "read-only",
        purpose: "peer-link",
      });
      yield* a.links.link({ url: b.url, pairingCode: replacement.credential, access: "read-only" });
      expect(yield* linkedSessions(b)).toHaveLength(2);
      // bottega: A sign-out must retire this grant even while a previous one is pending.
      const current = (yield* linkedSessions(b)).find((s) => s.sessionId !== oldSession)!.sessionId;
      yield* a.sql`UPDATE peer_environment_links SET urls_json = ${JSON.stringify([other.url])}`;
      const signOut = { userId: "owner", version: 1 };
      expect(
        yield* a.links.retireForSignOut(signOut, {
          environmentId: box.environmentId,
          applied: Effect.void,
        }),
      ).toBe(false);
      expect(Option.isNone(yield* a.links.get(box.environmentId))).toBe(true);
      expect((yield* a.links.pendingRevocations).map((s) => s.sessionId)).toContain(current);
      const newer = yield* b.auth.issuePairingCredential({
        access: "read-only",
        purpose: "peer-link",
      });
      yield* a.links.link({ url: b.url, pairingCode: newer.credential, access: "read-only" });
      // A new verified route replaces a removed tunnel. The old address stays unavailable.
      yield* a.sql`CREATE TRIGGER fail_receipt BEFORE DELETE ON bottega_pending_peer_revocations
        BEGIN SELECT RAISE(ABORT, 'test receipt rollback'); END`;
      expect(yield* a.links.retireForSignOut(signOut).pipe(Effect.isFailure)).toBe(true);
      yield* a.sql`DROP TRIGGER fail_receipt`;
      expect((yield* a.links.pendingRevocations).map((s) => s.sessionId)).toContain(current);
      const [retired] = yield* a.sql<{
        secret_name: string;
      }>`SELECT secret_name FROM bottega_sign_out_delegations WHERE session_id=${current}`;
      expect(Option.isSome(yield* a.secrets.get(retired!.secret_name))).toBe(true);
      yield* a.sql`CREATE TRIGGER fail_cleanup BEFORE DELETE ON bottega_sign_out_delegations
        BEGIN SELECT RAISE(ABORT, 'test cleanup interruption'); END`;
      expect(yield* a.links.retireForSignOut(signOut).pipe(Effect.isFailure)).toBe(true);
      yield* a.sql`DROP TRIGGER fail_cleanup`;
      expect(Option.isNone(yield* a.secrets.get(retired!.secret_name))).toBe(true);
      expect((yield* a.links.pendingRevocations).map((s) => s.sessionId)).not.toContain(current);
      expect(yield* a.links.retireForSignOut(signOut)).toBe(true);
      expect(yield* a.links.retireForSignOut(signOut)).toBe(true);
      expect((yield* linkedSessions(b)).map((s) => s.sessionId)).not.toContain(current);
      expect(yield* a.links.pendingRevocations).toEqual([
        { environmentId: box.environmentId, sessionId: oldSession },
      ]);
      const ref = { environmentId: laptop.environmentId, sessionId: oldSession };
      expect(
        yield* revokeRetiredPeerSession(b.auth, { ...ref, environmentId: box.environmentId }),
      ).toBe(false);
      expect(yield* linkedSessions(b)).toHaveLength(2);
      expect(yield* revokeRetiredPeerSession(b.auth, ref)).toBe(true);
      expect(yield* revokeRetiredPeerSession(b.auth, ref)).toBe(true);
      yield* a.links.confirmRevocation({ environmentId: box.environmentId, sessionId: oldSession });
      yield* a.links.confirmRevocation({ environmentId: box.environmentId, sessionId: oldSession });
      expect(yield* a.links.pendingRevocations).toEqual([]);
      expect(yield* linkedSessions(b)).toHaveLength(1);
      expect(Option.isSome(yield* a.links.get(box.environmentId))).toBe(true);

      // bottega: simulate a grant issued before the receiver returned a public id.
      yield* a.sql`UPDATE peer_environment_links SET peer_session_id=NULL,urls_json=${JSON.stringify([other.url])}`;
      yield* a.sql`DELETE FROM bottega_pending_peer_revocations`;
      expect((yield* a.links.unlink(box.environmentId)).endedThere).toBe(false);
      const legacy = (yield* a.links.pendingRevocations)[0];
      expect(legacy?.environmentId).toBe(box.environmentId);
      const legacyRef = { environmentId: laptop.environmentId, sessionId: legacy!.sessionId };
      expect(yield* revokeRetiredPeerSession(b.auth, legacyRef)).toBe(false);
      const stillActive = yield* linkedSessions(b);
      expect(stillActive).toHaveLength(1);
      yield* b.auth.revokeSession(stillActive[0]!.sessionId);
      expect(yield* revokeRetiredPeerSession(b.auth, legacyRef)).toBe(true);
      yield* a.links.confirmRevocation(legacy!);
      expect(yield* a.links.pendingRevocations).toEqual([]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

// bottega: A background check must prove the original direction without renewing or issuing a session.
it.effect("checks a saved grant without using it and stops on explicit revocation", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "read-only",
      });
      const [original] = yield* linkedSessions(b);
      yield* TestClock.adjust("2 days");
      yield* a.sql`UPDATE peer_environment_links SET last_error = 'Temporary failure'`;
      expect(yield* a.links.list).toMatchObject([
        { status: "reachable", authorization: "verified", access: "read-only", lastError: null },
      ]);
      expect(yield* linkedSessions(b)).toEqual([original]);
      yield* b.auth.revokeSession(original!.sessionId);
      expect(yield* a.links.list).toMatchObject([
        { status: "unreachable", authorization: "revoked" },
      ]);
      yield* Ref.set(b.bearers, []);
      yield* a.links.list;
      yield* a.links.resolve(box.environmentId).pipe(Effect.flip);
      expect(yield* Ref.get(b.bearers)).toEqual([]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

// bottega: A grant can only be checked by its original sender and at its original level.
it.effect("refuses a different sender, receiver, access, browser origin or credential", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "read-only",
      });
      const { token } = yield* a.links.resolve(box.environmentId);
      const http = yield* HttpClient.HttpClient;
      const grant = {
        sourceEnvironmentId: laptop.environmentId,
        targetEnvironmentId: box.environmentId,
        access: "read-only",
      };
      const check = (changes = {}, headers = {}) =>
        http
          .post(`${b.url}/api/peer-link/check`, {
            headers: { authorization: `Bearer ${token}`, ...headers },
            body: HttpBody.jsonUnsafe({ ...grant, ...changes }),
          })
          .pipe(Effect.map((response) => response.status));
      expect(yield* check({ sourceEnvironmentId: "different" })).toBe(403);
      expect(yield* check({ targetEnvironmentId: "different" })).toBe(403);
      expect(yield* check({ access: "auto" })).toBe(403);
      expect(yield* check({}, { origin: "https://example.org" })).toBe(403);
      expect(yield* check({}, { authorization: "Bearer unknown" })).toBe(401);
      expect(yield* check()).toBe(200);
    }),
  ).pipe(Effect.provide(Layer.merge(NodeHttpServer.layerTest, FetchHttpClient.layer))),
);

// bottega: A route refresh may withdraw the last safe origin, even during a check.
it.effect("protects a new route set from stale updates and old responses", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      yield* a.links.link({
        url: b.url,
        expectedEnvironmentId: box.environmentId,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "auto",
      });
      const attempt = yield* a.links.resolve(box.environmentId);
      const revision = (yield* a.links.list)[0]!.routeRevision!;
      const refresh = (urls: string[]) =>
        a.links.updateRoutes({ environmentId: box.environmentId, revision, urls });
      expect(yield* refresh(["http://192.168.1.2:3773", "http://localhost:3773"])).toBe(true);
      expect(yield* refresh([b.url])).toBe(false);
      expect(yield* a.links.isCurrent(attempt)).toBe(false);
      yield* a.links.recordOutcome(attempt, { status: 401, error: "Stale" });
      expect(yield* a.links.list).toMatchObject([
        { urls: [], candidateUrls: [], authorization: "no_route" },
      ]);
      const next = (yield* a.links.list)[0]!.routeRevision!;
      expect(
        yield* a.links.updateRoutes({
          environmentId: box.environmentId,
          revision: next,
          urls: [b.url],
        }),
      ).toBe(true);
      yield* Ref.set(b.descriptor, {
        ...box,
        capabilities: { ...box.capabilities, peerLinkCheck: false },
      });
      expect(yield* a.links.list).toMatchObject([
        { urls: [], candidateUrls: [b.url], authorization: "unsupported" },
      ]);
      yield* Ref.set(b.descriptor, box);
      expect(yield* a.links.list).toMatchObject([
        { urls: [b.url], candidateUrls: [], authorization: "verified" },
      ]);
      const earlier = yield* a.links.resolve(box.environmentId);
      const later = yield* a.links.resolve(box.environmentId);
      yield* a.links.recordOutcome(later, { error: "Newer failure" });
      yield* a.links.recordOutcome(earlier, { error: null });
      expect(Option.getOrThrow(yield* a.links.get(box.environmentId)).lastError).toBe(
        "Newer failure",
      );
      yield* a.links.recordOutcome(later, { status: 401, error: "Rejected" });
      expect(yield* a.links.list).toMatchObject([{ authorization: "invalid" }]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

// bottega: A retained route may be the one that comes back after a replacement.
it.live("keeps a previously verified address through a timeout and reauthorization", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      const sleeping = yield* Ref.make(false);
      const wake = yield* Deferred.make<void>();
      const alternate = yield* serveRaw((req) =>
        Effect.gen(function* () {
          if (yield* Ref.get(sleeping)) {
            // Only this origin stalls. The primary must finish its real HTTP exchange.
            yield* Deferred.await(wake);
            return HttpServerResponse.empty({ status: 503 });
          }
          if (req.url.startsWith("/.well-known/")) return HttpServerResponse.jsonUnsafe(box);
          return HttpServerResponse.jsonUnsafe({
            sourceEnvironmentId: laptop.environmentId,
            targetEnvironmentId: box.environmentId,
            access: "auto",
          });
        }),
      );
      yield* Effect.addFinalizer(() => Deferred.succeed(wake, undefined));
      const authorize = Effect.gen(function* () {
        return yield* a.links.link({
          url: b.url,
          alternateUrls: [alternate],
          expectedEnvironmentId: box.environmentId,
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
      });
      expect((yield* authorize).urls).toContain(alternate);
      const old = yield* a.links.resolve(box.environmentId);
      yield* Ref.set(sleeping, true);
      expect((yield* authorize).urls).toContain(alternate);
      yield* Ref.set(sleeping, false);
      yield* Deferred.succeed(wake, undefined);
      yield* Ref.set(b.asleep, true);
      yield* a.links.recordOutcome(old, { status: 401, error: "Old grant" });
      expect((yield* a.links.resolve(box.environmentId)).url).toBe(alternate);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

// bottega: A responding descriptor is not enough to send a task through a denied grant.
it.effect("distinguishes a stalled check from a refusal and never resolves denied access", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "auto",
      });
      const waiting = yield* Deferred.make<void>();
      const resume = yield* Deferred.make<void>();
      const url = yield* serveRaw((req) =>
        req.url.startsWith("/.well-known/")
          ? Effect.succeed(HttpServerResponse.jsonUnsafe(box))
          : Deferred.succeed(waiting, undefined).pipe(
              Effect.andThen(Deferred.await(resume)),
              Effect.as(HttpServerResponse.empty({ status: 403 })),
            ),
      );
      yield* Effect.addFinalizer(() => Deferred.succeed(resume, undefined));
      yield* a.sql`UPDATE peer_environment_links SET urls_json = ${JSON.stringify([url])}`;
      const listing = yield* a.links.list.pipe(Effect.forkScoped);
      yield* Deferred.await(waiting);
      yield* TestClock.adjust("3 seconds");
      expect(yield* Fiber.join(listing)).toMatchObject([{ authorization: "timeout" }]);
      yield* Deferred.succeed(resume, undefined);
      expect(yield* a.links.list).toMatchObject([{ authorization: "forbidden", access: "auto" }]);
      expect(yield* a.links.resolve(box.environmentId).pipe(Effect.flip)).toMatchObject({
        reason: "disabled",
      });
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

// bottega: Keep a silent protected address as a candidate until it answers as the chosen peer.
it.live("recovers the only surviving route without a second pairing", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      const pending = yield* Deferred.make<void>();
      const alternate = yield* serveRaw((request) =>
        Effect.gen(function* () {
          if (!(yield* Deferred.isDone(pending))) {
            yield* Deferred.await(pending);
            return HttpServerResponse.empty({ status: 503 });
          }
          if (request.url.startsWith("/.well-known/")) return HttpServerResponse.jsonUnsafe(box);
          return HttpServerResponse.jsonUnsafe({
            sourceEnvironmentId: laptop.environmentId,
            targetEnvironmentId: box.environmentId,
            access: "auto",
          });
        }),
      );
      yield* Effect.addFinalizer(() => Deferred.succeed(pending, undefined));
      const link = yield* a.links.link({
        url: b.url,
        alternateUrls: [alternate, "http://192.168.1.2:3773"],
        expectedEnvironmentId: box.environmentId,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "auto",
      });
      expect(link.urls).toEqual([b.url]);
      yield* Deferred.succeed(pending, undefined);
      yield* Ref.set(b.asleep, true);
      expect(yield* a.links.list).toMatchObject([
        { status: "reachable", authorization: "verified", urls: [b.url, alternate] },
      ]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("the peer names a linked environment by its current name after it is renamed", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const renamable: { -readonly [K in keyof typeof laptop]: (typeof laptop)[K] } = { ...laptop };
      const a = yield* makeA(renamable);
      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential({
          access: "auto",
          purpose: "peer-link",
        })).credential,
        access: "auto",
      });
      expect((yield* probe(a)).caller).toBe("Bottega · Laptop");

      renamable.label = "Desk";
      expect((yield* probe(a)).caller).toBe("Bottega · Desk");
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

/** A bare HTTP server on a socket of its own, answering with `handle`. */
const serveRaw = <E, R>(
  handle: (
    request: HttpServerRequest.HttpServerRequest,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) =>
  Layer.build(Layer.fresh(NodeHttpServer.layerTest)).pipe(
    Effect.flatMap((server) =>
      Effect.gen(function* () {
        yield* HttpServer.serve(Effect.flatMap(HttpServerRequest.HttpServerRequest, handle)).pipe(
          Layer.build,
        );
        const address = (yield* HttpServer.HttpServer).address;
        if (address._tag === "UnixPathAddress") return yield* Effect.die("expected a TCP address");
        return `http://127.0.0.1:${address.port}`;
      }).pipe(Effect.provideContext(server)),
    ),
  );

it.effect("never follows a peer's redirect with the pairing code", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const received = yield* Ref.make<ReadonlyArray<string>>([]);
      const elsewhere = yield* serveRaw((request) =>
        Ref.update(received, (seen) => [...seen, `${request.method} ${request.url}`]).pipe(
          Effect.as(HttpServerResponse.empty({ status: 404 })),
        ),
      );
      // Answers as B, then sends every linking request on to another address.
      const front = yield* serveRaw((request) =>
        request.url.startsWith("/.well-known/t3/environment")
          ? HttpClient.get(`${b.url}${request.url}`).pipe(
              Effect.flatMap((response) => response.text),
              Effect.map((body) =>
                HttpServerResponse.text(body, { contentType: "application/json" }),
              ),
              Effect.provide(FetchHttpClient.layer),
              Effect.orDie,
            )
          : Effect.succeed(
              HttpServerResponse.empty({
                status: 307,
                headers: { location: `${elsewhere}${request.url}` },
              }),
            ),
      );
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links
        .link({ url: front, pairingCode: pairing.credential, access: "auto" })
        .pipe(Effect.flip);
      expect(yield* Ref.get(received)).toEqual([]);
      expect(yield* a.links.list).toEqual([]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("never sends a link's token to an address that stops answering as that peer", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({ url: b.url, pairingCode: pairing.credential, access: "auto" });
      yield* probe(a);
      expect((yield* Ref.get(b.bearers)).length).toBeGreaterThan(0);

      // The address now answers as another environment, as a reused LAN address would.
      yield* Ref.set(b.descriptor, descriptorOf("environment-impostor", "Impostor"));
      yield* Ref.set(b.bearers, []);
      const failed = yield* probe(a).pipe(Effect.flip);
      expect(failed.message).toContain("Box did not answer");
      expect(yield* Ref.get(b.bearers)).toEqual([]);
      expect((yield* a.links.list).map((link) => link.status)).toEqual(["unreachable"]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("lists a peer asleep at every address as unreachable within one probe budget", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      // Another address of the same machine, asleep too.
      const wake = yield* Deferred.make<void>();
      const elsewhere = yield* serveRaw(() =>
        Deferred.await(wake).pipe(Effect.as(HttpServerResponse.empty({ status: 503 }))),
      );
      yield* Effect.addFinalizer(() => Deferred.succeed(wake, undefined));
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({
        url: b.url,
        alternateUrls: [elsewhere],
        pairingCode: pairing.credential,
        access: "auto",
      });

      yield* Ref.set(b.asleep, true);
      const listing = yield* a.links.list.pipe(Effect.forkScoped);
      yield* Queue.take(b.unanswered);
      yield* TestClock.adjust(Duration.seconds(3));
      const listed = yield* Fiber.join(listing);
      expect(listed.map((link) => link.status)).toEqual(["unreachable"]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

/** The served peer's address under a host name that is not this machine's own `localhost`. */
const byHostName = (peer: ServedPeer) => peer.url.replace("127.0.0.1", "localhost.");

const LOOPBACK = [{ address: "127.0.0.1", family: 4 }];

/** The served peer's address under another host name, which the test's resolver decides. */
const underName = (peer: ServedPeer, host: string) => peer.url.replace("127.0.0.1", host);

/** One more link, listed under `label`, to an environment whose only address is `url`. */
const linkAlso = (a: Effect.Success<ReturnType<typeof makeA>>, url: string, label: string) => a.sql`
  INSERT INTO peer_environment_links (
    environment_id, secret_name, label, urls_json, access, linked_at, expires_at,
    last_reached_at, last_error, fenced
  )
  SELECT ${`environment-${label}`}, secret_name, ${label}, ${JSON.stringify([url])}, access,
    linked_at, expires_at, last_reached_at, last_error, fenced
  FROM peer_environment_links WHERE environment_id = ${box.environmentId}
`;

it.effect("reaches a peer saved under a host name while other peers' names do not resolve", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const slow = Array.from({ length: 8 }, (_, index) => `asleep-${index}.tailnet.ts.net`);
      const stalled = new Map<string, (addresses: typeof LOOPBACK) => void>();
      const allStalled = yield* Deferred.make<void>();
      const a = yield* makeA(laptop).pipe(
        Effect.provideService(PeerNameLookup.Resolver, {
          concurrent: 32,
          lookup: (host) =>
            slow.includes(host)
              ? new Promise((resolve) => {
                  stalled.set(host, resolve);
                  if (stalled.size === slow.length) Deferred.doneUnsafe(allStalled, Effect.void);
                })
              : Promise.resolve(LOOPBACK),
        }),
      );
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({ url: b.url, pairingCode: pairing.credential, access: "auto" });
      yield* a.sql`
        UPDATE peer_environment_links SET urls_json = ${JSON.stringify([byHostName(b)])}
      `;
      // Eight more links, listed before Box, whose names the resolver does not answer.
      for (const [index, host] of slow.entries()) {
        yield* linkAlso(a, underName(b, host), `A sleeper ${index}`);
      }

      const listing = yield* a.links.list.pipe(Effect.forkScoped);
      yield* Deferred.await(allStalled);
      // A call goes through while all eight lookups are still held.
      expect((yield* probe(a)).caller).toContain("Laptop");
      // The resolver answers at last, with an address where another environment lives.
      for (const resolve of stalled.values()) resolve(LOOPBACK);
      const listed = yield* Fiber.join(listing);
      expect(listed.map((link) => link.status)).toEqual([
        ...slow.map(() => "unreachable"),
        "reachable",
      ]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("reaches a peer by host name while unseen slow names are held and more names queue", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const aliases = Array.from({ length: 8 }, (_, index) => `box-${index}.tailnet.ts.net`);
      const lookedUp: Array<string> = [];
      const sleepers = ["asleep-a.tailnet.ts.net", "asleep-b.tailnet.ts.net"];
      const release: Array<(addresses: typeof LOOPBACK) => void> = [];
      const stalled = yield* Deferred.make<void>();
      const a = yield* makeA(laptop).pipe(
        Effect.provideService(PeerNameLookup.Resolver, {
          concurrent: 3,
          lookup: (host) => {
            lookedUp.push(host);
            if (!sleepers.includes(host)) return Promise.resolve(LOOPBACK);
            return new Promise((resolve) => {
              release.push(resolve);
              if (release.length === sleepers.length) Deferred.doneUnsafe(stalled, Effect.void);
            });
          },
        }),
      );
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({ url: b.url, pairingCode: pairing.credential, access: "auto" });
      // More names than may be looked up at once, all of them Box's. Its session uses the first.
      yield* a.sql`
        UPDATE peer_environment_links
        SET urls_json = ${JSON.stringify([byHostName(b), ...aliases.map((host) => underName(b, host))])}
      `;
      for (const [index, host] of sleepers.entries()) {
        yield* linkAlso(a, underName(b, host), `A sleeper ${index}`);
      }

      const listing = yield* a.links.list.pipe(Effect.forkScoped);
      yield* Deferred.await(stalled);
      // The sleepers hold two of the three slots; the calls to Box queue for the third.
      expect((yield* probe(a)).caller).toContain("Laptop");
      expect(lookedUp).toEqual(expect.arrayContaining([...aliases, "localhost."]));
      for (const resolve of release) resolve(LOOPBACK);
      const listed = yield* Fiber.join(listing);
      expect(listed.map((link) => link.status)).toEqual([
        "unreachable",
        "unreachable",
        "reachable",
      ]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("lists a peer as reachable at another address while its first one sleeps", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const described = yield* HttpClient.get(`${b.url}/.well-known/t3/environment`).pipe(
        Effect.flatMap((response) => response.text),
        Effect.provide(FetchHttpClient.layer),
      );
      // bottega: A descriptor alone is not evidence of authorization.
      const elsewhere = yield* serveRaw((request) =>
        Effect.succeed(
          request.url === "/api/peer-link/check"
            ? HttpServerResponse.jsonUnsafe({
                sourceEnvironmentId: laptop.environmentId,
                targetEnvironmentId: box.environmentId,
                access: "auto",
              })
            : HttpServerResponse.text(described, { contentType: "application/json" }),
        ),
      );
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({
        url: b.url,
        alternateUrls: [elsewhere],
        pairingCode: pairing.credential,
        access: "auto",
      });

      yield* Ref.set(b.asleep, true);
      expect((yield* a.links.list).map((link) => link.status)).toEqual(["reachable"]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("resolves a link at its answering address without waiting out a sleeping first", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const described = yield* HttpClient.get(`${b.url}/.well-known/t3/environment`).pipe(
        Effect.flatMap((response) => response.text),
        Effect.provide(FetchHttpClient.layer),
      );
      // bottega: The alternate address must also confirm the original grant.
      const elsewhere = yield* serveRaw((request) =>
        Effect.succeed(
          request.url === "/api/peer-link/check"
            ? HttpServerResponse.jsonUnsafe({
                sourceEnvironmentId: laptop.environmentId,
                targetEnvironmentId: box.environmentId,
                access: "auto",
              })
            : HttpServerResponse.text(described, { contentType: "application/json" }),
        ),
      );
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({
        url: b.url,
        alternateUrls: [elsewhere],
        pairingCode: pairing.credential,
        access: "auto",
      });

      yield* Ref.set(b.asleep, true);
      const first = yield* a.links.resolve(box.environmentId).pipe(Effect.forkScoped);
      yield* Queue.take(b.unanswered);
      expect((yield* Fiber.join(first)).url).toBe(elsewhere);

      // The clock no longer moves: a resolve that probes the sleeping address first never returns.
      expect((yield* a.links.resolve(box.environmentId)).url).toBe(elsewhere);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect("tells the agent to link again once the peer revokes the link or it expires", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const b = yield* serveB(box);
      const a = yield* makeA(laptop);
      const pairing = yield* b.auth.issuePairingCredential();
      yield* a.links.link({ url: b.url, pairingCode: pairing.credential, access: "auto" });
      yield* probe(a);

      const [session] = yield* linkedSessions(b);
      yield* b.auth.revokeSession(session!.sessionId);
      const revoked = yield* probe(a).pipe(Effect.flip);
      expect(revoked.code).toBe("capability_denied");
      expect(revoked.message).toContain("revoked there");

      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "auto",
      });
      // A link made with a peer that later answers without the fence, as
      // one made before the fence or a peer moved back to such a version.
      yield* Ref.set(b.descriptor, descriptorOf("environment-box", "Box", { linkFence: false }));
      yield* Ref.set(b.bearers, []);
      const unfenced = yield* probe(a).pipe(Effect.flip);
      expect(unfenced.code).toBe("capability_denied");
      expect(unfenced.message).toContain("cannot keep a linked agent's limits");
      expect(yield* Ref.get(b.bearers)).toEqual([]);
      yield* Ref.set(b.descriptor, box);

      // A link stored before links were marked: its session there is not a
      // link's, so the peer would not fence its work even though it can.
      yield* a.sql`UPDATE peer_environment_links SET fenced = 0`;
      // Linking again is its only way back, as for an expired link.
      expect((yield* a.links.list).map((link) => link.status)).toEqual(["expired"]);
      const legacy = yield* probe(a).pipe(Effect.flip);
      expect(legacy.code).toBe("capability_denied");
      expect(legacy.message).toContain("Link it again");
      expect(yield* Ref.get(b.bearers)).toEqual([]);
      yield* a.links.link({
        url: b.url,
        pairingCode: (yield* b.auth.issuePairingCredential()).credential,
        access: "auto",
      });
      yield* probe(a);

      yield* TestClock.adjust(Duration.days(31));
      expect((yield* a.links.list).map((link) => link.status)).toEqual(["expired"]);
      expect(yield* a.links.names).toEqual([]);
      yield* Ref.set(b.bearers, []);
      const expired = yield* probe(a).pipe(Effect.flip);
      expect(expired.code).toBe("capability_denied");
      expect(expired.message).toContain("expired");
      expect(yield* Ref.get(b.bearers)).toEqual([]);
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect(
  "refuses to link itself, plain http that could leave the private network, or a peer that cannot hold a linked agent to its limits",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const b = yield* serveB(
          descriptorOf("environment-box", "Box", { mcpModeLimitHeader: false }),
        );
        const a = yield* makeA(laptop);
        const pairing = yield* b.auth.issuePairingCredential();
        const older = yield* a.links
          .link({ url: b.url, pairingCode: pairing.credential, access: "auto" })
          .pipe(Effect.flip);
        expect(older.reason).toBe("incompatible");
        // Nor one whose link's work could reach the user's own threads there.
        yield* Ref.set(b.descriptor, descriptorOf("environment-box", "Box", { linkFence: false }));
        const unfenced = yield* a.links
          .link({ url: b.url, pairingCode: pairing.credential, access: "auto" })
          .pipe(Effect.flip);
        expect(unfenced.reason).toBe("incompatible");

        // Plain http to a public address would carry the code and token in clear.
        const exposed = yield* a.links
          .link({
            url: "http://203.0.113.7:3773",
            pairingCode: pairing.credential,
            access: "auto",
          })
          .pipe(Effect.flip);
        expect(exposed.message).toContain("plain http");
        const exposedAlternate = yield* a.links
          .link({
            url: b.url,
            alternateUrls: ["http://203.0.113.7:3773"],
            pairingCode: pairing.credential,
            access: "auto",
          })
          .pipe(Effect.flip);
        expect(exposedAlternate.message).toContain("plain http");
        // A name can resolve to a public address; CGNAT, link-local and
        // IPv4-mapped IPv6 are not private LAN IPv4 literals.
        for (const url of [
          "http://box.local:3773",
          "http://100.100.1.2:3773",
          "http://169.254.169.254:3773",
          "http://[::ffff:192.168.1.20]:3773",
        ]) {
          const refused = yield* a.links
            .link({ url, pairingCode: pairing.credential, access: "auto" })
            .pipe(Effect.flip);
          expect(refused.message).toContain("plain http");
        }

        yield* Ref.set(b.descriptor, laptop);
        const self = yield* a.links
          .link({ url: b.url, pairingCode: pairing.credential, access: "auto" })
          .pipe(Effect.flip);
        expect(self.reason).toBe("self");
        // Neither attempt spent the pairing code on a session.
        expect(yield* linkedSessions(b)).toEqual([]);
      }),
    ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect(
  "links over plain http on a private network, but never downgrades an encrypted route or link onto it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const b = yield* serveB(box);
        const asleepEncrypted = yield* serveApart(box);
        const port = new URL(b.url).port;
        const lan = `http://192.168.1.20:${port}`;
        const lanRequests = yield* Ref.make(0);
        const tokenAsked = yield* Queue.unbounded<void>();
        const tokenGate = yield* Ref.make(Effect.void);
        const a = yield* makeA(
          laptop,
          undefined,
          layerRouteHostToLoopback("192.168.1.20", (path) =>
            Effect.gen(function* () {
              yield* Ref.update(lanRequests, (count) => count + 1);
              if (path !== "/oauth/mcp/token") return;
              yield* Queue.offer(tokenAsked, undefined);
              yield* yield* Ref.get(tokenGate);
            }),
          ),
        );

        // Duplicate spellings deduplicate before probing, and own-loopback
        // alternates are never kept alongside a remote LAN address.
        yield* Ref.set(b.probes, 0);
        const linked = yield* a.links.link({
          url: lan,
          alternateUrls: [`${lan}/`, `http://localhost:${port}`],
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
        expect(linked.urls).toEqual([lan]);
        expect(yield* Ref.get(b.probes)).toBe(1);
        yield* probe(a);
        expect((yield* Ref.get(b.bearers)).length).toBeGreaterThan(0);

        // If an encrypted address is offered and unreachable, never silently fall
        // back to plain http or send the fresh pairing code there.
        const sessionsBeforeFallback = (yield* linkedSessions(b)).length;
        yield* Ref.set(b.probes, 0);
        yield* Ref.set(asleepEncrypted.asleep, true);
        const fallbackAttempt = yield* a.links
          .link({
            url: asleepEncrypted.url,
            alternateUrls: [lan],
            pairingCode: (yield* b.auth.issuePairingCredential()).credential,
            access: "auto",
            expectedEnvironmentId: box.environmentId,
          })
          .pipe(Effect.flip, Effect.forkScoped);
        yield* Queue.take(asleepEncrypted.unanswered);
        yield* TestClock.adjust(Duration.seconds(3));
        const refusedFallback = yield* Fiber.join(fallbackAttempt);
        expect(refusedFallback.reason).toBe("unreachable");
        expect(refusedFallback.message).toContain("Refused to fall back to plain http");
        expect(yield* Ref.get(b.probes)).toBe(0);
        expect((yield* linkedSessions(b)).length).toBe(sessionsBeforeFallback);

        // Upgrading a LAN link when an encrypted address answers drops the LAN route,
        // and ends the old session without sending its token there again.
        yield* Ref.set(lanRequests, 0);
        const upgraded = yield* a.links.link({
          url: lan,
          alternateUrls: [b.url],
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
          expectedEnvironmentId: box.environmentId,
        });
        expect(upgraded.urls).toEqual([b.url]);
        expect(yield* Ref.get(lanRequests)).toBe(0);
        expect((yield* linkedSessions(b)).length).toBe(1);
        expect((yield* a.links.resolve(box.environmentId)).url).toBe(b.url);

        // Renewing an encrypted link over plain http is refused even when
        // expectedEnvironmentId is supplied or the link has expired, leaving
        // the stored encrypted link intact until forgotten.
        const sessionsBeforeDowngrade = (yield* linkedSessions(b)).length;
        const refusedDowngrade = yield* a.links
          .link({
            url: lan,
            pairingCode: (yield* b.auth.issuePairingCredential()).credential,
            access: "auto",
            expectedEnvironmentId: box.environmentId,
          })
          .pipe(Effect.flip);
        expect(refusedDowngrade.reason).toBe("pairing_rejected");
        expect(refusedDowngrade.message).toContain("already linked over an encrypted address");
        expect((yield* linkedSessions(b)).length).toBe(sessionsBeforeDowngrade);
        expect(Option.getOrUndefined(yield* a.links.get(box.environmentId))?.urls).toEqual([b.url]);

        yield* TestClock.adjust(Duration.days(31));
        const refusedExpiredDowngrade = yield* a.links
          .link({
            url: lan,
            pairingCode: (yield* b.auth.issuePairingCredential()).credential,
            access: "auto",
            expectedEnvironmentId: box.environmentId,
          })
          .pipe(Effect.flip);
        expect(refusedExpiredDowngrade.reason).toBe("pairing_rejected");
        expect(refusedExpiredDowngrade.message).toContain(
          "already linked over an encrypted address",
        );
        expect(yield* linkedSessions(b)).toEqual([]);
        expect(Option.getOrUndefined(yield* a.links.get(box.environmentId))?.urls).toEqual([b.url]);

        // Typed encrypted primary drops a LAN alternate and keeps a local tunnel.
        const encryptedPrimary = yield* a.links.link({
          url: b.url,
          alternateUrls: [lan, `http://localhost:${port}`],
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
        // bottega: Unverified alternates stay in candidate_urls_json until the peer confirms the grant there.
        expect(encryptedPrimary.urls).toEqual([b.url]);
        expect(
          yield* a.sql<{ readonly candidate_urls_json: string }>`
            SELECT candidate_urls_json FROM peer_environment_links WHERE environment_id = ${box.environmentId}
          `,
        ).toEqual([{ candidate_urls_json: JSON.stringify([`http://localhost:${port}`]) }]);

        // Renewing ends the old session without offering its token to an alternate.
        yield* Ref.set(asleepEncrypted.probes, 0);
        yield* a.links.link({
          url: b.url,
          alternateUrls: [asleepEncrypted.url],
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
        expect(yield* Ref.get(asleepEncrypted.probes)).toBe(0);
        expect((yield* linkedSessions(b)).length).toBe(1);

        // An encrypted alternate is used even when the LAN address typed first is offline.
        yield* a.links.unlink(box.environmentId);
        const typed = yield* a.links.link({
          url: "http://192.168.1.99:3773",
          alternateUrls: [b.url],
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
        expect(typed.urls).toEqual([b.url]);

        // An encrypted link that lands while a LAN one is signing in is not replaced by it.
        yield* a.links.unlink(box.environmentId);
        yield* Queue.clear(tokenAsked);
        const release = yield* Deferred.make<void>();
        yield* Ref.set(tokenGate, Deferred.await(release));
        const racing = yield* a.links
          .link({
            url: lan,
            pairingCode: (yield* b.auth.issuePairingCredential()).credential,
            access: "auto",
          })
          .pipe(Effect.flip, Effect.forkScoped);
        yield* Queue.take(tokenAsked);
        yield* a.links.link({
          url: b.url,
          pairingCode: (yield* b.auth.issuePairingCredential()).credential,
          access: "auto",
        });
        yield* Ref.set(lanRequests, 0);
        yield* Deferred.succeed(release, undefined);
        expect((yield* Fiber.join(racing)).message).toContain("did not replace it");
        expect(yield* Ref.get(lanRequests)).toBe(0);
        expect(Option.getOrUndefined(yield* a.links.get(box.environmentId))?.urls).toEqual([b.url]);
        expect((yield* linkedSessions(b)).length).toBe(1);
      }),
    ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.effect(
  "linking a picked machine skips an address that answers as another, and never signs in there",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const impostor = yield* serveApart(descriptorOf("environment-impostor", "Impostor"));
        const b = yield* serveB(box);
        const a = yield* makeA(laptop);
        const pairing = yield* b.auth.issuePairingCredential();
        const linked = yield* a.links.link({
          url: impostor.url,
          alternateUrls: [b.url],
          pairingCode: pairing.credential,
          access: "auto",
          expectedEnvironmentId: box.environmentId,
        });
        expect(linked).toMatchObject({ environmentId: box.environmentId, urls: [b.url] });
        // A picked machine is never linked at this machine's own loopback.
        const own = yield* a.links
          .link({
            url: b.url.replace("127.0.0.1", "localhost"),
            pairingCode: pairing.credential,
            access: "auto",
            expectedEnvironmentId: box.environmentId,
          })
          .pipe(Effect.flip);
        expect(own.message).toContain("is this machine");
        yield* probe(a);
        expect(yield* linkedSessions(impostor)).toEqual([]);
        expect(yield* Ref.get(impostor.bearers)).toEqual([]);
        expect((yield* linkedSessions(b)).length).toBe(1);

        // An address alone that answers as the linked box never takes over its link.
        yield* Ref.set(impostor.descriptor, box);
        const second = yield* impostor.auth.issuePairingCredential();
        const taken = yield* a.links
          .link({ url: impostor.url, pairingCode: second.credential, access: "auto" })
          .pipe(Effect.flip);
        expect(taken.message).toContain("already linked");
        expect(yield* linkedSessions(impostor)).toEqual([]);
        expect(Option.getOrUndefined(yield* a.links.get(box.environmentId))?.urls).toEqual([b.url]);
        // The address the link already has still renews it, and downgrading revokes the superseded session.
        // bottega: Verify access replacement revokes the old full-access token on the receiver.
        const previousBearer = (yield* Ref.get(b.bearers)).at(-1);
        expect(previousBearer).toBeDefined();
        const renewal = yield* b.auth.issuePairingCredential();
        const downgraded = yield* a.links.link({
          url: b.url,
          pairingCode: renewal.credential,
          access: "read-only",
        });
        expect(downgraded).toMatchObject({
          urls: [b.url],
          access: "read-only",
          previousRevoked: true,
          lastError: null,
        });
        expect((yield* linkedSessions(b)).length).toBe(1);
        const http = yield* HttpClient.HttpClient;
        const oldTokenStatus = yield* http
          .post(`${b.url}/mcp`, {
            headers: {
              authorization: previousBearer!,
              "content-type": "application/json",
            },
            body: HttpBody.jsonUnsafe({}),
          })
          .pipe(Effect.map((response) => response.status));
        expect(oldTokenStatus).toBe(401);
        // If the superseded token cannot be read/revoked, link replacement surfaces incomplete revocation.
        const storedBeforeSecondRenewal = yield* a.sql<{ secret_name: string }>`
          SELECT secret_name FROM peer_environment_links WHERE environment_id = ${box.environmentId}
        `;
        expect(storedBeforeSecondRenewal.length).toBe(1);
        yield* a.sql`
          UPDATE peer_environment_links
          SET secret_name = 'missing-superseded-secret'
          WHERE environment_id = ${box.environmentId}
        `;
        const secondRenewal = yield* b.auth.issuePairingCredential();
        const incomplete = yield* a.links.link({
          url: b.url,
          pairingCode: secondRenewal.credential,
          access: "approval-required",
        });
        expect(incomplete).toMatchObject({
          urls: [b.url],
          access: "approval-required",
          previousRevoked: false,
        });
        expect(incomplete.lastError).toContain("could not be revoked");
        // bottega: A successful call or check cannot prove an older session was revoked.
        yield* probe(a);
        expect((yield* a.links.list)[0]?.lastError).toBe(incomplete.lastError);

        // Concurrent replacements serialize row swaps so both displaced tokens are revoked and
        // only the surviving grant remains active on B.
        for (const session of yield* linkedSessions(b)) {
          yield* b.auth.revokeSession(session.sessionId);
        }
        const baseCode = yield* b.auth.issuePairingCredential();
        yield* a.links.link({
          url: b.url,
          pairingCode: baseCode.credential,
          access: "full-access",
        });
        const [code1, code2] = yield* Effect.all([
          b.auth.issuePairingCredential(),
          b.auth.issuePairingCredential(),
        ]);
        const concurrentResults = yield* Effect.all(
          [
            a.links.link({ url: b.url, pairingCode: code1.credential, access: "read-only" }),
            a.links.link({
              url: b.url,
              pairingCode: code2.credential,
              access: "approval-required",
            }),
          ],
          { concurrency: "unbounded" },
        );
        expect(concurrentResults.every((item) => item.previousRevoked === true)).toBe(true);
        expect((yield* linkedSessions(b)).length).toBe(1);
        const surviving = yield* probe(a);
        expect(surviving.caller).toBe("Bottega · Laptop");
      }),
    ).pipe(Effect.provide(Layer.merge(NodeHttpServer.layerTest, FetchHttpClient.layer))),
);
