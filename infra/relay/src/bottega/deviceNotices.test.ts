/**
 * [INPUT]: Migrated in-memory Postgres, two linked hosts and independently versioned revocations.
 * [OUTPUT]: Receipt isolation, stale delivery, cross-host confirmation and cleanup coverage.
 * [POS]: Exercises the relay store without accounts, credentials or a network.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import type { RelayDeviceNoticeRequest } from "@t3tools/contracts/bottega";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import { makePgliteRelayDb } from "../../testkit/PGliteRelayDb.ts";
import { relayEnvironmentLinks, relayAccountDeletions } from "../persistence/schema.ts";
import { deviceNotices, outstanding, revocations } from "./schema.ts";
import { syncDeviceNotice, pruneDeviceNotices } from "./deviceNotices.ts";

it.effect("shares only explicit confirmations and never consumes outstanding revocations", () =>
  Effect.gen(function* () {
    const fixture = yield* makePgliteRelayDb;
    const db = fixture.effectDb;
    const userId = "account";
    const link = (environmentId: string) => ({
      userId,
      environmentId,
      environmentPublicKey: environmentId,
      managedTunnelsEnabled: true,
      endpointHttpBaseUrl: "https://example.test",
      endpointWsBaseUrl: "wss://example.test",
      endpointProviderKind: "cloudflare_tunnel",
      createdAt: "1970-01-01T00:00:00.000Z",
      updatedAt: "1970-01-01T00:00:00.000Z",
    });
    yield* db.insert(relayEnvironmentLinks).values([link("one"), link("two")]);
    const login = { userId, proofKeyThumbprint: "k".repeat(43), signInId: "a".repeat(32) };
    const event = { ...login, eventId: "1".repeat(32), occurredAt: 100, reauthorized: false };
    const other = { ...event, eventId: "2".repeat(32) };
    const send = (
      environmentId: string,
      action: RelayDeviceNoticeRequest["action"],
      payload = event,
      environmentPublicKey = environmentId,
    ) =>
      syncDeviceNotice({ environmentId, environmentPublicKey }, { ...payload, action }).pipe(
        Effect.provide(fixture.layer),
        Effect.map((reply) => reply.status),
      );
    const inspect = syncDeviceNotice(
      { environmentId: "one", environmentPublicKey: "one" },
      { ...event, action: "inspect" },
    ).pipe(Effect.provide(fixture.layer));
    yield* TestClock.setTime(100);
    expect(yield* send("one", "confirm", event, "wrong")).toBe("unavailable");
    expect(yield* send("one", "read", { ...event, userId: "other" })).toBe("unavailable");
    expect(yield* send("one", "read")).toBe("read");
    expect((yield* inspect).confirmed).not.toBe(true);
    expect(yield* send("two", "inspect", other)).toBe("unread");
    expect(yield* send("one", "inspect", other)).toBe("unread");
    expect(yield* send("one", "confirm")).toBe("read");
    yield* send("one", "read");
    expect(yield* inspect).toMatchObject({ status: "read", confirmed: true, canConfirm: false });
    expect(yield* send("two", "inspect", other)).toBe("recognized");
    expect(yield* send("two", "inspect", { ...other, reauthorized: true })).toBe("unread");
    expect(yield* send("two", "inspect", { ...other, signInId: "b".repeat(32) })).toBe("unread");
    expect(yield* send("two", "inspect", { ...other, proofKeyThumbprint: "z".repeat(43) })).toBe(
      "unread",
    );
    yield* db
      .update(relayEnvironmentLinks)
      .set({ revokedAt: "1970-01-01T00:00:00.100Z" })
      .where(eq(relayEnvironmentLinks.environmentId, "one"));
    expect(yield* send("two", "inspect", other)).toBe("unread");
    yield* db
      .update(relayEnvironmentLinks)
      .set({ revokedAt: null })
      .where(eq(relayEnvironmentLinks.environmentId, "one"));
    expect(yield* send("one", "forget")).toBe("read");
    expect(yield* send("one", "forget")).toBe("read");
    expect(yield* send("one", "confirm")).toBe("unavailable");
    expect(yield* send("two", "inspect", other)).toBe("unread");
    yield* send("two", "confirm", other);
    yield* db.insert(revocations).values({ ...login, version: 1 });
    yield* db
      .insert(outstanding)
      .values({ userId, version: 1, environmentId: "two", hostKey: "host" });
    expect(yield* send("two", "inspect", other)).toBe("unavailable");
    const prune = pruneDeviceNotices.pipe(Effect.provide(fixture.layer));
    yield* prune;
    expect(yield* db.select().from(deviceNotices)).toHaveLength(0);
    // A replacement key can arrive first on a different computer, before the original reconnects.
    const beforeRotation = { ...event, signInId: "d".repeat(32) };
    yield* send("one", "confirm", beforeRotation);
    yield* TestClock.setTime(200);
    const afterRotation = {
      ...beforeRotation,
      proofKeyThumbprint: "x".repeat(43),
      occurredAt: 200,
    };
    expect(yield* send("two", "inspect", afterRotation)).toBe("unread");
    expect(yield* send("one", "confirm", beforeRotation)).toBe("unavailable");
    expect(yield* send("two", "inspect", { ...beforeRotation, eventId: other.eventId })).toBe(
      "unread",
    );
    const later = { ...event, signInId: "c".repeat(32) };
    yield* send("one", "confirm", later);
    yield* TestClock.adjust("30 days");
    expect(yield* send("one", "inspect", later)).toBe("unavailable");
    yield* prune;
    expect(yield* db.select().from(deviceNotices)).toHaveLength(0);
    const fresh = { ...later, occurredAt: 30 * 86_400_000, eventId: "3".repeat(32) };
    yield* send("one", "confirm", fresh);
    yield* db
      .insert(relayAccountDeletions)
      .values({ userId, requestedAt: "1970-01-01T00:00:00.000Z" });
    expect(yield* send("one", "inspect", fresh)).toBe("unavailable");
    yield* prune;
    expect(yield* db.select().from(deviceNotices)).toHaveLength(0);
    expect(yield* db.select().from(outstanding)).toHaveLength(1);
    expect(yield* db.select().from(revocations)).toHaveLength(1);
  }),
);
