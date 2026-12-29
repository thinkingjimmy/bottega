/**
 * [INPUT]: Independent server keys, a host SQLite replay ledger and encrypted test traffic.
 * [OUTPUT]: Audience, direction, expiry, key change, tamper and replay regression coverage.
 * [POS]: Base transport trust tests without a client or ordinary peer credentials.
 * [PROTOCOL]: Update this header when making changes.
 */
import { authenticate } from "./codec.ts";
import { expect, it } from "@effect/vitest";
import {
  generateBaseKeys,
  identifyBase,
  verifyBaseIdentity,
} from "@t3tools/shared/bottega/baseEnvelope";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Clock from "effect/Clock";
import { sealBase } from "@t3tools/shared/bottega/baseEnvelope";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import { baseOrigins, baseRoute, makeTransport } from "./BaseAccessTransport.ts";

const principal = async (id: string) => {
  const privateKeys = await generateBaseKeys();
  return { privateKeys, identity: await identifyBase(id, privateKeys) };
};

it.effect(
  "binds both directions to pinned peers, a purpose and a single delivery across restarts",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE bottega_base_nonces(sender TEXT,nonce TEXT,expires INTEGER,PRIMARY KEY(sender,nonce))`;
      const [mini, pro, changed] = yield* Effect.promise(() =>
        Promise.all([principal("mini"), principal("pro"), principal("pro")]),
      );
      const sender = yield* makeTransport(mini);
      const receiver = yield* makeTransport(pro);
      const raw = yield* sender.send(pro.identity, "query", "request", "r1", {
        filter: "private-filter",
      });
      const at = yield* Clock.currentTimeMillis;
      const ahead = yield* Effect.promise(() =>
        sealBase(mini, pro.identity, "client", "request", "device", { op: "connect" }, at + 26_000),
      );
      expect(
        (yield* receiver.receive(mini.identity, JSON.stringify(ahead), {
          direction: "request",
          purposes: ["client"],
        })).data,
      ).toEqual({ op: "connect" });
      const invalidTime = yield* Effect.promise(() =>
        sealBase(mini, pro.identity, "client", "request", "device", { op: "connect" }, at + 31_000),
      );
      expect(
        yield* Effect.isFailure(
          receiver.receive(mini.identity, JSON.stringify(invalidTime), {
            direction: "request",
            purposes: ["client"],
          }),
        ),
      ).toBe(true);
      expect(raw).not.toMatch(/private-filter|mini|pro"|query/);
      const expected = { direction: "request", purposes: ["query"] } as const;
      expect(
        yield* Effect.isFailure(
          authenticate(() => verifyBaseIdentity(changed.identity, pro.identity.fingerprint)),
        ),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(
          receiver.receive(mini.identity, raw, { ...expected, purposes: ["client"] }),
        ),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(
          receiver.receive(mini.identity, raw, { ...expected, direction: "response" }),
        ),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(
          receiver.receive(mini.identity, raw, { ...expected, requestId: "r2" }),
        ),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(
          (yield* makeTransport(changed)).receive(mini.identity, raw, expected),
        ),
      ).toBe(true);
      const tampered = JSON.parse(raw);
      tampered.ciphertext = tampered.ciphertext.slice(0, -6) + "AAAAAA";
      expect(
        yield* Effect.isFailure(
          receiver.receive(mini.identity, JSON.stringify(tampered), expected),
        ),
      ).toBe(true);
      expect((yield* receiver.receive(mini.identity, raw, expected)).data).toEqual({
        filter: "private-filter",
      });
      expect(
        yield* Effect.isFailure((yield* makeTransport(pro)).receive(mini.identity, raw, expected)),
      ).toBe(true);
      const reply = yield* receiver.send(mini.identity, "query", "response", "r1", {
        body: "untrusted material",
      });
      expect(reply).not.toContain("untrusted material");
      yield* TestClock.adjust("61 seconds");
      expect(
        yield* Effect.isFailure(
          sender.receive(pro.identity, reply, {
            ...expected,
            direction: "response",
            requestId: "r1",
          }),
        ),
      ).toBe(true);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);

it("does not route cross-device messages to loopback, credentials, arbitrary paths or public HTTP", () => {
  for (const origin of [
    "http://localhost",
    "https://127.0.0.1",
    "http://example.org",
    "https://name@example.org",
    "https://example.org/mcp",
    "http://169.254.1.1",
  ])
    expect(baseRoute(origin)).toBeNull();
  expect(baseRoute("https://example.org")?.pathname).toBe("/api/bottega/base-access/v1");
});

it("keeps a verified tunnel available alongside direct origins without admitting arbitrary paths", () => {
  const lan = "http://192.168.1.2:4884/";
  const tunnel = "https://attached.example.org/";
  const endpoints = [lan, lan, "http://localhost/", "https://example.org/private"];
  expect(baseOrigins(endpoints, "attached.example.org")).toEqual([lan, tunnel]);
  expect(baseOrigins(endpoints, "other.example.org/path")).toEqual([lan]);
  expect(
    baseOrigins(
      Array.from({ length: 12 }, (_, index) => "http://10.0.0." + (index + 1)),
      "attached.example.org",
    ),
  ).toContain(tunnel);
});
