/**
 * [INPUT]: An isolated project directory and the mode selected by the SQLite runtime tests.
 * [OUTPUT]: The isolated project fixture, whose connection workers record the exit of each SQLite process, and a separate Bottega writer with barriers for lock contention and interrupted backups.
 * [POS]: The fixtures shared by ProjectDb.runtime.ts and ProjectDb.changes.runtime.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- This fixture controls a native SQLite subprocess.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectDbError } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { makeConnectionWorkers, type TimeLimits } from "./ConnectionWorker.ts";
import { make, ProjectDb } from "./ProjectDb.ts";

type Message = "ready" | "blocked" | "backup-started" | { readonly id: number };
type Mode = "contend" | "interrupt-backup";

// Preload the barriers inside SQLite itself, which reports to the test through the fixture stdout.
const barriers: Record<Mode, string> = {
  contend: `
    const { DatabaseSync } = require("node:sqlite");
    const execute = DatabaseSync.prototype.exec;
    let reported = false;
    DatabaseSync.prototype.exec = function (sql) {
      try {
        return execute.call(this, sql);
      } catch (cause) {
        if (!reported && sql === "BEGIN IMMEDIATE" && /locked/i.test(cause.message)) {
          reported = true;
          require("node:fs").writeSync(1, '"blocked"\\n');
        }
        throw cause;
      }
    };
  `,
  "interrupt-backup": `
    const fs = require("node:fs");
    const path = require("node:path");
    const { openSync } = fs;
    fs.openSync = (target, flags, mask) => {
      const fd = openSync(target, flags, mask);
      if (typeof target === "string" && path.basename(path.dirname(target)) === "backups") {
        fs.writeSync(1, '"backup-started"\\n');
        process.kill(process.pid, "SIGKILL");
      }
      return fd;
    };
  `,
};

export function spawnProjectDb(root: string, name: string, mode: Mode) {
  const barrier = NodePath.join(NodePath.dirname(root), `barrier-${mode}.cjs`);
  NodeFS.writeFileSync(barrier, barriers[mode]);
  const child = NodeChildProcess.spawn(
    process.execPath,
    [import.meta.filename, root, name, barrier, mode],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const exited = NodeEvents.EventEmitter.once(child, "exit");
  const lines = NodeReadline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    async next(): Promise<Message> {
      const line = await lines.next();
      NodeAssert.ok(!line.done, "The SQLite subprocess exited before reporting its next event.");
      return JSON.parse(line.value) as Message;
    },
    start: () => child.stdin.end("start\n"),
    exited,
    async [Symbol.asyncDispose]() {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
    },
  };
}

/** Each entry settles with the exit code and signal of one SQLite process, in spawn order. */
function recordedWorkers() {
  const exits: Array<Promise<unknown[]>> = [];
  const workers = makeConnectionWorkers((...args) => {
    const child = NodeChildProcess.spawn(...args);
    exits.push(NodeEvents.EventEmitter.once(child, "close"));
    return child;
  });
  return { exits, workers };
}

export const projectId = ProjectId.make("project:runtime-test");
export const secondId = ProjectId.make("project:runtime-test-other");
export const expense = { name: "expenses", description: "Daily expenses" };
export const create = "CREATE TABLE expenses (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)";
// SQLite needs seconds to count these rows, and it cannot stop in the middle of the count.
export const slowCount =
  "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 20000000) SELECT count(*) FROM c";

/**
 * Gives only `slowCount` the short time limits. Every other call keeps its own limit, because a busy
 * machine can need longer than a short limit to start the process or save one row.
 */
function limitSlowCount(
  workers: ReturnType<typeof makeConnectionWorkers>,
  limits: { readonly [Op in keyof TimeLimits]?: number | undefined },
): ReturnType<typeof makeConnectionWorkers> {
  return {
    ...workers,
    async open(...args) {
      const connection = await workers.open(...args);
      const { call } = connection;
      connection.call = (op, input, limit, ...rest) => {
        const { sql, migration } = (input ?? {}) as { sql?: string; migration?: { sql: string } };
        const slow = (sql ?? migration?.sql)?.includes(slowCount);
        return call(op, input, (slow && limits[op as keyof TimeLimits]) || limit, ...rest);
      };
      return connection;
    },
  };
}

