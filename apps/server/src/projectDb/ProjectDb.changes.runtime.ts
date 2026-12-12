/**
 * [INPUT]: The isolated project fixture, the ProjectDb service, and the change feed.
 * [OUTPUT]: Repeatable checks for change subscriptions and for the idle close of a watched project.
 * [POS]: Runs with ProjectDb.runtime.ts under both standalone Node and the Node bundled with Electron.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Node's own test runner exercises the real filesystem and a separate SQLite process.
import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodeTest from "node:test";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as Changes from "./Changes.ts";
import {
  create,
  expense,
  fixture,
  projectId,
  secondId,
  slowCount,
} from "./ProjectDb.process-fixture.ts";
import { ProjectDb } from "./ProjectDb.ts";

const watch = (service: ProjectDb["Service"]) =>
  Stream.runDrain(service.subscribe({ projectId, tables: [] })).pipe(
    Effect.forkScoped({ startImmediately: true }),
  );

// Timers of one length fire in the order they start. The recorded exit of an unwatched project
// opened now therefore shows that the idle limit of every earlier call has passed.
const passIdleLimit = Effect.fnUntraced(function* (
  db: Awaited<ReturnType<typeof fixture>>,
  service: ProjectDb["Service"],
) {
  const other = db.root + "-other";
  yield* Effect.promise(() => NodeFSP.mkdir(other));
  db.projects.set(secondId, { ...db.projects.get(projectId)!, workspaceRoot: other });
  yield* service.tables({ projectId: secondId });
  yield* Effect.promise(() => db.exits.at(-1)!);
});

const isOpen = (exit: Promise<unknown>) =>
  Effect.promise(async () => (await Promise.race([exit, "open"])) === "open");

NodeTest.test(
  "a watched project keeps its database process, so a table version outlives the idle limit",
  async () => {
    await using db = await fixture({}, 20);
    await db.create();
    await db.exec("INSERT INTO expenses (amount) VALUES (35)");
    const result = await db.run((service) =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* watch(service);
          const read = yield* service.query({
            projectId,
            sql: "SELECT id FROM expenses",
            withTableVersion: "expenses",
          });
          yield* passIdleLimit(db, service);
          const deleted = yield* service.exec({
            projectId,
            sql: "DELETE FROM expenses WHERE id = ?",
            params: [1],
            guard: { kind: "delete", table: "expenses", version: read.tableVersion! },
            source: "user",
          });
          const { rows } = yield* service.query({ projectId, sql: "SELECT id FROM expenses" });
          return { deleted, rows, open: yield* isOpen(db.exits[0]!) };
        }),
      ),
    );
    NodeAssert.equal(result.deleted.rejected, undefined);
    NodeAssert.equal(result.deleted.changes, 1);
    NodeAssert.deepEqual(result.rows, []);
    NodeAssert.equal(result.open, true);
  },
);

NodeTest.test("a project closes its database process after its last subscriber ends", async () => {
  await using db = await fixture({}, 20);
  const open = await db.run((service) =>
    Effect.scoped(
      Effect.gen(function* () {
        yield* watch(service);
        yield* passIdleLimit(db, service);
        return yield* isOpen(db.exits[0]!);
      }),
    ),
  );
  NodeAssert.equal(open, true);
  NodeAssert.deepEqual(await db.exits[0], [null, "SIGKILL"]);
});

NodeTest.test("a subscriber from before a process restart receives a later write", async () => {
  await using db = await fixture({ query: 100 });
  const ledger = { name: "ledger", description: "Expense audit trail" };
  await db.migrate("ledger", "CREATE TABLE ledger (amount INTEGER)", [ledger]);
  const change = await db.collectChanges(
    Effect.gen(function* () {
      const service = yield* ProjectDb;
      // A watched project is never idle-closed, so a time limit ends its database process.
      yield* Effect.ignore(service.query({ projectId, sql: slowCount }));
      yield* Effect.promise(() => db.exits.at(-1)!);
      yield* service.exec({ projectId, sql: "INSERT INTO ledger VALUES (35)", source: "agent" });
    }),
  );
  NodeAssert.deepEqual(change.tables, ["ledger"]);
  NodeAssert.deepEqual((await db.query("SELECT amount FROM ledger")).rows, [{ amount: 35 }]);
});

NodeTest.test("a table-filtered change includes a trigger's writes after commit", async () => {
  await using db = await fixture();
  await db.migrate(
    "expense_log",
    `${create}; CREATE TABLE ledger (amount INTEGER);
     CREATE TRIGGER log_expense AFTER INSERT ON expenses
     BEGIN INSERT INTO ledger VALUES (NEW.amount); END;`,
    [expense, { name: "ledger", description: "Expense audit trail" }],
  );
  const changes = await db.collectChanges(
    ProjectDb.use((service) =>
      service.exec({
        projectId,
        sql: "INSERT INTO expenses (amount) VALUES (35)",
        source: "agent",
      }),
    ),
  );
  NodeAssert.deepEqual(changes.tables, ["expenses", "ledger"]);
  NodeAssert.equal(changes.schemaChanged, false);
  NodeAssert.deepEqual((await db.query("SELECT * FROM ledger")).rows, [{ amount: 35 }]);
});

NodeTest.test(
  "unrelated changes cannot displace a pending notification for a watched table",
  async () => {
    const received = await Effect.runPromise(
      Effect.gen(function* () {
        const changes = yield* Changes.make();
        const waiting = yield* Deferred.make<void>();
        const resume = yield* Deferred.make<void>();
        const target = { projectId, tables: ["expenses"], schemaChanged: false } as const;
        const subscriber = yield* changes.subscribe({ projectId, tables: ["EXPENSES"] }).pipe(
          Stream.tap((change) =>
            change.source === "user"
              ? Deferred.succeed(waiting, undefined).pipe(Effect.andThen(Deferred.await(resume)))
              : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
          Effect.forkChild({ startImmediately: true }),
        );
        yield* changes.publish({ ...target, source: "user" });
        yield* Deferred.await(waiting);
        yield* changes.publish({ ...target, source: "agent" });
        for (let i = 0; i < 260; i++) {
          yield* changes.publish({ ...target, projectId: secondId, source: "agent" });
          yield* changes.publish({ ...target, tables: ["unwatched"], source: "agent" });
        }
        yield* changes.publish({ ...target, source: "app" });
        yield* Deferred.succeed(resume, undefined);
        return yield* Fiber.join(subscriber);
      }),
    );
    NodeAssert.deepEqual(
      received.map(({ source }) => source),
      ["user", "agent"],
    );
  },
);
