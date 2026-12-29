/**
 * [INPUT]: Node child-process IPC, the worker source and messages of worker/Host.ts, and migration metadata.
 * [OUTPUT]: makeConnectionWorkers and time limits for one SQLite subprocess per open project.
 * [POS]: Parent side of the process boundary. ProjectDb.ts calls it for all SQL and migration file work.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- Process exit and the operation deadline arbitrate access to SQLite.
import * as NodeChildProcess from "node:child_process";
import * as NodeSea from "node:sea";
import { ProjectDbError, ProjectDbMigrationMetadata } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import type { BaseFileTracker } from "./BaseFileIdentity.ts";
import { workerSource, type FromWorker, type Operations, type ToWorker } from "./worker/Host.ts";
import type { CommittedMigration } from "./worker/Migrator.ts";

export interface TimeLimits {
  readonly query: number;
  readonly exec: number;
  readonly tables: number;
  readonly migrate: number;
  readonly createTable: number;
  readonly vacuumSnapshot: number;
}

export const defaultTimeLimits: TimeLimits = {
  query: 10_000,
  exec: 10_000,
  tables: 10_000,
  migrate: 60_000,
  createTable: 60_000,
  vacuumSnapshot: 60_000,
};

const decodeMetadata = Schema.decodeUnknownSync(ProjectDbMigrationMetadata);
const dbError = (message: string) => new ProjectDbError({ code: "db_error", message });

export type ConnectionWorker = Awaited<
  ReturnType<ReturnType<typeof makeConnectionWorkers>["open"]>
>;

export function makeConnectionWorkers(
  spawn: (
    command: string,
    args: string[],
    options: NodeChildProcess.SpawnOptions,
  ) => NodeChildProcess.ChildProcess = NodeChildProcess.spawn,
) {
  const connections = new Set<{ readonly close: () => Promise<void> }>();

  function spawnWorker(lease?: Awaited<ReturnType<BaseFileTracker>>) {
    const sea = NodeSea.isSea();
    const child = spawn(
      process.execPath,
      sea
        ? ["__project-db-worker"]
        : ["--input-type=commonjs", "--eval", "process.once('message', source => eval(source))"],
      {
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        serialization: "advanced",
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      },
    );
    const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const send = (message: ToWorker | string) => {
      if (child.connected) child.send(message);
    };

    let pending:
      | {
          settle: (result: Extract<FromWorker, { type: "done" | "failed" }>) => void;
          fail: (error: ProjectDbError) => void;
          onRecovered: ((migration: CommittedMigration) => void) | undefined;
          committing: boolean;
          finalCommit: boolean;
        }
      | undefined;
    let discarded = false;
    let stopping: Promise<void> | undefined;

    let closing: Promise<void> | undefined;
    const close = () => stop(dbError("The project database closed."));
    const handle = {
      close() {
        if (closing) return closing;
        if (!lease || pending || discarded) return close();
        // Only an idle, healthy worker can attest to the last generation it observed.
        closing = lease
          .finish(async () => {
            const generation = await call("baseGeneration", null, 1500);
            await close();
            return generation;
          })
          .catch(close);
        return closing;
      },
    };

    const stop = (error: ProjectDbError) => {
      if (stopping !== undefined) return stopping;
      discarded = true;
      child.kill("SIGKILL");
      stopping = exited.then(() => {
        pending?.fail(error);
        connections.delete(handle);
      });
      return stopping;
    };

    const shutdownGracefully = () => {
      if (stopping !== undefined) return stopping;
      discarded = true;
      stopping = exited.then(() => {
        connections.delete(handle);
      });
      if (child.connected) send({ shutdown: true });
      else child.kill("SIGKILL");
      return stopping;
    };

    child.on("message", (message: FromWorker) => {
      if (discarded || pending === undefined) return;
      switch (message.type) {
        case "decode": {
          let decoded: ProjectDbMigrationMetadata | null = null;
          try {
            decoded = decodeMetadata(message.raw);
          } catch {
            // The child reports the operation that required this metadata.
          }
          send({ decoded });
          break;
        }
        case "commit":
          pending.committing = true;
          pending.finalCommit = message.final;
          send({ commit: true });
          break;
        case "commitFinished":
          pending.committing = false;
          break;
        case "recovered":
          pending.onRecovered?.(message.migration);
          break;
        case "done":
        case "failed":
          pending.settle(message);
          break;
      }
    });
    child.on("error", () => {
      if (!discarded) void stop(dbError("The project database process stopped."));
    });
    child.once("disconnect", () => {
      if (!discarded) void stop(dbError("The project database process disconnected."));
    });
    child.once("close", () => {
      if (!discarded) {
        discarded = true;
        connections.delete(handle);
        pending?.fail(dbError("The project database process stopped."));
      }
    });

    function call<Op extends keyof Operations>(
      op: Op,
      input: Operations[Op]["input"],
      limit: number,
      onRecovered?: (migration: CommittedMigration) => void,
      caller: "app" | "host" | "agent" = "agent",
    ): Promise<Operations[Op]["output"]> {
      if (discarded) return Promise.reject(dbError("The project database process stopped."));
      return new Promise((resolve, reject) => {
        let timer = setTimeout(() => {
          if (pending?.committing || pending?.finalCommit) {
            timer = setTimeout(() => {
              void stop(
                dbError(
                  "The project database process stopped during commit. Check the database before retrying.",
                ),
              );
            }, 5_000);
            return;
          }
          void stop(
            dbError(
              `The project database operation passed its time limit of ${limit / 1000} seconds and was cancelled. It saved no changes.`,
            ),
          );
        }, limit);
        const finish = () => {
          clearTimeout(timer);
          pending = undefined;
        };
        pending = {
          committing: false,
          finalCommit: false,
          settle(result) {
            finish();
            if (result.type === "done") resolve(result.value as Operations[Op]["output"]);
            else reject(new ProjectDbError({ code: result.code, message: result.message }));
          },
          fail(error) {
            finish();
            reject(error);
          },
          onRecovered,
        };
        // The operation and its corresponding input are paired by the caller.
        send({ op, input, caller } as ToWorker);
      });
    }

    connections.add(handle);
    if (!sea) send(workerSource);
    return {
      call,
      isDiscarded: () => discarded,
      close: handle.close,
      shutdownGracefully,
    };
  }

  async function open(
    directory: Operations["open"]["input"],
    openLimit: number,
    track?: BaseFileTracker,
  ) {
    const options = typeof directory === "string" ? { directory } : directory;
    const lease = await track?.(options.directory);
    const worker = spawnWorker(lease);
    let recoveredTables: ReadonlyArray<string> = [];
    const connection = {
      call: worker.call,
      get recoveredTables() {
        return recoveredTables;
      },
      isDiscarded: worker.isDiscarded,
      close: worker.close,
    };

    try {
      recoveredTables = await worker.call(
        "open",
        lease ? { ...options, baseGeneration: lease.generation } : directory,
        openLimit,
      );
    } catch (cause) {
      await connection.close();
      throw cause;
    }
    return connection;
  }

  async function queryReadOnly(
    directory: string,
    request: Operations["queryReadOnly"]["input"]["request"],
    limit: number,
    caller: "host" | "app" | "agent" = "agent",
  ): Promise<Operations["queryReadOnly"]["output"]> {
    const worker = spawnWorker();
    try {
      return await worker.call("queryReadOnly", { directory, request }, limit, undefined, caller);
    } finally {
      await worker.shutdownGracefully();
    }
  }

  async function tablesReadOnly(
    directory: string,
    limit: number,
    caller: "host" | "app" | "agent" = "agent",
  ): Promise<Operations["tablesReadOnly"]["output"]> {
    const worker = spawnWorker();
    try {
      return await worker.call("tablesReadOnly", { directory }, limit, undefined, caller);
    } finally {
      await worker.shutdownGracefully();
    }
  }

  async function inspect<
    Op extends
      | "appRecordsReadOnly"
      | "metadataReadOnly"
      | "transactionReadOnly"
      | "appStorageReadOnly",
  >(
    op: Op,
    input: Operations[Op]["input"],
    limit: number,
    caller: "host" | "app" | "agent" = "agent",
  ): Promise<Operations[Op]["output"]> {
    const worker = spawnWorker();
    try {
      return await worker.call(op, input, limit, undefined, caller);
    } finally {
      await worker.shutdownGracefully();
    }
  }

  async function vacuumSnapshotReadOnly(
    directory: string,
    tempPath: string,
    limit: number,
  ): Promise<Operations["vacuumSnapshotReadOnly"]["output"]> {
    const worker = spawnWorker();
    try {
      return await worker.call("vacuumSnapshotReadOnly", { directory, tempPath }, limit);
    } finally {
      await worker.shutdownGracefully();
    }
  }

  async function verifyAttachmentTargetReadOnly(
    directory: string,
    request: Operations["verifyAttachmentTargetReadOnly"]["input"]["request"],
    limit: number,
    caller: "host" | "app" | "agent" = "agent",
  ): Promise<Operations["verifyAttachmentTargetReadOnly"]["output"]> {
    const worker = spawnWorker();
    try {
      return await worker.call(
        "verifyAttachmentTargetReadOnly",
        { directory, request },
        limit,
        undefined,
        caller,
      );
    } finally {
      await worker.shutdownGracefully();
    }
  }

  return {
    open,
    queryReadOnly,
    tablesReadOnly,
    inspect,
    vacuumSnapshotReadOnly,
    verifyAttachmentTargetReadOnly,
    closeAll: () => Promise.all([...connections].map((connection) => connection.close())),
  };
}
