/**
 * [INPUT]: Local service rendezvous for two independently pinned channels.
 * [OUTPUT]: Delivery once, channel isolation and cleanup after a lost return path.
 * [POS]: A device connecting from the source side must never claim work for another host.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { makeReturnPath } from "./ReturnPath.ts";

it.effect("offers each request only once to its channel and rejects stale responses", () =>
  Effect.gen(function* () {
    const path = makeReturnPath();
    const ticket = yield* path.wait("one").pipe(Effect.forkChild);
    yield* Effect.yieldNow;
    const call = yield* path.send("one", "signed command").pipe(Effect.forkChild);
    const job = yield* Fiber.join(ticket);
    expect(job?.packet).toBe("signed command");
    expect(yield* path.answer("two", job!.id, "wrong channel")).toBe(false);
    expect(yield* path.answer("one", job!.id, "signed response")).toBe(true);
    expect(yield* path.answer("one", job!.id, "again")).toBe(false);
    expect(yield* Fiber.join(call)).toBe("signed response");
    expect(path.listening("one")).toBe(false);
    const old = yield* path.wait("one").pipe(Effect.forkChild);
    yield* TestClock.adjust("10 seconds");
    expect(yield* Fiber.join(old)).toBeNull();
    expect(path.listening("one")).toBe(false);
  }),
);