/** The `query`, `exec` and `migrate` limits hold only for a `slowCount` statement. */
export async function fixture(
  { query, exec, migrate, ...timeLimits }: Partial<TimeLimits> = {},
  idleLimit?: number,
) {
  const temporary = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-db-test-"));
  const root = NodePath.join(temporary, "project");
  const folder = NodePath.join(root, ".bottega");
  const filename = NodePath.join(folder, "data.db");
  const migrations = NodePath.join(folder, "migrations");
  await NodeFSP.mkdir(root);
  const project = { workspaceRoot: root, title: "Expenses", createdAt: "2026-01-01T00:00:00.000Z" };
  const projects = new Map([[projectId, project]]);
  const { exits, workers: recorded } = recordedWorkers();
  const workers = limitSlowCount(recorded, { query, exec, migrate });
  const find = (id: ProjectId) => Effect.sync(() => Option.fromNullishOr(projects.get(id)));
  const newRuntime = (customWorkers?: ReturnType<typeof makeConnectionWorkers>) =>
    ManagedRuntime.make(
      Layer.effect(
        ProjectDb,
        make(find, { timeLimits, idleLimit, workers: customWorkers ?? workers }),
      ),
    );
  let runtime = newRuntime();
  const peers = new Set<ReturnType<typeof newRuntime>>();
  const run = <A, E>(operation: (db: ProjectDb["Service"]) => Effect.Effect<A, E>) =>
    runtime.runPromise(ProjectDb.use(operation));
  return {
    root,
    folder,
    filename,
    migrations,
    projects,
    exits,
    run,
    openPeer(customWorkers?: ReturnType<typeof makeConnectionWorkers>) {
      const peer = newRuntime(customWorkers);
      peers.add(peer);
      return {
        run: <A, E>(operation: (db: ProjectDb["Service"]) => Effect.Effect<A, E>) =>
          peer.runPromise(ProjectDb.use(operation)),
        async close() {
          peers.delete(peer);
          await peer.dispose();
        },
      };
    },
    async restart() {
      await runtime.dispose();
      runtime = newRuntime();
    },
    query: (sql: string, extra?: { limit?: number; offset?: number }) =>
      run((db) => db.query({ projectId, sql, ...extra })),
    exec: (sql: string, params?: ReadonlyArray<number | string | boolean | null>) =>
      run((db) =>
        db.exec({ projectId, sql, ...(params === undefined ? {} : { params }), source: "agent" }),
      ),
    migrate: (name: string, sql: string, tables?: ReadonlyArray<typeof expense>) =>
      run((db) =>
        db.migrate({
          projectId,
          name,
          sql,
          ...(tables === undefined ? {} : { tables }),
          source: "agent",
        }),
      ),
    create: () => run((db) => db.createTable({ projectId, ...expense, sql: create })),
    tables: () => run((db) => db.tables({ projectId })),
    collectChanges: (write: Effect.Effect<unknown, ProjectDbError, ProjectDb>) =>
      runtime.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const db = yield* ProjectDb;
            const subscriber = yield* Stream.runHead(
              db.subscribe({ projectId, tables: ["ledger"] }),
            ).pipe(Effect.forkChild({ startImmediately: true }));
            yield* write;
            return Option.getOrThrow(yield* Fiber.join(subscriber));
          }),
        ),
      ),
    async [Symbol.asyncDispose]() {
      for (const peer of peers) await peer.dispose();
      peers.clear();
      await runtime.dispose();
      await NodeFSP.rm(temporary, { recursive: true, force: true });
    },
  };
}

async function runChild(root: string, name: string, barrier: string, mode: string) {
  const workers = makeConnectionWorkers((command, args, options) =>
    NodeChildProcess.spawn(command, ["--require", barrier, ...args], {
      ...options,
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    }),
  );
  const send = (event: Message) => NodeFS.writeSync(1, JSON.stringify(event) + "\n");
  const runtime = ManagedRuntime.make(
    Layer.effect(
      ProjectDb,
      make(
        () =>
          Effect.succeedSome({
            workspaceRoot: root,
            title: "Subprocess ledger",
            createdAt: "2026-01-01T00:00:00.000Z",
          }),
        { workers },
      ),
    ),
  );
  const projectId = ProjectId.make("subprocess-ledger");
  try {
    await runtime.runPromise(ProjectDb.use((db) => db.tables({ projectId })));
    send("ready");
    await NodeEvents.EventEmitter.once(process.stdin, "data");
    const result = await runtime.runPromise(
      ProjectDb.use((db) =>
        db.migrate({
          projectId,
          name,
          sql: `CREATE TABLE ${name} (id INTEGER)`,
          tables: [{ name, description: "Subprocess test table" }],
          source: "agent",
        }),
      ),
    );
    send(result);
  } catch (cause) {
    if (mode !== "interrupt-backup") throw cause;
  } finally {
    await runtime.dispose();
  }
}

if (import.meta.main) {
  const [, , root, name, barrier, mode] = process.argv;
  NodeAssert.ok(root && name && barrier && mode);
  await runChild(root, name, barrier, mode);
}
