/**
 * [INPUT]: Fresh migrated authorities, actual sessions, two cryptographic identities and a project worker.
 * [OUTPUT]: Disclosure, session expiry, receipt recovery and guarded insert and update scenarios.
 * [POS]: Exercises the same domain services called by the encrypted route and authenticated clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeSqlite from "node:sqlite";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Clock from "effect/Clock";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BaseWriteDraft, BaseQuery } from "@t3tools/contracts/bottega";
import { generateBaseKeys, identifyBase } from "@t3tools/shared/bottega/baseEnvelope";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ServerConfig from "../../config.ts";
import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as Persistence from "../../persistence/Sqlite.ts";
import * as SessionStore from "../../auth/SessionStore.ts";
import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as AppData from "../appData/AppDataService.ts";
import { ProjectDb } from "../../projectDb/ProjectDb.ts";
import { fixture, projectId } from "../../projectDb/ProjectDb.process-fixture.ts";
import { ThreadManagementService } from "../../orchestration-v2/ThreadManagementService.ts";
import { liveThreadShell } from "../../mcp/McpToolAccess.testkit.ts";
import * as Store from "./BaseAccessStore.ts";
import { BaseAccessService, layer as baseLayer } from "./BaseAccessService.ts";
import { DirectEndpoints } from "../../environment/DirectEndpoints.ts";
import { CloudManagedEndpointRuntime } from "../../cloud/ManagedEndpointRuntime.ts";
import { ManagedProjectFolders } from "../../project/ManagedProjectFolders.ts";
import { makeTransport } from "./BaseAccessTransport.ts";
import { makeSources, digest } from "./BaseSource.ts";
import { makeGrants } from "./Grants.ts";
import { makeWrites } from "./BaseWrites.ts";

const sourceId = EnvironmentId.make("source");
const recipient = ProjectId.make("reading");
const thread = ThreadId.make("question");
const services = Layer.mergeAll(SessionStore.layer, AppData.layer, Store.layer).pipe(
  Layer.provideMerge(Persistence.layerMemory),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(
    Layer.succeed(ServerEnvironment.ServerEnvironmentIdentity, {
      getEnvironmentId: Effect.succeed(sourceId),
    }),
  ),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "base-access-" })),
  Layer.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
);
const principal = (id: string) =>
  Effect.promise(async () => {
    const privateKeys = await generateBaseKeys();
    return { identity: await identifyBase(id, privateKeys), privateKeys };
  });
const setup = Effect.gen(function* () {
  // The worker checks expiration against the OS clock in another process.
  const now = yield* Clock.currentTimeMillis;

  const database = yield* Effect.acquireDisposable(Effect.promise(() => fixture()));
  yield* Effect.promise(() =>
    database.migrate(
      "expenses",
      "CREATE TABLE expenses(id INTEGER PRIMARY KEY,category TEXT NOT NULL,amount INTEGER NOT NULL)",
      [{ name: "expenses", description: "Expenses" }],
    ),
  );
  const db = yield* Effect.promise(() => database.run((x) => Effect.succeed(x)));
  const store = yield* Store.BaseAccessStore;
  const { sql } = store;
  yield* sql`INSERT INTO projection_projects (project_id,title,workspace_root,scripts_json,created_at,updated_at)
   VALUES(${projectId},'Ledger',${database.root},'[]','t','t'),(${recipient},'Reading','/reading','[]','t','t')`;
  const pro = yield* principal(sourceId);
  const mini = yield* principal("receiver");
  const sessions = yield* SessionStore.SessionStore;
  const issued = yield* sessions.issue({ subject: "owner" });
  const session = {
    sessionId: issued.sessionId,
    subject: "owner",
    method: "browser-session-cookie" as const,
    scopes: ["orchestration:read", "orchestration:operate", "access:write"] as const,
  };
  const input = {
    threadId: thread,
    projectId: recipient,
    provider: "test",
    sessionId: "dispatch",
    runId: "run",
    messageId: "message",
    asked: now,
    wake: false,
    origin: "user" as const,
  };
  const ref = yield* store.begin(input);
  const task = yield* store.resolve({ ...input, ref: ref! }, false);
  const caller = Store.taskCaller(task, mini.identity.id);
  const sources = yield* makeSources(sourceId).pipe(Effect.provideService(ProjectDb, db));
  const catalog = yield* sources.describe({ kind: "project", projectId });
  const scope = { source: catalog.source, tableId: catalog.tables[0]!.id, query: {} };
  const grants = yield* makeGrants(pro.identity, sources);
  let planMode = false;
  const threads = {
    getThreadShell: (id: ThreadId) =>
      Effect.succeed(
        id === thread
          ? {
              ...liveThreadShell(id),
              projectId: recipient,
              ...(planMode ? { interactionMode: "plan" } : {}),
            }
          : null,
      ),
  } as unknown as ThreadManagementService["Service"];
  const writes = yield* makeWrites(yield* makeTransport(pro), sources, grants).pipe(
    Effect.provideService(ThreadManagementService, threads),
  );
  const sender = yield* makeWrites(yield* makeTransport(mini), sources, grants).pipe(
    Effect.provideService(ThreadManagementService, threads),
  );
  const prepare = Effect.fn("test.prepare")(function* (
    query: BaseQuery,
    duration: "once" | "project",
    scheduled = false,
    selectionId?: string,
    longTerm?: BaseQuery,
    miniProfile?: string,
  ) {
    const row = yield* store.create(task, { source: "expenses", purpose: "Budget", query });
    const args = {
      scope: { ...scope, query },
      ...(longTerm ? { longTerm } : {}),
      asked: now,
      ...(selectionId ? { selectionId } : {}),
    };
    const preview = yield* sources.preview(args);
    const d: Store.Decision = {
      requestId: row.request_id,
      attemptId: SecureRandom.uuidV4Unsafe(),
      caller,
      mini: mini.identity,
      ...(miniProfile ? { miniProfile } : {}),
      pro: pro.identity,
      routes: [],
      scopeDigest: preview.digest,
      challenge: SecureRandom.uuidV4Unsafe(),
      expires: now + 60_000,
      duration,
      scheduled,
    };
    yield* store.decide(row.request_id, 1, d);
    yield* grants.saveChannel(session, d.pro, [], "out", d.attemptId);
    yield* grants.prepare(session, { op: "prepare", decision: d, ...args });
    yield* store.confirm(row.request_id, d.attemptId);
    const cmd = {
      op: "activate" as const,
      attemptId: d.attemptId,
      challenge: d.challenge,
      scopeDigest: yield* digest(d),
      requestId: d.requestId,
    };
    return { d, cmd };
  });
  const grant = Effect.fn("test.grant")(function* (
    query: BaseQuery,
    duration: "project" | "once" = "project",
    scheduled = false,
  ) {
    const { d, cmd } = yield* prepare(query, duration, scheduled);
    const result = yield* grants.settle(mini.identity, cmd);
    expect(result.state).toBe("committed");
    if (result.state !== "committed") return yield* Effect.die("Grant was not created");
    expect(yield* grants.settle(mini.identity, { ...cmd, op: "resolveAttempt" })).toEqual(result);
    yield* grants.accept(d, result);
    yield* grants.accept(d, result);
    const read = {
      op: "query" as const,
      caller,
      grantId: result.grantId,
      requestId: d.requestId,
      version: 1,
      query,
    };
    return {
      read,
      query: (overrides: Partial<typeof read> = {}) =>
        grants.query(mini.identity, { ...read, ...overrides }),
    };
  });
  const propose = Effect.fn("test.proposal")(function* (draft: BaseWriteDraft) {
    const row = yield* store.create(task, draft);
    return {
      op: "writePreview" as const,
      mini: mini.identity,
      caller,
      requestId: row.request_id,
      version: row.version,
      scope,
      draft,
      mapping: {},
      defaults: {},
    };
  });
  const sign = Effect.fn("test.confirm")(function* (
    requestId: string,
    version: number,
    preview: { operationId?: string; digest?: string },
  ) {
    const operationId = preview.operationId!;
    const { proof } = yield* sender.intent({
      op: "writeIntent",
      requestId,
      version,
      pro: pro.identity,
      operationId,
      digest: preview.digest!,
    });
    yield* Effect.gen(function* () {
      const job = yield* writes.collect(session, operationId);
      if (!job) return;
      const packet = yield* sender.verify({
        op: "verifyWrite",
        operationId,
        requestId,
        packet: job.packet,
      });
      yield* writes.answer(session, { op: "answerWrite", id: job.id, operationId, packet });
    }).pipe(Effect.forkScoped);
    return { op: "commit" as const, operationId, proof };
  });
  // This fixture has no ordinary peer, tunnel or folders. The service still uses
  // real session checks, a migrated ledger and the project's database worker.
  const host = BaseAccessService.pipe(
    Effect.provide(baseLayer),
    Effect.provideService(ThreadManagementService, threads),
    Effect.provideService(ProjectDb, db),
    Effect.provideService(DirectEndpoints, {
      resolveAvailable: () => Effect.succeed([]),
    } as unknown as DirectEndpoints["Service"]),
    Effect.provideService(CloudManagedEndpointRuntime, {
      inspectConnector: Effect.succeed(null),
    } as unknown as CloudManagedEndpointRuntime["Service"]),
    Effect.provideService(ManagedProjectFolders, {
      isScratchProject: (id: ProjectId) => Effect.succeed(id === "scratch"),
    } as unknown as ManagedProjectFolders["Service"]),
  );
  return {
    enterPlan: () => {
      planMode = true;
    },
    host,
    store,
    database,
    task,
    input,
    scope,
    sources,
    pro,
    mini,
    session,
    sessions,
    writes,
    sender,
    grants,
    propose,
    sign,
    grant,
    prepare,
    caller,
  };
});

it.live("keeps the question ceiling when the same task makes a new request", () =>
  Effect.gen(function* () {
    const { prepare, grants, mini, caller, database } = yield* setup;
    yield* Effect.promise(() =>
      database.exec("INSERT INTO expenses VALUES(1,'Books',4),(2,'Travel',8)"),
    );
    const query = { fields: ["amount"] };
    const { cmd } = yield* prepare(
      { ...query, filters: [{ field: "category", op: "eq", value: "Books" }] },
      "project",
      false,
      undefined,
      query,
    );
    const receipt = yield* grants.settle(mini.identity, cmd);
    if (receipt.state !== "committed") return yield* Effect.die("Grant missing");
    const read = {
      op: "query" as const,
      version: 1,
      caller,
      grantId: receipt.grantId,
      query,
      requestId: "second",
    };
    expect(yield* Effect.flip(grants.query(mini.identity, read))).toMatchObject({ code: "review" });
    expect(
      (yield* grants.query(mini.identity, { ...read, caller: { ...caller, taskId: "follow-up" } }))
        .rows,
    ).toHaveLength(2);
  }).pipe(Effect.provide(services)),
);

it.live(
  "delivers only the approved aggregates, rechecks revocation and binds to the project generation",
  () =>
    Effect.gen(function* () {
      const { grant, caller, database, store, grants } = yield* setup;
      yield* Effect.promise(() =>
        database.exec("INSERT INTO expenses VALUES(1,'Travel',9),(2,'Travel',4)"),
      );
      const query: BaseQuery = { aggregate: { group: "category", fn: "sum", field: "amount" } };
      const approved = yield* grant(query);
      expect((yield* approved.query()).rows).toEqual([{ category: "Travel", amount: 13 }]);
      expect(yield* store.sql`SELECT * FROM bottega_base_bindings`).toHaveLength(1);
      expect(yield* store.sql`SELECT * FROM bottega_base_outbox WHERE kind='resume'`).toHaveLength(
        1,
      );
      const other = { ...caller, taskId: "another" };
      expect((yield* approved.query({ caller: other, requestId: "next" })).rows).toHaveLength(1);
      for (const changed of [
        {},
        { ...query, filters: [{ field: "category", op: "eq" as const, value: "Travel" }] },
      ]) {
        expect(
          yield* Effect.isFailure(
            approved.query({ caller: other, requestId: "next", query: changed }),
          ),
        ).toBe(true);
      }
      expect(
        yield* Effect.isFailure(
          approved.query({ caller: { ...other, generation: "replacement" } }),
        ),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(approved.query({ caller: { ...other, origin: "scheduled" } })),
      ).toBe(true);
      yield* grants.revoke(approved.read.grantId, 1);
      expect(yield* Effect.isFailure(approved.query())).toBe(true);
      expect(
        (yield* Effect.promise(() => database.query("SELECT amount FROM expenses"))).rows,
      ).toHaveLength(2);
    }).pipe(Effect.provide(services)),
);

it.live(
  "isolates write targets from the read selection and fetches only pending draft details",
  () =>
    Effect.gen(function* () {
      const { host, store, task, session, grant } = yield* setup;
      const service = yield* host;
      const read = yield* grant({ fields: ["amount"] });
      yield* store.sql`UPDATE bottega_base_requests SET state='complete' WHERE request_id=${read.read.requestId}`;
      yield* store.sql`UPDATE bottega_base_tasks SET selection_id='posts' WHERE task_id=${task.task_id}`;
      const draft = {
        operation: "insert" as const,
        target: "reading list",
        rows: [{ values: { title: "private title" } }],
      };
      const add = yield* service.propose(task, draft);
      const update = yield* service.propose(task, {
        operation: "update",
        target: "expenses",
        requestId: read.read.requestId,
        rows: [{ record: "record", values: { amount: 6 } }],
      });
      const cards = (yield* service.client(session, {
        op: "requests",
        threadId: thread,
      })) as import("@t3tools/contracts/bottega").BaseApprovalCard[];
      expect(cards.find((c) => c.requestId === add.requestId)).toMatchObject({
        selectionId: null,
        binding: null,
      });
      expect(cards.find((c) => c.requestId === update.requestId)).toMatchObject({
        selectionId: null,
        binding: { grantId: read.read.grantId },
      });
      expect(JSON.stringify(cards)).not.toContain("private title");
      const details = { op: "writeDetails" as const, requestId: add.requestId, version: 1 };
      expect(yield* service.client(session, details)).toEqual(draft);
      yield* store.decide(add.requestId, 1, null);
      expect(yield* Effect.isFailure(service.client(session, details))).toBe(true);
    }).pipe(Effect.provide(services)),
);
const largeRead = {
  source: "expenses",
  purpose: "Budget",
  query: {
    filters: Array.from({ length: 24 }, () => ({
      field: "category",
      op: "eq" as const,
      value: "書".repeat(16_000),
    })),
  },
};

it.live("rejects oversized UTF-8 read intents before they can block later cards", () =>
  Effect.gen(function* () {
    const { host, store, task } = yield* setup;
    const service = yield* host;
    expect(yield* Effect.flip(service.request(task, largeRead))).toMatchObject({
      code: "too_large",
    });
    expect(yield* store.sql`SELECT 1 FROM bottega_base_requests`).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live("pages past an oversized historical card without hiding new or older requests", () =>
  Effect.gen(function* () {
    const { host, store, task, session } = yield* setup;
    const service = yield* host;
    const list = Effect.fn("test.cards")(function* (after?: string) {
      return (yield* service.client(session, {
        op: "requests",
        threadId: thread,
        ...(after ? { after } : {}),
      })) as import("@t3tools/contracts/bottega").BaseApprovalCard[];
    });
    const intent = { ...largeRead, query: {} };
    const first = yield* service.request(task, intent);
    const legacy = yield* service.request(task, { ...intent, source: "legacy" });
    yield* store.sql`UPDATE bottega_base_requests SET updated=1 WHERE request_id=${first.requestId}`;
    yield* store.sql`UPDATE bottega_base_requests SET intent=${JSON.stringify(largeRead)},updated=2 WHERE request_id=${legacy.requestId}`;
    expect((yield* list()).map((row) => row.requestId)).toEqual([first.requestId]);
    for (let i = 0; i < 40; i++) yield* service.request(task, { ...intent, source: `new-${i}` });
    const page = yield* list();
    expect(page).toHaveLength(40);
    expect(page.at(-1)?.more).toBe(true);
    const next = yield* list(page.at(-1)!.requestId);
    expect(next.map((row) => row.requestId)).toEqual([first.requestId]);
    expect(next[0]?.more).toBeFalsy();
  }).pipe(Effect.provide(services)),
);

it.live("refuses oversized UTF-8 proposals before creating a request", () =>
  Effect.gen(function* () {
    const { host, store, task } = yield* setup;
    const service = yield* host;
    const rows = Array.from({ length: 100 }, () => ({ values: { notes: "書".repeat(4096) } }));
    expect(
      yield* Effect.flip(service.propose(task, { operation: "insert", target: "books", rows })),
    ).toMatchObject({ code: "too_large" });
    expect(yield* store.sql`SELECT 1 FROM bottega_base_requests`).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live.each(["stop", "plan", "follow-up"])(
  "checks the recipient again at remote commit after %s",
  (reason) =>
    Effect.gen(function* () {
      const { propose, sign, writes, session, store, enterPlan, database, input } = yield* setup;
      const add = yield* propose({
        operation: "insert",
        target: "expenses",
        rows: [{ values: { amount: 2, category: "Books" } }],
      });
      const preview = yield* writes.preview(session, add);
      const command = yield* sign(add.requestId, add.version, preview);
      if (reason === "plan") enterPlan();
      else if (reason === "stop") yield* store.end(thread);
      else yield* store.begin({ ...input, messageId: "second", runId: "other" });
      expect(yield* Effect.isFailure(writes.apply(session, command))).toBe(true);
      expect(
        (yield* Effect.promise(() => database.query("SELECT * FROM expenses"))).rows,
      ).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live.each(["suspension", "channel loss"])(
  "blocks a reserved remote update after recipient %s while the source grant still works",
  (reason) =>
    Effect.gen(function* () {
      const { grant, propose, sign, writes, session, store, database, host, pro, task, grants } =
        yield* setup;
      yield* Effect.promise(() => database.exec("INSERT INTO expenses VALUES(1,'Travel',9)"));
      const approved = yield* grant({});
      const data = yield* approved.query();
      const update = yield* propose({
        operation: "update",
        target: "expenses",
        requestId: approved.read.requestId,
        rows: [{ record: data.records[0]!, values: { amount: 7 } }],
      });
      const grantId = approved.read.grantId;
      const preview = yield* writes.preview(session, { ...update, grantId });
      const command = yield* sign(update.requestId, update.version, preview);
      if (reason === "suspension") {
        expect(
          yield* (yield* host).client(session, {
            op: "suspend",
            pro: pro.identity.id,
            grantId,
            version: 1,
          }),
        ).toEqual({ suspended: true });
        expect(yield* grants.bindings(task)).toHaveLength(0);
      } else {
        yield* store.sql`UPDATE bottega_base_channels SET state='receipt' WHERE direction='out'`;
        expect(yield* grants.bindings(task)).toHaveLength(1);
      }
      expect((yield* approved.query()).rows).toHaveLength(1);
      const result = yield* Effect.result(writes.apply(session, command));
      expect(
        (yield* Effect.promise(() => database.query("SELECT amount FROM expenses"))).rows,
      ).toEqual([{ amount: 9 }]);
      expect(result).toMatchObject({ _tag: "Failure", failure: { code: "denied" } });
    }).pipe(Effect.provide(services)),
);

it.live("allows only the original profile to recover the receipt after session renewal", () =>
  Effect.gen(function* () {
    const { propose, sign, writes, session, sessions, sender, database } = yield* setup;
    const add = yield* propose({
      operation: "insert",
      target: "expenses",
      rows: [{ values: { amount: 2, category: "Books" } }],
    });
    const preview = yield* writes.preview(session, add);
    const command = yield* sign(add.requestId, add.version, preview);
    yield* writes.apply(session, command);
    yield* sessions.revoke(session.sessionId);
    const renewed = {
      ...session,
      sessionId: (yield* sessions.issue({ subject: "owner" })).sessionId,
    };
    const status = { op: "writeStatus" as const, operationId: command.operationId };
    expect(yield* Effect.isFailure(writes.apply(renewed, command))).toBe(true);
    expect(
      yield* Effect.isFailure(writes.apply({ ...renewed, proofKeyThumbprint: "other" }, status)),
    ).toBe(true);
    const receipt = yield* writes.apply(renewed, status);
    if (!("receipt" in receipt) || typeof receipt.receipt !== "string")
      return yield* Effect.die("No receipt");
    const result = yield* sender.finish({
      op: "finishWrite",
      requestId: add.requestId,
      operationId: command.operationId,
      receipt: receipt.receipt,
    });
    expect(result.status).toBe("committed");
    expect(
      (yield* Effect.promise(() => database.query("SELECT * FROM expenses"))).rows,
    ).toHaveLength(1);
  }).pipe(Effect.provide(services)),
);

it.live("bounds the combined size of proposals appended to one card", () =>
  Effect.gen(function* () {
    const { host, task } = yield* setup;
    const service = yield* host;
    const draft = {
      operation: "insert" as const,
      target: "books",
      rows: Array.from({ length: 24 }, () => ({ values: { title: "書".repeat(4096) } })),
    };
    yield* service.propose(task, draft);
    expect(yield* Effect.flip(service.propose(task, draft))).toMatchObject({ code: "too_large" });
  }).pipe(Effect.provide(services)),
);

it.live(
  "adds two mapped records without a read grant, resumes from the receipt, then rejects an outdated update",
  () =>
    Effect.gen(function* () {
      const { grant, propose, sign, writes, sender, session, database, caller, store } =
        yield* setup;
      const add = yield* propose({
        operation: "insert",
        target: "expenses",
        rows: [{ values: { cost: 8 } }, { values: { cost: 10 } }],
      });
      expect(yield* Effect.isFailure(writes.preview(session, add))).toBe(true);
      const mapped = { ...add, mapping: { cost: "amount" } };
      expect((yield* writes.preview(session, mapped)).missing).toEqual(["category"]);
      const preview = yield* writes.preview(session, {
        ...mapped,
        defaults: { category: "Travel" },
      });
      const commit = yield* sign(add.requestId, add.version, preview);
      const saved = yield* writes.apply(session, commit);
      expect(saved.count).toBe(2);
      expect((yield* writes.apply(session, commit)).count).toBe(2);
      const again = yield* writes.apply(session, {
        op: "writeStatus",
        operationId: commit.operationId,
      });
      if (!("receipt" in again) || typeof again.receipt !== "string")
        return yield* Effect.die("Missing receipt");
      yield* sender.finish({
        op: "finishWrite",
        requestId: add.requestId,
        operationId: commit.operationId,
        receipt: again.receipt,
      });
      expect(
        (yield* Effect.promise(() => database.query("SELECT * FROM expenses"))).rows,
      ).toHaveLength(2);
      const denied = yield* propose({
        operation: "update",
        target: "expenses",
        rows: [{ values: { amount: 1 }, record: "invented" }],
      });
      expect(yield* Effect.isFailure(writes.preview(session, denied))).toBe(true);
      const approved = yield* grant({}, "once");
      expect(
        yield* Effect.isFailure(approved.query({ caller: { ...caller, taskId: "followup" } })),
      ).toBe(true);
      const data = yield* approved.query();
      const update = yield* propose({
        operation: "update",
        target: "expenses",
        requestId: approved.read.requestId,
        rows: data.records.map((record) => ({ record: record!, values: { amount: 7 } })),
      });
      const confirmation = yield* writes.preview(session, {
        ...update,
        grantId: approved.read.grantId,
      });
      expect(confirmation.changes?.map((c) => c.before?.amount)).toEqual([8, 10]);
      const change = yield* sign(update.requestId, update.version, confirmation);
      yield* Effect.promise(() => database.exec("UPDATE expenses SET amount=18 WHERE id=2"));
      expect(yield* Effect.isFailure(writes.apply(session, change))).toBe(true);
      expect(
        (yield* Effect.promise(() => database.query("SELECT amount FROM expenses ORDER BY id")))
          .rows,
      ).toEqual([{ amount: 8 }, { amount: 18 }]);
      const rejected = yield* writes.apply(session, {
        op: "cancel",
        operationId: change.operationId,
      });
      if (!("receipt" in rejected) || typeof rejected.receipt !== "string")
        return yield* Effect.die("Missing cancellation");
      yield* sender.finish({
        op: "finishWrite",
        requestId: update.requestId,
        operationId: change.operationId,
        receipt: rejected.receipt,
      });
      const current = yield* store.request(update.requestId);
      expect(current.state).toBe("pending");
      expect(current.version).toBeGreaterThan(update.version);
      expect(yield* Effect.isFailure(sign(update.requestId, update.version, confirmation))).toBe(
        true,
      );
      expect((yield* writes.apply(session, change)).status).toBe("cancelled");
      const refreshed = yield* writes.preview(session, {
        ...update,
        version: current.version,
        grantId: approved.read.grantId,
      });
      expect(refreshed.changes?.map((c) => c.before?.amount)).toEqual([8, 18]);
      expect(refreshed.operationId).not.toBe(change.operationId);
      const second = yield* sign(update.requestId, current.version, refreshed);
      expect((yield* writes.apply(session, second)).count).toBe(2);
      expect(
        (yield* Effect.promise(() => database.query("SELECT amount FROM expenses ORDER BY id")))
          .rows,
      ).toEqual([{ amount: 7 }, { amount: 7 }]);
    }).pipe(Effect.provide(services)),
);

it.live(
  "closes a prepared attempt on reconciliation, even if the original activation arrives late",
  () =>
    Effect.gen(function* () {
      const { grants, mini, store, prepare } = yield* setup;
      const { d, cmd } = yield* prepare({}, "once");
      const outcome = yield* grants.settle(mini.identity, { ...cmd, op: "resolveAttempt" });
      expect(outcome.state).toBe("aborted");
      yield* grants.accept(d, outcome);
      expect((yield* grants.settle(mini.identity, cmd)).state).toBe("aborted");
      expect((yield* store.request(d.requestId)).state).toBe("pending");
      expect(yield* store.sql`SELECT * FROM bottega_base_grants`).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live(
  "persists a client suspension before the lost activation receipt without waiting for the source",
  () =>
    Effect.gen(function* () {
      const { prepare, mini, grants, store, host, session, sources } = yield* setup;
      const service = yield* host;
      const { profile } = (yield* service.client(session, { op: "connect" })) as {
        profile: string;
      };
      const { d, cmd } = yield* prepare({}, "project", false, undefined, undefined, profile);
      const receipt = yield* grants.settle(mini.identity, cmd);
      if (receipt.state !== "committed") return yield* Effect.die("Missing grant");
      const pause = { op: "suspend" as const, pro: d.pro.id, grantId: receipt.grantId, version: 1 };
      expect(yield* service.client(session, pause)).toEqual({ suspended: true });
      expect(yield* service.client(session, pause)).toEqual({ suspended: true });
      expect((yield* grants.settle(mini.identity, { ...cmd, op: "resolveAttempt" })).state).toBe(
        "committed",
      );
      const recovered = yield* makeGrants(mini.identity, sources);
      expect(yield* recovered.accept(d, receipt)).toEqual({ state: "denied" });
      expect(yield* service.client(session, pause)).toEqual({ suspended: true });
      expect(yield* recovered.accept(d, receipt)).toEqual({ state: "denied" });
      expect(yield* service.client(session, pause)).toEqual({ suspended: true });
      expect(yield* store.sql`SELECT 1 FROM bottega_base_suspensions`).toHaveLength(0);
      expect((yield* store.request(d.requestId)).state).toBe("denied");
      expect(yield* store.sql`SELECT 1 FROM bottega_base_bindings WHERE suspended=0`).toHaveLength(
        0,
      );
      expect(yield* store.sql`SELECT 1 FROM bottega_base_outbox WHERE kind='resume'`).toHaveLength(
        0,
      );
    }).pipe(Effect.provide(services)),
);

it.live("isolates client suspensions by recipient profile, source and grant version", () =>
  Effect.gen(function* () {
    const { prepare, mini, grants, host, task, session, sessions } = yield* setup;
    const service = yield* host;
    const { profile } = (yield* service.client(session, { op: "connect" })) as { profile: string };
    const other = {
      ...session,
      sessionId: (yield* sessions.issue({ subject: "other" })).sessionId,
      subject: "other",
    };
    const { d, cmd } = yield* prepare({}, "project", false, undefined, undefined, profile);
    const receipt = yield* grants.settle(mini.identity, cmd);
    if (receipt.state !== "committed") return yield* Effect.die("Missing grant");
    const pause = { op: "suspend" as const, pro: d.pro.id, grantId: receipt.grantId, version: 1 };
    expect(yield* service.client(other, pause)).toEqual({ suspended: false });
    expect(yield* service.client(session, { ...pause, version: 2 })).toEqual({ suspended: false });
    expect(yield* service.client(session, { ...pause, pro: "another" })).toEqual({
      suspended: false,
    });
    expect(yield* grants.accept(d, receipt)).toEqual({ state: "approved" });
    expect(yield* service.client(other, pause)).toEqual({ suspended: false });
    expect(yield* service.client(session, { ...pause, version: 2 })).toEqual({ suspended: false });
    expect(yield* grants.bindings(task)).toHaveLength(1);
    expect(yield* service.client(session, pause)).toEqual({ suspended: true });
    expect(yield* grants.bindings(task)).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live(
  "prevents a different session from suspending a legacy binding without a verified recipient profile",
  () =>
    Effect.gen(function* () {
      const { grant, host, session, sessions, grants, task, pro } = yield* setup;
      const approved = yield* grant({});
      const service = yield* host;
      const pause = {
        op: "suspend" as const,
        pro: pro.identity.id,
        grantId: approved.read.grantId,
        version: 1,
      };
      const other = yield* sessions.issue({ subject: "other" });
      expect(
        yield* service.client({ ...session, sessionId: other.sessionId, subject: "other" }, pause),
      ).toEqual({ suspended: false });
      expect(yield* grants.bindings(task)).toHaveLength(1);
      const [binding] = yield* grants.bindings(task);
      yield* grants.retire(pause.pro, binding!.channel_id, pause.grantId, pause.version);
      expect(yield* grants.bindings(task)).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live.each(["sign-out", "device removal"])(
  "does not activate a delayed receipt after %s",
  (reason) =>
    Effect.gen(function* () {
      const {
        prepare,
        mini,
        grants,
        store: { sql, request },
        sessions,
      } = yield* setup;
      const { d, cmd } = yield* prepare({}, "project");
      const receipt = yield* grants.settle(mini.identity, cmd);
      expect(receipt.state).toBe("committed");
      if (reason === "sign-out") {
        yield* sql`UPDATE bottega_base_channels SET trust=json_set(trust,'$.kind','connect','$.device','phone',
          '$.login','login','$.account','owner','$.binding','link') WHERE direction='out'`;
        yield* (yield* sessions.connectStore).deny("owner", {
          proofKeyThumbprint: "phone",
          signInId: "login",
        });
      } else {
        yield* sql`INSERT INTO auth_connect_devices(proof_key_thumbprint,approved_at) VALUES('phone','t')`;
        yield* sql`UPDATE bottega_base_channels SET trust=json_set(trust,'$.kind','direct','$.device','phone') WHERE direction='out'`;
        yield* sql`DELETE FROM auth_connect_devices WHERE proof_key_thumbprint='phone'`;
      }
      const state = sql`SELECT state FROM bottega_base_channels WHERE direction='out'`;
      expect(yield* state).toEqual([{ state: "retired" }]);
      yield* grants.accept(d, receipt);
      yield* grants.accept(d, receipt);
      expect(yield* state).toEqual([{ state: "retired" }]);
      expect((yield* request(d.requestId)).state).toBe("denied");
      expect(yield* sql`SELECT 1 FROM bottega_base_bindings`).toHaveLength(0);
      expect(yield* sql`SELECT 1 FROM bottega_base_outbox WHERE delivered IS NULL`).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live.each(["identity", "Connect window"])(
  "checks the prepared channel's %s again when accepting a receipt",
  (reason) =>
    Effect.gen(function* () {
      const {
        prepare,
        mini,
        grants,
        store: { sql },
      } = yield* setup;
      const { d, cmd } = yield* prepare({}, "project");
      const receipt = yield* grants.settle(mini.identity, cmd);
      expect(receipt.state).toBe("committed");
      if (reason === "identity") {
        yield* sql`UPDATE bottega_base_channels SET identity=${JSON.stringify(mini.identity)} WHERE direction='out'`;
      } else {
        yield* sql`UPDATE bottega_base_channels SET trust=json_set(trust,'$.kind','connect','$.device','phone',
          '$.login','login','$.account','owner','$.binding','link') WHERE direction='out'`;
      }
      expect(yield* Effect.flip(grants.accept(d, receipt))).toMatchObject({ code: "denied" });
      expect(yield* sql`SELECT 1 FROM bottega_base_bindings`).toHaveLength(0);
      expect(yield* sql`SELECT 1 FROM bottega_base_outbox WHERE kind='resume'`).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live("keeps the source channel retired when a device is removed during approval", () =>
  Effect.gen(function* () {
    const {
      prepare,
      mini,
      pro,
      sources,
      store: { sql },
    } = yield* setup;
    const { cmd } = yield* prepare({}, "project");
    yield* sql`INSERT INTO auth_connect_devices(proof_key_thumbprint,approved_at) VALUES('phone','t')`;
    yield* sql`UPDATE bottega_base_channels SET trust=json_set(trust,'$.device','phone') WHERE direction='in'`;
    const source = yield* makeGrants(pro.identity, {
      ...sources,
      plan: (...args) =>
        sources
          .plan(...args)
          .pipe(
            Effect.tap(
              () => sql`DELETE FROM auth_connect_devices WHERE proof_key_thumbprint='phone'`,
            ),
          ),
    });
    yield* Effect.result(source.settle(mini.identity, cmd));
    expect(yield* sql`SELECT state FROM bottega_base_channels WHERE direction='in'`).toEqual([
      { state: "retired" },
    ]);
    expect(yield* sql`SELECT 1 FROM bottega_base_grants`).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live("keeps a revocation delivered before the lost activation receipt", () =>
  Effect.gen(function* () {
    const { prepare, mini, grants, store } = yield* setup;
    const { d, cmd } = yield* prepare({ fields: ["amount"] }, "project");
    const receipt = yield* grants.settle(mini.identity, cmd);
    if (receipt.state !== "committed") return yield* Effect.die("Missing grant");
    yield* grants.revoke(receipt.grantId, 1);
    const resolution = yield* grants.settle(mini.identity, { ...cmd, op: "resolveAttempt" });
    expect(resolution.state).toBe("retired");
    yield* grants.retire(d.pro.id, d.attemptId, receipt.grantId, 1);
    yield* grants.retire(d.pro.id, d.attemptId, receipt.grantId, 1);
    yield* grants.accept(d, receipt);
    expect((yield* store.request(d.requestId)).state).toBe("denied");
    expect(yield* store.sql`SELECT 1 FROM bottega_base_bindings WHERE suspended=0`).toHaveLength(0);
    expect(yield* store.sql`SELECT 1 FROM bottega_base_outbox WHERE kind='resume'`).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live("does not clear read tokens or acknowledge revocation for a different grant version", () =>
  Effect.gen(function* () {
    const { grant, grants, store, database } = yield* setup;
    yield* Effect.promise(() => database.exec("INSERT INTO expenses VALUES(1,'Travel',9)"));
    const approved = yield* grant({});
    yield* approved.query();
    expect(yield* Effect.isFailure(grants.revoke(approved.read.grantId, 99))).toBe(true);
    expect(yield* store.sql`SELECT * FROM bottega_base_read_records`).toHaveLength(1);
    yield* grants.revoke(approved.read.grantId, 1);
    yield* grants.revoke(approved.read.grantId, 1);
    expect(yield* store.sql`SELECT * FROM bottega_base_read_records`).toHaveLength(0);
    expect(yield* store.sql`SELECT * FROM bottega_base_outbox WHERE kind='revoke'`).toHaveLength(1);
  }).pipe(Effect.provide(services)),
);

it.live(
  "rejects a late decision after denial and binds a resumed answer to its new execution",
  () =>
    Effect.gen(function* () {
      const { store, task, input, prepare, grant } = yield* setup;
      const row = yield* store.create(task, { source: "expenses", purpose: "Budget", query: {} });
      yield* store.decide(row.request_id, 1, null);
      expect(yield* Effect.isFailure(prepare({}, "once"))).toBe(true);
      expect(yield* store.sql`SELECT * FROM bottega_base_channels`).toHaveLength(0);
      expect(
        yield* Effect.isFailure(
          store.create(task, { source: "other", purpose: "Try again", query: {} }),
        ),
      ).toBe(true);
      const [notification] = yield* store.sql<{
        id: string;
      }>`SELECT event_id AS id FROM bottega_base_outbox WHERE kind='resume'`;
      const id = notification!.id;
      const ref = yield* store.begin({ ...input, runId: "resumed", messageId: id, wake: true });
      expect(ref).toBeTruthy();
      expect(yield* Effect.isFailure(store.resolve({ ...input, ref: task.task_ref! }, false))).toBe(
        true,
      );
      const next = yield* store.resolve({ ...input, runId: "resumed", ref: ref! }, false);
      expect(next.task_id).toBe(task.task_id);
      expect(next.epoch).toBeGreaterThan(task.epoch);
      expect(
        yield* store.begin({ ...input, runId: "duplicate", messageId: id, wake: true }),
      ).toBeNull();
      expect(yield* Effect.isFailure(grant({}, "once"))).toBe(true);
      yield* store.end(thread);
      expect(
        yield* store.begin({ ...input, runId: "late", messageId: id!, wake: true }),
      ).toBeNull();
    }).pipe(Effect.provide(services)),
);

it.live(
  "keeps the approved attempt fixed while another client rejects, chooses again or loses its session",
  () =>
    Effect.gen(function* () {
      const { store, prepare, session, sessions, mini, grants } = yield* setup;
      const { cmd, d } = yield* prepare({}, "project");
      expect(yield* Effect.isFailure(store.decide(d.requestId, 1, null))).toBe(true);
      expect(
        yield* Effect.isFailure(store.decide(d.requestId, 1, { ...d, attemptId: "other" })),
      ).toBe(true);
      expect(yield* Effect.isFailure(store.release(d.requestId, d.attemptId, false))).toBe(true);
      expect((yield* store.request(d.requestId)).state).toBe("confirming");
      yield* sessions.revoke(session.sessionId);
      const refused = yield* grants.settle(mini.identity, cmd);
      expect(refused.state).toBe("aborted");
      yield* grants.accept(d, refused);
      expect((yield* store.request(d.requestId)).state).toBe("pending");
      expect(yield* store.sql`SELECT * FROM bottega_base_grants`).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live(
  "does not share one answer with another question, a scratch thread or a scheduled task",
  () =>
    Effect.gen(function* () {
      const { store, task, caller, grant, grants, input } = yield* setup;
      const once = yield* grant({}, "once");
      for (const user of [
        { ...caller, threadId: ThreadId.make("another") },
        { ...caller, origin: "scheduled" as const },
        { ...caller, origin: "derived" as const },
        { ...caller, asked: caller.asked + 1 },
      ])
        expect(yield* Effect.isFailure(once.query({ caller: user }))).toBe(true);
      expect(yield* grants.bindings({ ...task, task_id: "other", scratch: 1 })).toHaveLength(0);
      const followup = { ...input, runId: "followup", messageId: "followup" };
      const ref = yield* store.begin(followup);
      const second = yield* store.resolve({ ...followup, ref: ref! }, true);
      expect(
        yield* store.sql`SELECT * FROM bottega_base_channels WHERE direction='out' AND state='active'`,
      ).toHaveLength(0);
      expect(yield* grants.bindings(second)).toHaveLength(0);
      expect(yield* Effect.isFailure(store.active(task.task_id))).toBe(true);
      const row = yield* store.create(second, {
        source: "expenses",
        purpose: "Follow up",
        query: {},
      });
      yield* store.sql`UPDATE bottega_base_requests SET expires=0 WHERE request_id=${row.request_id}`;
      expect(yield* Effect.isFailure(store.decide(row.request_id, 1, null))).toBe(true);
      expect(yield* store.sql`SELECT * FROM bottega_base_outbox WHERE kind='close'`).toHaveLength(
        1,
      );
    }).pipe(Effect.provide(services)),
);

it.live(
  "keeps scoped grants available to explicitly included schedules without exposing new fields",
  () =>
    Effect.gen(function* () {
      const { task, grant, grants, caller, database } = yield* setup;
      yield* Effect.promise(() => database.exec("INSERT INTO expenses VALUES(1,'Travel',7)"));
      const allowed = yield* grant({ fields: ["amount"] }, "project", true);
      const scheduled = { ...caller, taskId: "alarm", origin: "scheduled" as const };
      expect(
        yield* grants.bindings({ ...task, task_id: "alarm", origin: "scheduled" }),
      ).toHaveLength(1);
      expect(
        (yield* allowed.query({ caller: scheduled, requestId: "alarm", query: {} })).rows,
      ).toEqual([{ amount: 7 }]);
      expect(
        yield* Effect.isFailure(
          allowed.query({ caller: scheduled, requestId: "alarm", query: { fields: ["category"] } }),
        ),
      ).toBe(true);
      expect(yield* grants.bindings({ ...task, scratch: 1 })).toHaveLength(0);
      expect(yield* grants.bindings({ ...task, generation: "other" })).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live(
  "drops authority after the original session expires, a page times out or a new question replaces it",
  () =>
    Effect.gen(function* () {
      const { store, grant, task, input, prepare } = yield* setup;
      yield* store.sql`INSERT INTO orchestration_v2_projection_runs(run_id,thread_id,ordinal,provider,status,requested_at,payload_json) VALUES(${input.runId},${thread},1,'test','running','t','{}')`;
      const read = yield* grant({}, "once");
      yield* store.sql`UPDATE bottega_base_outbox SET delivered=1 WHERE kind='resume'`;
      yield* store.sql`UPDATE bottega_base_requests SET state='partial' WHERE request_id=${read.read.requestId}`;
      yield* store.sql`UPDATE orchestration_v2_projection_runs SET status='completed' WHERE run_id=${input.runId}`;
      expect((yield* store.active(task.task_id)).state).toBe("waiting");
      expect(yield* Effect.isFailure(store.resolve({ ...input, ref: task.task_ref! }, false))).toBe(
        true,
      );
      yield* store.sql`UPDATE bottega_base_grants SET expires=0 WHERE grant_id=${read.read.grantId}`;
      expect(yield* Effect.isFailure(read.query())).toBe(true);
      yield* store.end(thread);
      expect(yield* Effect.isFailure(prepare({}, "once"))).toBe(true);
    }).pipe(Effect.provide(services)),
);

it.live(
  "keeps confirmation on the approving session and rejects a new session on a live attempt",
  () =>
    Effect.gen(function* () {
      const { prepare, grants, session, sessions } = yield* setup;
      const { d } = yield* prepare({}, "once");
      const other = yield* sessions.issue({ subject: "owner" });
      expect(yield* Effect.isFailure(grants.verifyOperator(other.sessionId, d.attemptId))).toBe(
        true,
      );
      yield* grants.verifyOperator(session.sessionId, d.attemptId);
    }).pipe(Effect.provide(services)),
);

it.live(
  "does not let a viewer, a project operator or an external client establish cross-device trust",
  () =>
    Effect.gen(function* () {
      const { store, task, host, session, mini, scope, caller, sources } = yield* setup;
      const service = yield* host;
      const viewer = { ...session, scopes: ["orchestration:read"] as const };
      const operator = {
        ...session,
        scopes: ["orchestration:read", "orchestration:operate"] as const,
      };
      const external = { ...session, subject: "mcp-client" as const };
      const query = { source: "expenses", purpose: "Budget", query: {} };
      const request = yield* service.request(task, query);
      const args = { scope, asked: caller.asked };
      const preview = yield* sources.preview(args);
      const start = {
        op: "start" as const,
        requestId: request.requestId,
        version: 1,
        pro: mini.identity,
        routes: ["https://approved.example.org/"],
        scopeDigest: preview.digest,
        duration: "once" as const,
        scheduled: false,
      };
      for (const session of [viewer, operator, external])
        expect(yield* Effect.isFailure(service.client(session, start))).toBe(true);
      expect(yield* store.sql`SELECT 1 FROM bottega_base_channels`).toHaveLength(0);
      const decision = (yield* service.client(session, start)) as Store.Decision;
      expect(
        yield* Effect.isFailure(service.client(viewer, { op: "prepare", decision, ...args })),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(service.client(operator, { op: "prepare", decision, ...args })),
      ).toBe(true);
      expect(
        yield* Effect.isFailure(
          service.client(external, { op: "requests", threadId: task.thread_id }),
        ),
      ).toBe(true);
      yield* service.client(session, {
        op: "abort",
        requestId: request.requestId,
        attemptId: decision.attemptId,
      });
      expect((yield* store.request(request.requestId)).state).toBe("pending");
      expect(
        yield* store.sql`SELECT 1 FROM bottega_base_channels WHERE state!='retired'`,
      ).toHaveLength(0);
    }).pipe(Effect.provide(services)),
);

it.live("pins an expansion to the original source and shows the existing date range", () =>
  Effect.gen(function* () {
    const { grant, host, store, task, session, pro, sources, scope, grants } = yield* setup;
    const service = yield* host.pipe(
      Effect.provideService(ServerEnvironment.ServerEnvironmentIdentity, {
        getEnvironmentId: Effect.succeed(EnvironmentId.make("test-recipient")),
      }),
    );
    const prior = yield* grant({ date: "today", dateField: "category", fields: ["amount"] });
    const original = (yield* store.request(prior.read.requestId)).binding_id;
    const query = { date: "last7" as const, dateField: "category", fields: ["amount"] };
    const { requestId, status } = yield* service.request(task, {
      source: "expenses",
      purpose: "Week",
      query,
    });
    expect(status).toBe("pending");
    expect((yield* store.request(requestId)).binding_id).toBe(original);
    const cards = (yield* service.client(session, {
      op: "requests",
      threadId: thread,
    })) as import("@t3tools/contracts/bottega").BaseApprovalCard[];
    expect(cards.find((c) => c.requestId === requestId)).toMatchObject({
      choices: [],
      binding: {
        pro: pro.identity.id,
        source: scope.source,
        tableId: scope.tableId,
        query: { date: "today" },
      },
      intent: { query: { date: "last7" } },
    });
    const preview = yield* sources.preview({ scope: { ...scope, query }, asked: task.asked });
    const start = {
      op: "start" as const,
      requestId,
      version: 1,
      pro: pro.identity,
      duration: "once" as const,
      scheduled: false,
      routes: ["https://source.example.org/"],
      scopeDigest: preview.digest,
    };
    expect(
      yield* Effect.flip(service.client(session, { ...start, pro: service.identity })),
    ).toMatchObject({ code: "denied" });
    const decision = (yield* service.client(session, start)) as Store.Decision;
    const other = yield* AppData.AppDataService;
    const { dataId } = yield* other.create({ appId: "books", name: "Ledger", timeZone: "UTC" });
    yield* other.migrate({
      dataId,
      source: "app:books",
      name: "expenses",
      tables: [{ name: "expenses", description: "Expenses" }],
      sql: "CREATE TABLE expenses(id INTEGER PRIMARY KEY,category TEXT,amount INTEGER)",
    });
    const alternate = yield* sources.describe({ kind: "appData", dataId });
    const args = {
      scope: { source: alternate.source, tableId: alternate.tables[0]!.id, query },
      asked: task.asked,
    };
    const different = yield* sources.preview(args);
    expect(
      yield* Effect.flip(
        grants.prepare(session, {
          op: "prepare",
          decision: { ...decision, scopeDigest: different.digest },
          ...args,
        }),
      ),
    ).toMatchObject({ code: "denied" });
    yield* grants.prepare(session, {
      op: "prepare",
      decision,
      scope: { ...scope, query },
      asked: task.asked,
    });
  }).pipe(Effect.provide(services)),
);

it.live("does not reuse a project table named x_history for an X request", () =>
  Effect.gen(function* () {
    const { database, sources, scope, grant, task, host, store } = yield* setup;
    yield* Effect.promise(() =>
      database.migrate("archive", "CREATE TABLE x_history (post_id TEXT PRIMARY KEY, body TEXT)", [
        { name: "x_history", description: "Project notes" },
      ]),
    );
    const catalog = yield* sources.describe({ kind: "project", projectId });
    scope.tableId = catalog.tables.find((t) => t.name === "x_history")!.id;
    const query = { fields: ["body"] };
    yield* grant(query);
    const service = yield* host;
    const request = (source: string) =>
      service.request(task, { source, purpose: "Read posts", query });
    expect((yield* request("x_history")).status).toBe("approved");
    expect((yield* request("X")).status).toBe("pending");
    // Older recipients recorded "X" for every x_history, including project tables.
    yield* store.sql`UPDATE bottega_base_bindings SET summary=json_set(summary,'$.name','X')`;
    const x = yield* request("x");
    expect(x.status).toBe("pending");
    expect((yield* store.request(x.requestId)).binding_id).toBeNull();
  }).pipe(Effect.provide(services)),
);

it.live("chooses among sources before checking coverage and never combines two grants", () =>
  Effect.gen(function* () {
    const { grant, host, store, task, session, pro } = yield* setup;
    const service = yield* host;
    const a = yield* grant({ fields: ["amount"] }, "project", true);
    const b = yield* grant({ fields: ["category"] }, "project", true);
    const amount = (yield* store.request(a.read.requestId)).binding_id!;
    const category = (yield* store.request(b.read.requestId)).binding_id!;
    const intent = { source: "Ledger", purpose: "Total", query: { fields: ["amount"] } };
    const selected = { ...task, selection_id: "rows", selection_binding: category };
    const specific = yield* service.request(selected, intent);
    expect((yield* store.request(specific.requestId)).binding_id).toBe(amount);
    const combined = yield* service.request(task, {
      ...intent,
      query: { fields: ["amount", "category"] },
    });
    expect(combined.status).toBe("pending");
    expect((yield* store.request(combined.requestId)).binding_id).toBeTruthy();
    yield* store.sql`INSERT INTO bottega_base_bindings SELECT 'other','second','other-grant',project_id,generation,NULL,1,1,
      json_set(summary,'$.source.environmentId','second'),0,NULL,'other-channel' FROM bottega_base_bindings WHERE binding_id=${category}`;
    const { requestId, status } = yield* service.request(task, intent);
    expect(status).toBe("pending");
    const list = Effect.fn("test.list")(function* () {
      return (
        (yield* service.client(session, {
          op: "requests",
          threadId: thread,
        })) as import("@t3tools/contracts/bottega").BaseApprovalCard[]
      ).find((c) => c.requestId === requestId)!;
    });
    const choices = (yield* list()).choices;
    expect(choices).toHaveLength(2);
    expect(choices).toContainEqual(
      expect.objectContaining({
        bindingId: amount,
        pro: pro.identity.id,
        covered: true,
        target: { kind: "project", projectId },
      }),
    );
    expect(choices).toContainEqual(
      expect.objectContaining({ bindingId: "other", pro: "second", covered: false }),
    );
    const choose = { op: "choose" as const, requestId, version: 1, bindingId: "other" };
    expect(yield* service.client(session, choose)).toMatchObject({ state: "pending" });
    expect(yield* list()).toMatchObject({
      choices: [],
      binding: { pro: "second", query: { fields: ["category"] } },
    });
    expect(
      yield* Effect.isFailure(
        service.client(session, { ...choose, version: 2, bindingId: amount }),
      ),
    ).toBe(true);
    expect(
      yield* store.sql`SELECT 1 FROM bottega_base_outbox WHERE event_id LIKE ${"base-resume:" + requestId + ":%"}`,
    ).toHaveLength(0);
    const second = yield* service.request(task, {
      ...intent,
      query: { fields: ["amount"], search: "9" },
    });
    expect(
      yield* service.client(session, { ...choose, requestId: second.requestId, bindingId: amount }),
    ).toMatchObject({ state: "approved" });
    expect(
      yield* store.sql`SELECT 1 FROM bottega_base_outbox WHERE event_id LIKE ${"base-resume:" + second.requestId + ":%"}`,
    ).toHaveLength(1);

    // A record-only grant identifies a source, but cannot answer a table-wide question.
    yield* store.sql`UPDATE bottega_base_bindings SET summary=json_set(summary,'$.selected',json('true')) WHERE binding_id='other'`;
    const broad = { ...intent, query: { fields: ["amount"], search: "Travel" } };
    const ambiguous = yield* service.request(task, broad);
    expect(ambiguous.status).toBe("pending");
    const cards = (yield* service.client(session, {
      op: "requests",
      threadId: thread,
    })) as import("@t3tools/contracts/bottega").BaseApprovalCard[];
    expect(cards.find((c) => c.requestId === ambiguous.requestId)?.choices).toContainEqual(
      expect.objectContaining({ bindingId: "other", covered: false }),
    );
    yield* store.sql`UPDATE bottega_base_bindings SET suspended=1 WHERE binding_id<>'other'`;
    const only = yield* service.request(task, {
      ...intent,
      query: { fields: ["category"], search: "Books" },
    });
    expect(only.status).toBe("pending");
    expect((yield* store.request(only.requestId)).binding_id).toBe("other");
  }).pipe(Effect.provide(services)),
);

it.live("uses one covering grant for an opaque selection even when the question omits fields", () =>
  Effect.gen(function* () {
    const { host, store, scope, session, task, database, sources, grants } = yield* setup;
    const service = yield* host;
    yield* Effect.promise(() => database.exec("INSERT INTO expenses VALUES(1,'Travel',9)"));
    for (const field of ["category", "amount"]) {
      const query = { fields: [field] };
      const { row, task: reservation } = yield* store.setup(recipient, query);
      const args = { scope: { ...scope, query }, asked: reservation.asked };
      const { digest } = yield* sources.preview(args);
      const decision = (yield* service.client(session, {
        op: "start",
        requestId: row.request_id,
        version: 1,
        pro: service.identity,
        duration: "project",
        scheduled: false,
        routes: [],
        scopeDigest: digest,
      })) as Store.Decision;
      yield* service.client(session, { op: "prepare", decision, ...args });
      yield* service.client(session, {
        op: "confirm",
        requestId: row.request_id,
        attemptId: decision.attemptId,
      });
    }
    const bindings = yield* grants.bindings(task);
    expect(bindings).toHaveLength(2);
    const first = bindings[0]!,
      second = bindings[1]!;
    const { query } = JSON.parse(second.summary) as { query: BaseQuery };
    const { selectionId } = yield* sources.save({ ...scope, query }, session.sessionId);
    yield* store.sql`UPDATE bottega_base_tasks SET selection_id=${selectionId},selection_binding=${first.binding_id} WHERE task_id=${task.task_id}`;
    const selected = yield* store.active(task.task_id);
    const { requestId } = yield* service.request(selected, {
      source: "selection",
      purpose: "Review",
      query: {},
    });
    const answer = yield* service.read(selected, requestId);
    expect(answer).toMatchObject({
      status: "complete",
      rows: query.fields![0] === "amount" ? [{ amount: 9 }] : [{ category: "Travel" }],
    });
    expect((yield* store.request(requestId)).binding_id).toBe(second.binding_id);
  }).pipe(Effect.provide(services)),
);

it.live("reuses an approved distinct count for an interactive request and a schedule", () =>
  Effect.gen(function* () {
    const { host, store, grant, input, task } = yield* setup;
    const service = yield* host;
    const query: BaseQuery = {
      fields: ["amount"],
      distinct: "category",
      aggregate: { group: "amount", fn: "count", field: "category" },
    };
    const approved = yield* grant(query, "project", true);
    const intent = { source: "Ledger", purpose: "Count categories", query };
    const next = yield* service.request(task, intent);
    expect(next.status).toBe("approved");
    expect((yield* approved.query({ requestId: next.requestId })).rows).toEqual([]);
    const alarm = { ...input, origin: "scheduled" as const, runId: "alarm", messageId: "alarm" };
    const ref = yield* store.begin(alarm);
    const scheduled = yield* store.resolve({ ...alarm, ref: ref! }, false);
    expect((yield* service.request(scheduled, intent)).status).toBe("approved");
    expect(
      yield* Effect.flip(
        service.request(scheduled, {
          ...intent,
          query: { ...query, search: "Travel" },
        }),
      ),
    ).toMatchObject({ code: "missing" });

    // The source already groups event-backed history by post, hiding post_id from recipients.
    yield* store.sql`UPDATE bottega_base_bindings SET summary=json_set(summary,
      '$.table','x_history','$.name','X','$.xTable',json('true'),
      '$.query',json('{"fields":[],"aggregate":{"group":"handle","fn":"count"}}'))`;
    const posts: BaseQuery = {
      distinct: "post_id",
      aggregate: { group: "handle", fn: "count", field: "post_id" },
    };
    expect(
      (yield* service.request(scheduled, { ...intent, source: "X", query: posts })).status,
    ).toBe("approved");
  }).pipe(Effect.provide(services)),
);

it.live(
  "stops a schedule with zero or multiple sources without asking the next client to choose",
  () =>
    Effect.gen(function* () {
      const { host, store, grant, input } = yield* setup;
      const service = yield* host;
      yield* grant({ fields: ["amount"] }, "project", true);
      const sameTable = yield* grant({ fields: ["category"] }, "project", true);
      const scheduled = {
        ...input,
        origin: "scheduled" as const,
        runId: "alarm",
        messageId: "alarm",
      };
      const ref = yield* store.begin(scheduled);
      const task = yield* store.resolve({ ...scheduled, ref: ref! }, false);
      const intent = { source: "expenses", purpose: "Total", query: { fields: ["amount"] } };
      const matched = yield* service.request(task, intent);
      expect(matched.status).toBe("approved");
      expect((yield* store.request(matched.requestId)).binding_id).not.toBe(
        (yield* store.request(sameTable.read.requestId)).binding_id,
      );
      expect(
        yield* Effect.flip(service.request(task, { ...intent, source: "private" })),
      ).toMatchObject({ code: "missing" });
      yield* store.sql`INSERT INTO bottega_base_bindings SELECT 'another','second','second',project_id,generation,NULL,1,1,summary,0,NULL,'second' FROM bottega_base_bindings WHERE scheduled=1 AND grant_id=${sameTable.read.grantId}`;
      expect(yield* Effect.flip(service.request(task, intent))).toMatchObject({
        code: "ambiguous",
      });
      expect(
        yield* store.sql`SELECT 1 FROM bottega_base_requests WHERE state='pending'`,
      ).toHaveLength(0);
      const interactive = { ...input, runId: "question", messageId: "question" };
      const nextRef = yield* store.begin(interactive);
      const user = yield* store.resolve({ ...interactive, ref: nextRef! }, false);
      expect((yield* service.request(user, intent)).status).toBe("pending");
    }).pipe(Effect.provide(services)),
);

it.live("binds each page to its question and grant and charges retries only once", () =>
  Effect.gen(function* () {
    const { grant, caller, database, mini, grants, store, sources, pro } = yield* setup;
    yield* Effect.promise(() =>
      database.exec(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101) INSERT INTO expenses SELECT i,'Books',i FROM n",
      ),
    );
    const approved = yield* grant({ fields: ["amount"] });
    const first = yield* approved.query();
    expect(first.complete).toBe(false);
    expect(first.rows).toHaveLength(100);
    const cursor = first.cursor!;
    const command = { ...approved.read, cursor };
    const reopened = yield* makeGrants(pro.identity, sources);
    expect((yield* reopened.query(mini.identity, command)).rows).toEqual([{ amount: 101 }]);
    expect((yield* reopened.query(mini.identity, command)).rows).toEqual([{ amount: 101 }]);
    for (const altered of [
      { ...command, cursor: { ...cursor, offset: 1 } },
      { ...command, requestId: "other" },
      { ...command, caller: { ...caller, taskId: "followup" } },
    ])
      expect(yield* Effect.isFailure(grants.query(mini.identity, altered))).toBe(true);
    const pages = yield* store.sql`SELECT * FROM bottega_base_pages`;
    expect(pages).toHaveLength(2);
    yield* store.sql`UPDATE bottega_base_pages SET bytes=9000000`;
    expect(yield* Effect.isFailure(approved.query({ requestId: "more" }))).toBe(true);
    yield* grants.revoke(command.grantId, 1);
    expect(yield* Effect.isFailure(reopened.query(mini.identity, command))).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.live(
  "challenges only unrecognized enrollment keys and honors renewed authenticated sessions",
  () =>
    Effect.gen(function* () {
      const { host, session, sessions } = yield* setup;
      const service = yield* host;
      const device = yield* principal("client");
      const transport = yield* makeTransport(device);
      const connect = Effect.fn("test.enroll")(function* (operator: typeof session, code?: string) {
        const body = yield* transport.send(service.identity, "client", "request", "connect", {
          op: "connect",
          ...(code ? { code } : {}),
        });
        const result = yield* service.packet(operator, {
          version: 1,
          packet: JSON.stringify({ peer: device.identity, body }),
        });
        return (yield* transport.receive(service.identity, result.packet, {
          direction: "response",
          purposes: ["client"],
          requestId: "connect",
        })).data;
      });
      expect(yield* connect(session)).toEqual({ ok: false, error: "verify" });
      const local = (yield* service.client(
        { ...session, trustedBaseTransport: true },
        { op: "deviceCode" },
      )) as { code: string };
      expect(yield* connect(session, local.code.split(" ")[1])).toMatchObject({ ok: true });
      const renewal = yield* sessions.issue({ subject: "owner" });
      expect(yield* connect({ ...session, sessionId: renewal.sessionId })).toMatchObject({
        ok: true,
      });
      const different = yield* sessions.issue({ subject: "other" });
      expect(
        yield* connect({ ...session, subject: "other", sessionId: different.sessionId }),
      ).toEqual({ ok: false, error: "verify" });
    }).pipe(Effect.provide(services)),
);

it.live(
  "renews both channel directions from a signed peer announcement without reactivating retirement",
  () =>
    Effect.gen(function* () {
      const { host, session, mini, grants, store } = yield* setup;
      const service = yield* host;
      const peer = yield* makeTransport(mini);
      for (const direction of ["in", "out"] as const) {
        yield* grants.saveChannel(
          session,
          mini.identity,
          ["https://previous.example"],
          direction,
          direction,
        );
      }
      yield* store.sql`UPDATE bottega_base_channels SET state='active'`;
      yield* grants.retire(mini.identity.id, "out", "g", 1);
      const packet = yield* peer.send(service.identity, "routes", "request", "routes", [
        "https://current.example",
      ]);
      const cmd = { op: "refreshRoutes" as const, packet };
      expect(yield* service.client(session, cmd)).toMatchObject({ updated: true });
      expect(yield* Effect.isFailure(service.client(session, cmd))).toBe(true);
      expect((yield* grants.channel(mini.identity.id, "in", "in")).routes[0]).toBe(
        "https://current.example/",
      );
      expect((yield* grants.channel(mini.identity.id, "out", "out", true)).routes[0]).toBe(
        "https://current.example/",
      );
      expect(yield* Effect.isFailure(grants.channel(mini.identity.id, "out", "out"))).toBe(true);
    }).pipe(Effect.provide(services)),
);

it.live("protects management values on the wire and rechecks read and operate scopes", () =>
  Effect.gen(function* () {
    const { host, session } = yield* setup;
    const service = yield* host;
    const apps = yield* AppData.AppDataService;
    const { dataId } = yield* apps.create({ appId: "books", name: "Books", timeZone: "UTC" });
    yield* apps.migrate({
      dataId,
      source: "app:books",
      name: "books",
      tables: [{ name: "books", description: "Books" }],
      sql: "CREATE TABLE books(id INTEGER PRIMARY KEY,title TEXT NOT NULL)",
    });
    const device = yield* principal("client");
    const transport = yield* makeTransport(device);
    const request = Effect.fn("test.manage")(function* (command: unknown, readonly = false) {
      const body = yield* transport.send(
        service.identity,
        "client",
        "request",
        "management",
        command,
      );
      const packet = JSON.stringify({ peer: device.identity, body });
      expect(packet).not.toContain("private title");
      const result = yield* service.packet(
        {
          ...session,
          trustedBaseTransport: true,
          ...(readonly ? { scopes: ["orchestration:read"] as const } : {}),
        },
        { version: 1, packet },
      );
      expect(result.packet).not.toContain("private title");
      return (yield* transport.receive(service.identity, result.packet, {
        direction: "response",
        purposes: ["client"],
        requestId: "management",
      })).data;
    });
    yield* request({ op: "connect" });
    const exec = {
      op: "manageWrite",
      action: "exec",
      input: {
        dataId,
        sql: "INSERT INTO books(title) VALUES(?)",
        params: ["private title"],
        source: "user",
      },
    };
    expect(yield* request(exec, true)).toMatchObject({ ok: false, error: "denied" });
    expect(
      yield* Effect.isFailure(request({ ...exec, input: { ...exec.input, source: "agent" } })),
    ).toBe(true);
    expect(yield* request(exec)).toMatchObject({ ok: true, value: { changes: 1 } });
    const query = {
      op: "manageRead",
      action: "query",
      input: { dataId, sql: "SELECT title FROM books", params: [], limit: 50, offset: 0 },
    };
    expect(yield* request(query, true)).toMatchObject({
      ok: true,
      value: { rows: [{ title: "private title" }] },
    });
    const remove = { op: "manageWrite", action: "delete", input: { dataId } };
    expect(yield* request(remove, true)).toMatchObject({ ok: false, error: "denied" });
    expect(yield* request(remove)).toMatchObject({ ok: true });
    expect(
      yield* request({ op: "manageRead", action: "summary", input: { dataId } }, true),
    ).toEqual({ ok: false, error: "missing" });
  }).pipe(Effect.provide(services)),
);

it.live("refreshes only a still-live recipient reference on its original thread", () =>
  Effect.gen(function* () {
    const { host, session, store } = yield* setup;
    const service = yield* host;
    yield* store.sql`INSERT INTO bottega_base_references VALUES('base_ref',${thread},'chosen',NULL,${(yield* Clock.currentTimeMillis) + 60000})`;
    const cmd = {
      op: "renewReference" as const,
      threadId: thread,
      selectionId: "chosen",
      ref: "base_ref",
    };
    expect(yield* Effect.isFailure(service.client(session, { ...cmd, selectionId: "other" }))).toBe(
      true,
    );
    expect(yield* service.client(session, cmd)).toEqual({ renewed: true });
    expect(
      yield* store.sql`SELECT 1 FROM bottega_base_references WHERE expires>${(yield* Clock.currentTimeMillis) + 86000000}`,
    ).toHaveLength(1);
    yield* store.sql`UPDATE bottega_base_references SET expires=0`;
    expect(yield* Effect.isFailure(service.client(session, cmd))).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.live("shows suspended local grants for review and keeps scratch access task-only", () =>
  Effect.gen(function* () {
    const { host, store, session } = yield* setup;
    const service = yield* host;
    const apps = yield* AppData.AppDataService;
    const { dataId } = yield* apps.create({ appId: "books", name: "Books", timeZone: "UTC" });
    yield* apps.migrate({
      dataId,
      source: "app:books",
      name: "books",
      tables: [{ name: "books", description: "Books" }],
      sql: "CREATE TABLE books(id INTEGER PRIMARY KEY,title TEXT)",
    });
    yield* store.sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('scratch','Drafts','/drafts','[]','t','t')`;
    yield* store.sql`INSERT INTO bottega_base_legacy_grants VALUES (${dataId},'reading','["books"]','old'),(${dataId},'scratch','["books"]','old')`;
    const catalog = (yield* service.client(session, {
      op: "describe",
      target: { kind: "appData", dataId },
    })) as import("@t3tools/contracts/bottega").BaseCatalog;
    const tableId = catalog.tables[0]!.id;
    const result = yield* service.client(session, {
      op: "grants",
      source: catalog.source,
      tableId,
      review: true,
    });
    expect(result).toMatchObject({
      rows: [],
      legacy: expect.arrayContaining([
        { table: "books", tableId, projectId: "reading", title: "Reading", scratch: false },
        { table: "books", tableId, projectId: "scratch", title: "Drafts", scratch: true },
      ]),
    });
    expect(
      yield* Effect.isFailure(
        service.client(session, { op: "setup", projectId: ProjectId.make("scratch"), query: {} }),
      ),
    ).toBe(true);
    expect(yield* store.sql`SELECT 1 FROM bottega_base_grants`).toHaveLength(0);
  }).pipe(Effect.provide(services)),
);

it.live("isolates personal Base profiles by verified device across direct session renewal", () =>
  Effect.gen(function* () {
    const { host, session, sessions } = yield* setup;
    const service = yield* host;
    const connect = Effect.fn("test.connect")(function* (proofKeyThumbprint: string) {
      const subject = "one-time-token";
      const renewed = yield* sessions.issue({ subject, proofKeyThumbprint });
      const result = yield* service.client(
        { ...session, sessionId: renewed.sessionId, subject, proofKeyThumbprint },
        { op: "connect" },
      );
      return (result as { profile: string }).profile;
    });
    const first = yield* connect("first-profile");
    expect(yield* connect("first-profile")).toBe(first);
    expect(yield* connect("other-profile")).not.toBe(first);
  }).pipe(Effect.provide(services)),
);

it.live(
  "shows ended access instead of offering offline retry after the recipient suspends a grant",
  () =>
    Effect.gen(function* () {
      const { host, grant, session, task, store, pro } = yield* setup;
      const { read } = yield* grant({});
      const service = yield* host;
      yield* service.client(session, {
        op: "suspend",
        pro: pro.identity.id,
        grantId: read.grantId,
        version: 1,
      });
      const result = yield* Effect.flip(service.read(task, read.requestId));
      expect(result).toMatchObject({ code: "ended" });
      const cards = yield* service.client(session, { op: "requests", threadId: task.thread_id });
      expect(cards).toMatchObject([{ state: "suspended" }]);
      const stored = yield* store.request(read.requestId);
      expect(
        yield* Effect.isFailure(
          service.client(session, {
            op: "retry",
            requestId: read.requestId,
            version: stored.version,
          }),
        ),
      ).toBe(true);
    }).pipe(Effect.provide(services)),
);

it.live("retires only the obsolete table generation when the same project approves it again", () =>
  Effect.gen(function* () {
    const { grant, database, store } = yield* setup;
    const obsolete = yield* grant({ fields: ["amount"] });
    {
      using external = new NodeSqlite.DatabaseSync(database.filename);
      external.exec("INSERT INTO expenses VALUES(1,'Books',4)");
    }
    expect(yield* Effect.isFailure(obsolete.query())).toBe(true);
    const renewed = yield* grant({ fields: ["amount", "category"] });
    const aggregate = yield* grant({
      aggregate: { group: "category", fn: "sum", field: "amount" },
    });
    expect((yield* renewed.query()).rows).toEqual([{ amount: 4, category: "Books" }]);
    expect((yield* aggregate.query()).rows).toEqual([{ category: "Books", amount: 4 }]);
    const retired =
      yield* store.sql`SELECT grant_id FROM bottega_base_grants WHERE revoked IS NOT NULL`;
    expect(retired).toEqual([{ grant_id: obsolete.read.grantId }]);
    expect(yield* store.sql`SELECT ref FROM bottega_base_outbox WHERE kind='revoke'`).toEqual([
      { ref: obsolete.read.grantId },
    ]);
  }).pipe(Effect.provide(services)),
);

it.live(
  "renews a live selection for the approval window without extending an expired reference",
  () =>
    Effect.gen(function* () {
      const { sources, scope, session, store } = yield* setup;
      const { selectionId } = yield* sources.save(scope, session.sessionId);
      const now = yield* Clock.currentTimeMillis;
      yield* store.sql`UPDATE bottega_base_selections SET expires=${now + 10_000} WHERE selection_id=${selectionId}`;
      yield* sources.preview({ scope, asked: now, selectionId });
      const [saved] = yield* store.sql<{
        expires: number;
      }>`SELECT expires FROM bottega_base_selections WHERE selection_id=${selectionId}`;
      expect(saved!.expires).toBeGreaterThanOrEqual(now + Store.dayMs + Store.answerMs);
      yield* store.sql`UPDATE bottega_base_selections SET expires=${now} WHERE selection_id=${selectionId}`;
      expect(yield* Effect.isFailure(sources.preview({ scope, asked: now, selectionId }))).toBe(
        true,
      );
    }).pipe(Effect.provide(services)),
);

it.live("keeps the approved selection after draft cleanup and rejects a different reference", () =>
  Effect.gen(function* () {
    const { sources, scope, session, store, database, prepare, grants, mini, caller } =
      yield* setup;
    yield* Effect.promise(() =>
      database.exec("INSERT INTO expenses VALUES(1,'Books',8),(2,'Travel',10)"),
    );
    const checked = yield* sources.plan(scope, caller.asked);
    const page = yield* sources.query(scope.source, checked.plan);
    const { selectionId } = yield* sources.save(
      { ...scope, records: [page.keys[0]!] },
      session.sessionId,
    );
    const { d, cmd } = yield* prepare({}, "once", false, selectionId);
    const settled = yield* grants.settle(mini.identity, cmd);
    if (settled.state !== "committed") return yield* Effect.die("No grant");
    const read = {
      op: "query" as const,
      caller,
      grantId: settled.grantId,
      requestId: d.requestId,
      version: 1,
      query: {},
      selectionId,
    };
    yield* store.sql`DELETE FROM bottega_base_selections WHERE selection_id=${selectionId}`;
    expect((yield* grants.query(mini.identity, read)).rows).toEqual([page.rows[0]]);
    expect(
      yield* Effect.isFailure(grants.query(mini.identity, { ...read, selectionId: "other" })),
    ).toBe(true);
  }).pipe(Effect.provide(services)),
);
