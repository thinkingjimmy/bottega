/**
 * [INPUT]: A project workspace root path and the BaseTableIndex decoder and size limit.
 * [OUTPUT]: Read-only missing-database preflight classifying a project as `has_db`, `blank_never_used_base`, or `blocked_missing_db` with residual paths.
 * [POS]: Pre-pack database guard for Bottega project move. Uses lstat and O_RDONLY|O_NOFOLLOW only; never opens SQLite or creates files.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Read-only preflight uses lstat and O_RDONLY|O_NOFOLLOW directly to avoid opening SQLite or following symlinks.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { baseIndexMaxBytes, decodeBaseIndex } from "../../projectDb/tableIndex/BaseTableIndex.ts";

const READ_ONLY_NOFOLLOW_FLAGS =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);

export type ProjectMoveDbPreflightResult =
  | {
      readonly status: "has_db";
      readonly dbBytes: number;
      readonly walBytes: number;
    }
  | {
      readonly status: "blank_never_used_base";
    }
  | {
      readonly status: "blocked_missing_db";
      readonly residualPaths: ReadonlyArray<string>;
      readonly reasons: ReadonlyArray<string>;
    };

type StatOutcome =
  | { readonly kind: "ok"; readonly stat: NodeFS.Stats }
  | { readonly kind: "missing" }
  | { readonly kind: "error"; readonly detail: string };

function errorCodeOf(cause: unknown): string | undefined {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    const code = (cause as { readonly code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}

async function lstatSafe(target: string): Promise<StatOutcome> {
  try {
    return { kind: "ok", stat: await NodeFSP.lstat(target) };
  } catch (cause) {
    const code = errorCodeOf(cause);
    if (code === "ENOENT") return { kind: "missing" };
    return {
      kind: "error",
      detail: code ?? (cause instanceof Error ? cause.message : String(cause)),
    };
  }
}

async function readRegularFileNoFollow(
  target: string,
  maxBytes?: number,
): Promise<
  | { readonly ok: true; readonly stat: NodeFS.Stats; readonly content?: string }
  | { readonly ok: false; readonly detail: string }
> {
  let fd: NodeFSP.FileHandle | undefined;
  try {
    fd = await NodeFSP.open(target, READ_ONLY_NOFOLLOW_FLAGS);
    const stat = await fd.stat();
    if (!stat.isFile()) {
      return { ok: false, detail: "not a regular file" };
    }
    if (maxBytes !== undefined && stat.size > maxBytes) {
      return { ok: false, detail: `exceeds ${maxBytes} bytes` };
    }
    const content = maxBytes !== undefined ? await fd.readFile("utf8") : undefined;
    return content === undefined ? { ok: true, stat } : { ok: true, stat, content };
  } catch (cause) {
    const code = errorCodeOf(cause);
    return {
      ok: false,
      detail: code ?? (cause instanceof Error ? cause.message : String(cause)),
    };
  } finally {
    await fd?.close().catch(() => undefined);
  }
}

/** Read-only preflight of `<workspaceRoot>/.bottega/` without opening or creating SQLite. */
export async function preflightProjectDbReadOnly(
  workspaceRoot: string,
): Promise<ProjectMoveDbPreflightResult> {
  const bottegaDir = NodePath.join(workspaceRoot, ".bottega");
  const dirOutcome = await lstatSafe(bottegaDir);
  if (dirOutcome.kind === "missing") {
    return { status: "blank_never_used_base" };
  }
  if (dirOutcome.kind === "error") {
    return {
      status: "blocked_missing_db",
      residualPaths: [".bottega"],
      reasons: [`.bottega could not be inspected (${dirOutcome.detail})`],
    };
  }
  if (!dirOutcome.stat.isDirectory()) {
    return {
      status: "blocked_missing_db",
      residualPaths: [".bottega"],
      reasons: [".bottega is not a regular directory"],
    };
  }

  const dbPath = NodePath.join(bottegaDir, "data.db");
  const dbOutcome = await lstatSafe(dbPath);
  if (dbOutcome.kind === "error") {
    return {
      status: "blocked_missing_db",
      residualPaths: [".bottega/data.db"],
      reasons: [`.bottega/data.db could not be inspected (${dbOutcome.detail})`],
    };
  }

  if (dbOutcome.kind === "ok") {
    if (!dbOutcome.stat.isFile()) {
      return {
        status: "blocked_missing_db",
        residualPaths: [".bottega/data.db"],
        reasons: [".bottega/data.db is not a regular file"],
      };
    }
    const dbCheck = await readRegularFileNoFollow(dbPath);
    if (!dbCheck.ok) {
      return {
        status: "blocked_missing_db",
        residualPaths: [".bottega/data.db"],
        reasons: [`.bottega/data.db could not be opened read-only (${dbCheck.detail})`],
      };
    }

    let walBytes = 0;
    for (const suffix of ["-wal", "-shm", "-journal"] as const) {
      const sidecarOutcome = await lstatSafe(dbPath + suffix);
      const rel = `.bottega/data.db${suffix}`;
      if (sidecarOutcome.kind === "error") {
        return {
          status: "blocked_missing_db",
          residualPaths: [rel],
          reasons: [`${rel} could not be inspected (${sidecarOutcome.detail})`],
        };
      }
      if (sidecarOutcome.kind === "ok") {
        if (!sidecarOutcome.stat.isFile()) {
          return {
            status: "blocked_missing_db",
            residualPaths: [rel],
            reasons: [`${rel} is not a regular file`],
          };
        }
        if (suffix === "-wal") walBytes = sidecarOutcome.stat.size;
      }
    }

    return { status: "has_db", dbBytes: dbCheck.stat.size, walBytes };
  }

  // data.db is absent; check all residual database indicators read-only.
  const residualPaths: string[] = [];
  const reasons: string[] = [];

  for (const suffix of ["-wal", "-shm", "-journal"] as const) {
    const rel = `.bottega/data.db${suffix}`;
    const sidecarOutcome = await lstatSafe(dbPath + suffix);
    if (sidecarOutcome.kind === "ok") {
      residualPaths.push(rel);
      reasons.push(`${rel} exists without .bottega/data.db`);
    } else if (sidecarOutcome.kind === "error") {
      residualPaths.push(rel);
      reasons.push(`${rel} could not be inspected (${sidecarOutcome.detail})`);
    }
  }

  const indexPath = NodePath.join(bottegaDir, "base-index.json");
  const indexOutcome = await lstatSafe(indexPath);
  if (indexOutcome.kind === "error") {
    residualPaths.push(".bottega/base-index.json");
    reasons.push(`.bottega/base-index.json could not be inspected (${indexOutcome.detail})`);
  } else if (indexOutcome.kind === "ok") {
    if (!indexOutcome.stat.isFile()) {
      residualPaths.push(".bottega/base-index.json");
      reasons.push(".bottega/base-index.json is not a regular file");
    } else {
      const indexRead = await readRegularFileNoFollow(indexPath, baseIndexMaxBytes);
      if (!indexRead.ok || indexRead.content === undefined) {
        residualPaths.push(".bottega/base-index.json");
        reasons.push(
          `.bottega/base-index.json is unreadable or corrupt (${indexRead.ok ? "empty" : indexRead.detail})`,
        );
      } else {
        try {
          const parsed = decodeBaseIndex(indexRead.content);
          const migrationId = parsed.migrationId ?? 0;
          if (parsed.tables.length > 0 || migrationId > 0) {
            residualPaths.push(".bottega/base-index.json");
            reasons.push(
              `.bottega/base-index.json references ${parsed.tables.length} table(s) with migrationId=${migrationId}`,
            );
          }
        } catch {
          residualPaths.push(".bottega/base-index.json");
          reasons.push(".bottega/base-index.json is corrupt or does not match v1 schema");
        }
      }
    }
  }

  const migrationsDir = NodePath.join(bottegaDir, "migrations");
  const migrationsOutcome = await lstatSafe(migrationsDir);
  if (migrationsOutcome.kind === "error") {
    residualPaths.push(".bottega/migrations");
    reasons.push(`.bottega/migrations could not be inspected (${migrationsOutcome.detail})`);
  } else if (migrationsOutcome.kind === "ok") {
    if (!migrationsOutcome.stat.isDirectory()) {
      residualPaths.push(".bottega/migrations");
      reasons.push(".bottega/migrations is not a regular directory");
    } else {
      try {
        const sqlFiles = (await NodeFSP.readdir(migrationsDir))
          .filter((entry) => /\.sql$/i.test(entry))
          .toSorted();
        if (sqlFiles.length > 0) {
          for (const file of sqlFiles) {
            residualPaths.push(`.bottega/migrations/${file}`);
          }
          reasons.push(`.bottega/migrations contains ${sqlFiles.length} migration file(s)`);
        }
      } catch (cause) {
        residualPaths.push(".bottega/migrations");
        reasons.push(
          `.bottega/migrations could not be listed (${errorCodeOf(cause) ?? String(cause)})`,
        );
      }
    }
  }

  const backupsDir = NodePath.join(bottegaDir, "backups");
  const backupsOutcome = await lstatSafe(backupsDir);
  if (backupsOutcome.kind === "error") {
    residualPaths.push(".bottega/backups");
    reasons.push(`.bottega/backups could not be inspected (${backupsOutcome.detail})`);
  } else if (backupsOutcome.kind === "ok") {
    if (!backupsOutcome.stat.isDirectory()) {
      residualPaths.push(".bottega/backups");
      reasons.push(".bottega/backups is not a regular directory");
    } else {
      try {
        const backupEntries = (await NodeFSP.readdir(backupsDir)).toSorted();
        if (backupEntries.length > 0) {
          for (const entry of backupEntries) {
            residualPaths.push(`.bottega/backups/${entry}`);
          }
          reasons.push(`.bottega/backups is non-empty (${backupEntries.length} file(s))`);
        }
      } catch (cause) {
        residualPaths.push(".bottega/backups");
        reasons.push(
          `.bottega/backups could not be listed (${errorCodeOf(cause) ?? String(cause)})`,
        );
      }
    }
  }

  if (residualPaths.length > 0) {
    return {
      status: "blocked_missing_db",
      residualPaths,
      reasons,
    };
  }

  return { status: "blank_never_used_base" };
}
