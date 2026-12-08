/**
 * [INPUT]: Two clients of a host stash backed by an isolated SQLite database.
 * [OUTPUT]: Coverage of independent writes, concurrent takes, and retried saves.
 * [POS]: Protects the saved prompts shared by connected computers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import migrate from "../persistence/bottega/002_PromptStash.ts";
import * as PromptStash from "./PromptStash.ts";

it.effect("keeps independent saves and never brings back a prompt another client took", () =>
  Effect.gen(function* () {
    yield* migrate;
    const stash = yield* PromptStash.make;
    const first = {
      id: "first",
      createdAt: "2026-11-20T12:00:00.000Z",
      prompt: "Pick this up",
      attachments: [],
      droppedImageNames: [],
    };
    const second = { ...first, id: "second", prompt: "Keep for later" };
    yield* Effect.all([stash.save(first), stash.save(second)], { concurrency: "unbounded" });
    const requests = ["computer-a", "computer-b"].map((requestId) => ({ id: first.id, requestId }));
    const takes = yield* Effect.forEach(requests, stash.take, { concurrency: "unbounded" });
    assert.deepStrictEqual(takes.filter(Boolean), [true]);
    assert.strictEqual(yield* stash.save(first), "taken");
    const reopened = yield* PromptStash.make;
    assert.deepStrictEqual(yield* Effect.forEach(requests, reopened.take), takes);
    const snapshot = yield* Stream.runHead(reopened.subscribe());
    assert.deepStrictEqual(Option.getOrThrow(snapshot).added, [second]);
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
