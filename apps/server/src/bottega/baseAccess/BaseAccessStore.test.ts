/**
 * [INPUT]: Migrated test host, provider dispatches and competing client decisions.
 * [OUTPUT]: Original-question isolation and compare-and-set behavior across confirmations and recovery.
 * [POS]: Integration coverage of the persisted Base task ledger.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { generateBaseKeys, identifyBase } from "@t3tools/shared/bottega/baseEnvelope";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { runMigrations } from "../../persistence/Migrations.ts";
import { makeStore, taskCaller, type Decision } from "./BaseAccessStore.ts";

const fixture = Effect.gen(function* () {
  yield* runMigrations();
  const store = yield* makeStore;
  const sql = store.sql;
  const input = {
    threadId: ThreadId.make("thread"),
    projectId: ProjectId.make("project"),
    provider: "test",
    sessionId: "provider",
    runId: "first",
    messageId: "question",
    origin: "user" as const,
    asked: 0,
    wake: false,
  };
  yield* sql`INSERT INTO projection_projects (project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('project','Notes','/test','[]','t','t')`;
  yield* sql`INSERT INTO orchestration_v2_projection_runs(run_id,thread_id,ordinal,provider,status,requested_at,payload_json) VALUES('first','thread',1,'test','running','t','{}')`;
  const ref = yield* store.begin(input);
  const task = yield* store.resolve({ ...input, ref: ref! }, false);
  const intent = { source: "X", purpose: "Summarize", query: { date: "today" as const } };
  const row = yield* store.create(task, intent);
  const decision: Decision = {
    mini: yield* Effect.promise(async () => identifyBase("mini", await generateBaseKeys())),
    pro: yield* Effect.promise(async () => identifyBase("pro", await generateBaseKeys())),
    routes: [],
    scopeDigest: "digest",
    caller: taskCaller(task, "mini"),
    requestId: row.request_id,
    attemptId: "one",
    duration: "once",
    expires: 60_000,
    scheduled: false,
    challenge: "nonce",
  };
  return { store, sql, input, task, ref: ref!, intent, row, decision };
});
const memory = Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }));
it.effect(
  "keeps a pending question after its run ends, rejects concurrent decisions and never unlocks an uncertain activation",
  () =>
    Effect.gen(function* () {
      const { store, sql, task, input, row, decision, ref, intent } = yield* fixture;
      expect((yield* store.create(task, intent)).request_id).toBe(row.request_id);
      yield* sql`UPDATE orchestration_v2_projection_runs SET status='completed' WHERE run_id='first'`;
      expect((yield* store.active(task.task_id)).state).toBe("waiting");
      expect(yield* Effect.isFailure(store.resolve({ ...input, ref }, false))).toBe(true);
      yield* store.decide(row.request_id, 1, decision);
      expect(yield* Effect.isFailure(store.decide(row.request_id, 1, null))).toBe(true);
      expect(
        yield* Effect.isFailure(store.decide(row.request_id, 1, { ...decision, attemptId: "two" })),
      ).toBe(true);
      yield* store.confirm(row.request_id, "one");
      yield* TestClock.adjust("2 minutes");
      const restarted = yield* makeStore;
      expect(yield* Effect.isFailure(restarted.release(row.request_id, "one", false))).toBe(true);
      expect((yield* restarted.request(row.request_id)).state).toBe("confirming");
      yield* restarted.release(row.request_id, "one", true);
      const updated = yield* restarted.request(row.request_id);
      yield* restarted.decide(row.request_id, updated.version, null);
      expect(yield* Effect.isFailure(store.confirm(row.request_id, "one"))).toBe(true);
      const [resume] = yield* sql<{
        event_id: string;
      }>`SELECT event_id FROM bottega_base_outbox WHERE kind='resume'`;
      const next = { ...input, wake: true, messageId: resume!.event_id, runId: "second" };
      const nextRef = yield* restarted.begin(next);
      expect((yield* restarted.resolve({ ...next, ref: nextRef! }, false)).task_id).toBe(
        task.task_id,
      );
      expect(yield* Effect.isFailure(store.resolve({ ...next, ref }, false))).toBe(true);
      yield* sql`INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,streaming,created_at,updated_at,payload_json)
    VALUES('next','thread','user',0,'t','t','{}')`;
      expect(yield* Effect.isFailure(store.active(task.task_id))).toBe(true);
      expect(yield* store.begin(next)).toBeNull();
    }).pipe(memory),
);
it.effect(
  "expires unanswered requests and refuses another provider session and a moved project",
  () =>
    Effect.gen(function* () {
      const { store, sql, task, input, ref, row, decision } = yield* fixture;
      expect(
        yield* Effect.isFailure(store.resolve({ ...input, ref, sessionId: "other" }, false)),
      ).toBe(true);
      yield* TestClock.adjust("24 hours");
      expect(yield* Effect.isFailure(store.decide(row.request_id, 1, decision))).toBe(true);
      yield* sql`UPDATE projection_projects SET workspace_root='/moved' WHERE project_id='project'`;
      expect(yield* Effect.isFailure(store.active(task.task_id))).toBe(true);
    }).pipe(memory),
);

it.effect("keeps the date of a queued question when dispatch crosses midnight", () =>
  Effect.gen(function* () {
    const { input, store, sql } = yield* fixture;
    const time = "2026-12-30T04:59:59.000Z";
    yield* sql`INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,streaming,created_at,updated_at,payload_json)
      VALUES('queued','thread','user',0,${time},${time},'{}')`;
    const queued = { ...input, messageId: "queued", asked: Date.parse(time) + 3_000 };
    const ref = yield* store.begin(queued);
    const task = yield* store.resolve({ ...queued, ref: ref! }, false);
    expect(task.asked).toBe(Date.parse(time));
  }).pipe(memory),
);

it.effect("rejects expired and multiple selections before issuing a provider task", () =>
  Effect.gen(function* () {
    const { input, store, sql } = yield* fixture;
    const link = "[Base](t3-context://v1/base-selection/base_books)";
    const stamp = "2026-12-30T04:59:59.000Z";
    yield* sql`INSERT INTO bottega_base_references VALUES('base_books','thread','books',NULL,1)`;
    for (const [id, body] of [
      ["two", link + " " + link],
      ["expired", link],
    ] as const) {
      yield* sql`INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,streaming,created_at,updated_at,payload_json) VALUES(${id},'thread','user',0,${stamp},${stamp},${JSON.stringify({ text: body })})`;
      expect(
        yield* Effect.flip(store.begin({ ...input, asked: Date.parse(stamp), messageId: id })),
      ).toMatchObject({ code: "stale" });
    }
    expect(yield* sql`SELECT 1 FROM bottega_base_tasks WHERE state='running'`).toHaveLength(0);
  }).pipe(memory),
);
