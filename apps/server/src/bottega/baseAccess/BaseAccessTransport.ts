/**
 * [INPUT]: The server secret store, pinned peer identities and the host replay ledger.
 * [OUTPUT]: Authenticated Base packets for direct LAN, tailnet and HTTPS routes.
 * [POS]: Endpoints share cryptography with the client but accept different audiences.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { parse, encode, authenticate } from "./codec.ts";
import {
  basePath,
  envelopeLimit,
  generateBaseKeys,
  identifyBase,
  openBase,
  parseBaseEnvelope,
  sealBase,
  type BaseIdentity,
  type BaseKeys,
  type BasePrincipal,
  type BasePurpose,
} from "@t3tools/shared/bottega/baseEnvelope";
import { isLocalLoopbackHost, isTailnetHost } from "@t3tools/shared/hostClassification";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Stream from "effect/Stream";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";

export const basePrincipal = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const id = yield* (yield* ServerEnvironment.ServerEnvironmentIdentity).getEnvironmentId;
  const slot = "base-access-v1";
  const stored = yield* secrets.get(slot);
  const privateKeys: BaseKeys = Option.isSome(stored)
    ? parse(new TextDecoder().decode(stored.value))
    : yield* authenticate(generateBaseKeys);
  if (Option.isNone(stored))
    yield* secrets.create(slot, new TextEncoder().encode(encode(privateKeys)));
  return { privateKeys, identity: yield* authenticate(() => identifyBase(id, privateKeys)) };
});

export function baseRoute(origin: string) {
  const url = URL.parse(origin);
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    isLocalLoopbackHost(url.hostname) ||
    url.hostname === "0.0.0.0" ||
    url.hostname === "[::]"
  )
    return null;
  const lan = /^(?:10\.\d+|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+$/u.test(url.hostname);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && (lan || isTailnetHost(url.hostname)))
  )
    return null;
  return new URL(basePath, url.origin);
}

export function baseOrigins(endpoints: readonly string[], hostname?: string | null) {
  const direct = new Set<string>();
  for (const origin of endpoints) {
    const route = baseRoute(origin);
    if (route) direct.add(route.origin + "/");
  }
  const tunnel =
    hostname && /^[a-z0-9.-]+$/iu.test(hostname) ? baseRoute(`https://${hostname}/`) : null;
  if (!tunnel) return [...direct].slice(0, 8);
  const fallback = tunnel.origin + "/";
  direct.delete(fallback);
  return [...[...direct].slice(0, 7), fallback];
}

export const makeTransport = Effect.fn("BaseAccess.transport")(function* (self: BasePrincipal) {
  const sql = yield* SqlClient.SqlClient;
  const receive = Effect.fn("BaseAccess.receive")(function* (
    peer: BaseIdentity,
    raw: string,
    expected: Omit<Parameters<typeof openBase>[3], "now">,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const message = yield* authenticate(() =>
      openBase(self, peer, parseBaseEnvelope(raw), { ...expected, now }),
    );
    yield* sql`DELETE FROM bottega_base_nonces WHERE expires <= ${now}`;
    const inserted =
      yield* sql`INSERT OR IGNORE INTO bottega_base_nonces VALUES(${message.from},${message.nonce},${message.expires}) RETURNING nonce`;
    if (!inserted.length) return yield* Effect.fail("replayed" as const);
    return message;
  });
  const send = Effect.fn("BaseAccess.send")(function* (
    peer: BaseIdentity,
    purpose: BasePurpose,
    direction: "request" | "response",
    requestId: string,
    data: unknown,
  ) {
    const now = yield* Clock.currentTimeMillis;
    return yield* authenticate(async () =>
      encode(await sealBase(self, peer, purpose, direction, requestId, data, now)),
    );
  });
  const exchange = Effect.fn("BaseAccess.exchange")(function* (
    peer: BaseIdentity,
    origin: string,
    purpose: Exclude<BasePurpose, "client" | "writeIntent">,
    data: unknown,
  ) {
    const route = baseRoute(origin);
    if (route === null || peer.id === self.identity.id)
      return yield* Effect.fail("untrusted_route" as const);
    const requestId = SecureRandom.uuidV4Unsafe();
    const body = yield* send(peer, purpose, "request", requestId, data);
    const raw = yield* postEnvelope(route, body);

    return (yield* receive(peer, raw, { direction: "response", purposes: [purpose], requestId }))
      .data;
  });
  const throughSource = Effect.fn("BaseAccess.throughSource")(function* <E>(
    peer: BaseIdentity,
    purpose: BasePurpose,
    data: unknown,
    post: (raw: string) => Effect.Effect<string, E>,
  ) {
    const requestId = SecureRandom.uuidV4Unsafe();
    const body = yield* send(peer, purpose, "request", requestId, data);
    const raw = yield* post(body);
    return (yield* receive(peer, raw, { direction: "response", purposes: [purpose], requestId }))
      .data;
  });
  return { identity: self.identity, send, receive, exchange, throughSource };
});

// The dedicated transport rejects redirects and stops reading at the encrypted frame limit.
const postEnvelope = Effect.fn("BaseAccess.postEnvelope")(
  function* (route: URL, body: string) {
    const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
    const request = HttpClientRequest.post(route).pipe(
      HttpClientRequest.bodyText(body, "application/jose+json"),
    );
    const response = yield* client.execute(request);
    let size = 0;
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    yield* Stream.runForEach(response.stream, (chunk) => {
      size += chunk.byteLength;
      if (size > envelopeLimit) return Effect.fail("too_large" as const);
      chunks.push(decoder.decode(chunk, { stream: true }));
      return Effect.void;
    });
    return chunks.join("") + decoder.decode();
  },
  Effect.provideService(FetchHttpClient.RequestInit, {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  }),
  Effect.provide(FetchHttpClient.layer),
  Effect.timeout("12 seconds"),
);
