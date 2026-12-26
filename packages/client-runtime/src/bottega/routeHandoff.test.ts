/**
 * [INPUT]: Candidate shell streams beside a live subscription.
 * [OUTPUT]: Regression checks for failed synchronization and invalidated candidates.
 * [POS]: Exercises the read-only handoff barrier independently of transport timing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { checkHandoff, sameHandoffPermissions } from "./routeHandoff.ts";

it("does not replace a healthy session with a different set of permissions", () => {
  const read = { authenticated: true, permissions: ["orchestration:read"] as const };
  const write = {
    authenticated: true,
    permissions: ["orchestration:read", "access:write"] as const,
  };
  expect(sameHandoffPermissions(read, read)).toBe(true);
  expect(sameHandoffPermissions(read, write)).toBe(false);
  expect(sameHandoffPermissions(write, read)).toBe(false);
  expect(sameHandoffPermissions(read, { ...read, authenticated: false })).toBe(false);
});

it.effect("requires a completed replay on the same network before adopting a replacement", () =>
  Effect.gen(function* () {
    const finished = Stream.make({ kind: "synchronized" as const, throughSequence: 12 });
    yield* checkHandoff(finished, 12, Effect.succeed(true));
    for (const candidate of [
      Stream.empty,
      Stream.make({ kind: "snapshot-required" }),
      Stream.make({ kind: "synchronized", throughSequence: 11 }),
      Stream.fail(new Error("sync refused")),
    ]) {
      expect(yield* Effect.isFailure(checkHandoff(candidate, 12, Effect.succeed(true)))).toBe(true);
    }
    expect(yield* Effect.isFailure(checkHandoff(finished, 12, Effect.succeed(false)))).toBe(true);
  }),
);
