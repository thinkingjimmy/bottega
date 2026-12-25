/**
 * [INPUT]: Host SqlClient (`bottega_project_move_outgoing`, `bottega_project_move_moved_out`, `bottega_project_move_incoming`, `projection_projects`) and Bottega project move contracts.
 * [OUTPUT]: `ProjectMoveFence` service, `IncomingProjectCreateMoveId`, `filterActiveProjectShells`, `filterDurableActiveProjectShells`, `formatProjectMoveFenceMessage`, and `layer` providing unified cross-service write fencing, incoming workspace reservations, in-flight write draining, and moved-out workspace indexing.
 * [POS]: Single source of truth for blocking writes, scheduled tasks, auto-pull, and folder re-adds on moving or moved-out projects across ProjectDb, AppRegistry, ProjectService, Orchestrator, ScheduledTaskService, and VCS auto-pull.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Normalizes workspace root keys using realpathSync fallback for macOS /var vs /private/var parity.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { EnvironmentId, IsoDateTime, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  MovedOutProjectNotice,
  ProjectMoveId,
  ProjectMoveInProgressError,
  ProjectMovedOutError,
} from "@t3tools/contracts/bottega";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import * as Stream from "effect/Stream";

export interface MovingFenceEntry {
  readonly kind: "moving";
  readonly projectId: ProjectId;
  readonly moveId: ProjectMoveId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly workspaceRoot: string | null;
}

export interface MovedOutFenceEntry {
  readonly kind: "moved_out";
  readonly notice: MovedOutProjectNotice;
}

export type ProjectMoveFenceEntry = MovingFenceEntry | MovedOutFenceEntry;

interface OutgoingHydrationRow {
  readonly project_id: string;
  readonly move_id: string;
  readonly target_environment_id: string;
  readonly target_label: string;
  readonly workspace_root: string | null;
}

interface MovedOutHydrationRow {
  readonly project_id: string;
  readonly workspace_root: string;
  readonly move_id: string;
  readonly target_environment_id: string;
  readonly target_label: string;
  readonly target_project_id: string;
  readonly moved_at: string;
}

interface IncomingWorkspaceHydrationRow {
  readonly move_id: string;
  readonly final_dir: string;
  readonly target_project_id: string | null;
}

interface IncomingWorkspaceReservation {
  readonly moveId: ProjectMoveId;
  readonly workspaceRoot: string;
  readonly allowedProjectId: ProjectId | null;
}

/**
 * Normalizes a workspace path for fence lookups, resolving symlinks when the path exists on disk
 * so macOS `/var/...` and `/private/var/...` aliases always map to the same key.
 */
function normalizeFenceWorkspaceKey(workspaceRoot: string): string {
  const resolved = NodePath.resolve(workspaceRoot.trim());
  try {
    return normalizeProjectPathForComparison(NodeFS.realpathSync(resolved));
  } catch {
    return normalizeProjectPathForComparison(resolved);
  }
}

export function filterActiveProjectShells<T extends { readonly id: ProjectId }>(
  shells: ReadonlyArray<T>,
  fence: ProjectMoveFence["Service"] | undefined,
): ReadonlyArray<T> {
  return fence === undefined ? shells : shells.filter((shell) => !fence.isMovedOut(shell.id));
}

/**
 * Filters active project shells against both the durable `bottega_project_move_moved_out` table
 * (participating in the caller's active SQLite read transaction when called inside
 * `sql.withTransaction`) and the in-memory `ProjectMoveFence`.
 */
export const filterDurableActiveProjectShells = Effect.fn(
  "ProjectMoveFence.filterDurableActiveProjectShells",
)(function* <T extends { readonly id: ProjectId }>(
  sql: SqlClient.SqlClient,
  shells: ReadonlyArray<T>,
  fence: ProjectMoveFence["Service"] | undefined,
) {
  if (fence === undefined || shells.length === 0) return shells;
  const rows = yield* sql<{ readonly project_id: string }>`
    SELECT project_id FROM bottega_project_move_moved_out
  `.pipe(NodeSqliteClient.readOnly);
  const durableMovedOut = new Set(rows.map((row) => row.project_id));
  return shells.filter((shell) => !durableMovedOut.has(shell.id) && !fence.isMovedOut(shell.id));
});

export function formatProjectMoveFenceMessage(entry: ProjectMoveFenceEntry): string {
  if (entry.kind === "moving") {
    return `This project is currently moving to ${entry.targetLabel} and is read-only until the move finishes.`;
  }
  return `This project was moved to ${entry.notice.targetLabel} and is read-only on this computer.`;
}

function toFenceError(
  entry: ProjectMoveFenceEntry,
): ProjectMoveInProgressError | ProjectMovedOutError {
  if (entry.kind === "moving") {
    return new ProjectMoveInProgressError({
      projectId: entry.projectId,
      moveId: entry.moveId,
      targetLabel: entry.targetLabel,
      message: formatProjectMoveFenceMessage(entry),
    });
  }
  return new ProjectMovedOutError({
    notice: entry.notice,
    message: formatProjectMoveFenceMessage(entry),
  });
}

export const IncomingProjectCreateMoveId = Context.Reference<ProjectMoveId | undefined>(
  "bottega/bottega/projectMove/IncomingProjectCreateMoveId",
  { defaultValue: () => undefined },
);

export class ProjectMoveFence extends Context.Service<
  ProjectMoveFence,
  {
    readonly get: (projectId: ProjectId) => ProjectMoveFenceEntry | undefined;
    readonly getMovedOut: (projectId: ProjectId) => MovedOutProjectNotice | undefined;
    readonly getByWorkspaceRoot: (workspaceRoot: string) => ProjectMoveFenceEntry | undefined;
    readonly getMovedOutByWorkspaceRoot: (
      workspaceRoot: string,
    ) => MovedOutProjectNotice | undefined;
    readonly isFenced: (projectId: ProjectId) => boolean;
    readonly isMoving: (projectId: ProjectId) => boolean;
    readonly isMovedOut: (projectId: ProjectId) => boolean;
    readonly isDurablyMovedOut: (projectId: ProjectId) => Effect.Effect<boolean, SqlError.SqlError>;
    readonly isWorkspaceFenced: (workspaceRoot: string) => boolean;
    readonly listMovedOut: () => ReadonlyArray<MovedOutProjectNotice>;
    readonly assertWritable: (
      projectId: ProjectId,
    ) => Effect.Effect<void, ProjectMoveInProgressError | ProjectMovedOutError>;
    readonly assertWorkspaceNotMovedOut: (
      workspaceRoot: string,
    ) => Effect.Effect<void, ProjectMovedOutError>;
    readonly assertWorkspaceAvailableForCreate: (
      workspaceRoot: string,
      projectId: ProjectId,
    ) => Effect.Effect<void, ProjectMovedOutError | ProjectMoveInProgressError>;
    readonly reserveIncomingWorkspace: (input: {
      readonly workspaceRoot: string;
      readonly moveId: ProjectMoveId;
      readonly allowedProjectId: ProjectId | null;
    }) => Effect.Effect<void>;
    readonly releaseIncomingWorkspace: (moveId: ProjectMoveId) => Effect.Effect<void>;
    /**
     * Checks writability synchronously and tracks an in-flight write until completion so
     * `drainProjectWrites` can wait deterministically without sleeps or polling.
     */
    readonly trackWrite: <A, E, R>(
      projectId: ProjectId,
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | ProjectMoveInProgressError | ProjectMovedOutError, R>;
    /** Waits until all in-flight writes tracked for `projectId` have finished. */
    readonly drainProjectWrites: (projectId: ProjectId) => Effect.Effect<void>;
    readonly setMoving: (input: {
      readonly projectId: ProjectId;
      readonly moveId: ProjectMoveId;
      readonly targetEnvironmentId: EnvironmentId;
      readonly targetLabel: string;
      readonly workspaceRoot: string | null;
    }) => Effect.Effect<void>;
    readonly clearMoving: (
      projectId: ProjectId,
      expectedMoveId?: ProjectMoveId,
    ) => Effect.Effect<void>;
    readonly setMovedOut: (notice: MovedOutProjectNotice) => Effect.Effect<void>;
    readonly clearMovedOutByWorkspaceRoot: (workspaceRoot: string) => Effect.Effect<void>;
    readonly reload: Effect.Effect<void, SqlError.SqlError>;
    readonly changes: Stream.Stream<ProjectId>;
  }
>()("bottega/bottega/projectMove/ProjectMoveFence") {}

const makeProjectMoveFence = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const changePubSub = yield* PubSub.sliding<ProjectId>(64);
  const byProjectId = new Map<ProjectId, ProjectMoveFenceEntry>();
  const movingByRoot = new Map<string, MovingFenceEntry>();
  const movedOutByRoot = new Map<string, MovedOutProjectNotice>();
  const movedOutRootKeysByProjectId = new Map<ProjectId, ReadonlyArray<string>>();
  const movingRootKeysByProjectId = new Map<ProjectId, ReadonlyArray<string>>();
  const incomingByRoot = new Map<string, IncomingWorkspaceReservation>();
  const incomingRootKeysByMoveId = new Map<ProjectMoveId, ReadonlyArray<string>>();
  const inFlightWrites = new Map<ProjectId, number>();
  const drainWaiters = new Map<ProjectId, Array<Deferred.Deferred<void>>>();

  const rootKeysFor = (workspaceRoot: string): ReadonlyArray<string> => {
    const resolvedKey = normalizeProjectPathForComparison(NodePath.resolve(workspaceRoot.trim()));
    const canonicalKey = normalizeFenceWorkspaceKey(workspaceRoot);
    return resolvedKey === canonicalKey ? [canonicalKey] : [resolvedKey, canonicalKey];
  };

  const removeMovingIndex = (projectId: ProjectId): void => {
    const keys = movingRootKeysByProjectId.get(projectId);
    if (keys !== undefined) {
      for (const key of keys) {
        if (movingByRoot.get(key)?.projectId === projectId) {
          movingByRoot.delete(key);
        }
      }
      movingRootKeysByProjectId.delete(projectId);
    }
  };

  const removeMovedOutIndex = (projectId: ProjectId): void => {
    const keys = movedOutRootKeysByProjectId.get(projectId);
    if (keys !== undefined) {
      for (const key of keys) {
        if (movedOutByRoot.get(key)?.projectId === projectId) {
          movedOutByRoot.delete(key);
        }
      }
      movedOutRootKeysByProjectId.delete(projectId);
    }
  };

  const removeIncomingIndex = (moveId: ProjectMoveId): void => {
    const keys = incomingRootKeysByMoveId.get(moveId);
    if (keys !== undefined) {
      for (const key of keys) {
        if (incomingByRoot.get(key)?.moveId === moveId) {
          incomingByRoot.delete(key);
        }
      }
      incomingRootKeysByMoveId.delete(moveId);
    }
  };

  const putIncoming = (reservation: IncomingWorkspaceReservation): void => {
    removeIncomingIndex(reservation.moveId);
    if (reservation.workspaceRoot.trim().length === 0) return;
    const keys = rootKeysFor(reservation.workspaceRoot);
    for (const key of keys) {
      incomingByRoot.set(key, reservation);
    }
    incomingRootKeysByMoveId.set(reservation.moveId, keys);
  };

  const putMoving = (entry: MovingFenceEntry): void => {
    removeMovingIndex(entry.projectId);
    byProjectId.set(entry.projectId, entry);
    if (entry.workspaceRoot !== null && entry.workspaceRoot.trim().length > 0) {
      const keys = rootKeysFor(entry.workspaceRoot);
      for (const key of keys) {
        movingByRoot.set(key, entry);
      }
      movingRootKeysByProjectId.set(entry.projectId, keys);
    }
  };

  const putMovedOut = (notice: MovedOutProjectNotice): void => {
    removeMovingIndex(notice.projectId);
    removeMovedOutIndex(notice.projectId);
    const keys = rootKeysFor(notice.workspaceRoot);
    for (const key of keys) {
      const previous = movedOutByRoot.get(key);
      if (previous !== undefined && previous.projectId !== notice.projectId) {
        removeMovedOutIndex(previous.projectId);
        const existing = byProjectId.get(previous.projectId);
        if (existing?.kind === "moved_out") {
          byProjectId.delete(previous.projectId);
        }
      }
      movedOutByRoot.set(key, notice);
    }
    movedOutRootKeysByProjectId.set(notice.projectId, keys);
    byProjectId.set(notice.projectId, { kind: "moved_out", notice });
  };

  const reload: Effect.Effect<void, SqlError.SqlError> = Effect.gen(function* () {
    const [outgoingRows, movedOutRows, incomingRows] = yield* Effect.all([
      sql<OutgoingHydrationRow>`
        SELECT
          o.project_id,
          o.move_id,
          o.target_environment_id,
          o.target_label,
          p.workspace_root
        FROM bottega_project_move_outgoing o
        LEFT JOIN projection_projects p ON p.project_id = o.project_id
      `.pipe(NodeSqliteClient.readOnly),
      sql<MovedOutHydrationRow>`
        SELECT
          project_id,
          workspace_root,
          move_id,
          target_environment_id,
          target_label,
          target_project_id,
          moved_at
        FROM bottega_project_move_moved_out
        ORDER BY moved_at DESC, project_id ASC
      `.pipe(NodeSqliteClient.readOnly),
      sql<IncomingWorkspaceHydrationRow>`
        SELECT
          move_id,
          final_dir,
          target_project_id
        FROM bottega_project_move_incoming
        WHERE state IN ('committing', 'dir_moved')
          AND final_dir IS NOT NULL
      `.pipe(NodeSqliteClient.readOnly),
    ]);

    const previouslyFenced = new Set(byProjectId.keys());
    byProjectId.clear();
    movingByRoot.clear();
    movedOutByRoot.clear();
    movedOutRootKeysByProjectId.clear();
    movingRootKeysByProjectId.clear();
    incomingByRoot.clear();
    incomingRootKeysByMoveId.clear();

    for (const row of movedOutRows) {
      putMovedOut({
        projectId: ProjectId.make(row.project_id),
        workspaceRoot: row.workspace_root,
        moveId: ProjectMoveId.make(row.move_id),
        targetEnvironmentId: EnvironmentId.make(row.target_environment_id),
        targetLabel: row.target_label,
        targetProjectId: ProjectId.make(row.target_project_id),
        movedAt: IsoDateTime.make(row.moved_at),
      });
    }
    for (const row of outgoingRows) {
      putMoving({
        kind: "moving",
        projectId: ProjectId.make(row.project_id),
        moveId: ProjectMoveId.make(row.move_id),
        targetEnvironmentId: EnvironmentId.make(row.target_environment_id),
        targetLabel: row.target_label,
        workspaceRoot: row.workspace_root,
      });
    }
    for (const row of incomingRows) {
      putIncoming({
        moveId: ProjectMoveId.make(row.move_id),
        workspaceRoot: row.final_dir,
        allowedProjectId:
          row.target_project_id === null ? null : ProjectId.make(row.target_project_id),
      });
    }
    const affected = new Set([...previouslyFenced, ...byProjectId.keys()]);
    for (const projectId of affected) {
      yield* PubSub.publish(changePubSub, projectId).pipe(Effect.ignore);
    }
  });

  yield* reload;

  const get = (projectId: ProjectId): ProjectMoveFenceEntry | undefined =>
    byProjectId.get(projectId);

  const getMovedOutByWorkspaceRoot = (workspaceRoot: string): MovedOutProjectNotice | undefined => {
    if (workspaceRoot.trim().length === 0) return undefined;
    for (const key of rootKeysFor(workspaceRoot)) {
      const found = movedOutByRoot.get(key);
      if (found !== undefined) return found;
    }
    return undefined;
  };

  const getByWorkspaceRoot = (workspaceRoot: string): ProjectMoveFenceEntry | undefined => {
    if (workspaceRoot.trim().length === 0) return undefined;
    for (const key of rootKeysFor(workspaceRoot)) {
      const moving = movingByRoot.get(key);
      if (moving !== undefined) return moving;
      const movedOut = movedOutByRoot.get(key);
      if (movedOut !== undefined) return { kind: "moved_out", notice: movedOut };
    }
    return undefined;
  };

  const assertWritable = (
    projectId: ProjectId,
  ): Effect.Effect<void, ProjectMoveInProgressError | ProjectMovedOutError> =>
    Effect.suspend(() => {
      const entry = byProjectId.get(projectId);
      return entry === undefined ? Effect.void : Effect.fail(toFenceError(entry));
    });

  const getIncomingByWorkspaceRoot = (
    workspaceRoot: string,
  ): IncomingWorkspaceReservation | undefined => {
    if (workspaceRoot.trim().length === 0) return undefined;
    for (const key of rootKeysFor(workspaceRoot)) {
      const found = incomingByRoot.get(key);
      if (found !== undefined) return found;
    }
    return undefined;
  };

  const assertWorkspaceNotMovedOut = (
    workspaceRoot: string,
  ): Effect.Effect<void, ProjectMovedOutError> =>
    Effect.suspend(() => {
      const notice = getMovedOutByWorkspaceRoot(workspaceRoot);
      if (notice === undefined) return Effect.void;
      return Effect.fail(
        new ProjectMovedOutError({
          notice,
          message: formatProjectMoveFenceMessage({ kind: "moved_out", notice }),
        }),
      );
    });

  const assertWorkspaceAvailableForCreate = Effect.fn(
    "ProjectMoveFence.assertWorkspaceAvailableForCreate",
  )(function* (workspaceRoot: string, projectId: ProjectId) {
    const notice = getMovedOutByWorkspaceRoot(workspaceRoot);
    if (notice !== undefined) {
      return yield* new ProjectMovedOutError({
        notice,
        message: formatProjectMoveFenceMessage({ kind: "moved_out", notice }),
      });
    }
    const incoming = getIncomingByWorkspaceRoot(workspaceRoot);
    if (incoming !== undefined) {
      const authorizedMoveId = yield* IncomingProjectCreateMoveId;
      if (authorizedMoveId !== incoming.moveId || incoming.allowedProjectId !== projectId) {
        return yield* new ProjectMoveInProgressError({
          // Never leak the reserved internal `targetProjectId` to external callers.
          projectId,
          moveId: incoming.moveId,
          targetLabel: "this computer",
          message:
            "This folder is reserved by an incoming project move and cannot be added until import finishes.",
        });
      }
    }
  });

  const isDurablyMovedOut = Effect.fn("ProjectMoveFence.isDurablyMovedOut")(function* (
    projectId: ProjectId,
  ) {
    if (byProjectId.get(projectId)?.kind === "moved_out") return true;
    const rows = yield* sql<{ readonly project_id: string }>`
      SELECT project_id FROM bottega_project_move_moved_out WHERE project_id = ${projectId} LIMIT 1
    `.pipe(NodeSqliteClient.readOnly);
    return rows.length > 0;
  });

  const releaseWrite = Effect.fn("ProjectMoveFence.releaseWrite")(function* (projectId: ProjectId) {
    const remaining = (inFlightWrites.get(projectId) ?? 1) - 1;
    if (remaining > 0) {
      inFlightWrites.set(projectId, remaining);
      return;
    }
    inFlightWrites.delete(projectId);
    const waiters = drainWaiters.get(projectId);
    if (waiters !== undefined) {
      drainWaiters.delete(projectId);
      for (const waiter of waiters) {
        yield* Deferred.succeed(waiter, undefined).pipe(Effect.ignore);
      }
    }
  });

  const trackWrite: ProjectMoveFence["Service"]["trackWrite"] = (projectId, effect) =>
    Effect.acquireUseRelease(
      Effect.suspend(() => {
        const entry = byProjectId.get(projectId);
        if (entry !== undefined) {
          return Effect.fail(toFenceError(entry));
        }
        inFlightWrites.set(projectId, (inFlightWrites.get(projectId) ?? 0) + 1);
        return Effect.void;
      }),
      () => effect,
      () => releaseWrite(projectId),
    );

  const drainProjectWrites = (projectId: ProjectId): Effect.Effect<void> =>
    Effect.suspend(() => {
      if ((inFlightWrites.get(projectId) ?? 0) === 0) {
        return Effect.void;
      }
      return Deferred.make<void>().pipe(
        Effect.flatMap((deferred) => {
          if ((inFlightWrites.get(projectId) ?? 0) === 0) {
            return Effect.void;
          }
          const list = drainWaiters.get(projectId);
          if (list !== undefined) {
            list.push(deferred);
          } else {
            drainWaiters.set(projectId, [deferred]);
          }
          return Deferred.await(deferred);
        }),
      );
    });

  return ProjectMoveFence.of({
    get,
    getMovedOut: (projectId) => {
      const entry = byProjectId.get(projectId);
      return entry?.kind === "moved_out" ? entry.notice : undefined;
    },
    getByWorkspaceRoot,
    getMovedOutByWorkspaceRoot,
    isFenced: (projectId) => byProjectId.has(projectId),
    isMoving: (projectId) => byProjectId.get(projectId)?.kind === "moving",
    isMovedOut: (projectId) => byProjectId.get(projectId)?.kind === "moved_out",
    isDurablyMovedOut,
    isWorkspaceFenced: (workspaceRoot) => getByWorkspaceRoot(workspaceRoot) !== undefined,
    listMovedOut: () => {
      const seen = new Set<ProjectId>();
      const notices: MovedOutProjectNotice[] = [];
      for (const entry of byProjectId.values()) {
        if (entry.kind === "moved_out" && !seen.has(entry.notice.projectId)) {
          seen.add(entry.notice.projectId);
          notices.push(entry.notice);
        }
      }
      notices.sort((left, right) => right.movedAt.localeCompare(left.movedAt));
      return notices;
    },
    assertWritable,
    assertWorkspaceNotMovedOut,
    assertWorkspaceAvailableForCreate,
    reserveIncomingWorkspace: Effect.fn("ProjectMoveFence.reserveIncomingWorkspace")((input) =>
      Effect.sync(() => {
        putIncoming(input);
      }),
    ),
    releaseIncomingWorkspace: Effect.fn("ProjectMoveFence.releaseIncomingWorkspace")((moveId) =>
      Effect.sync(() => {
        removeIncomingIndex(moveId);
      }),
    ),
    trackWrite,
    drainProjectWrites,
    setMoving: Effect.fn("ProjectMoveFence.setMoving")(function* (input) {
      putMoving({
        kind: "moving",
        projectId: input.projectId,
        moveId: input.moveId,
        targetEnvironmentId: input.targetEnvironmentId,
        targetLabel: input.targetLabel,
        workspaceRoot: input.workspaceRoot,
      });
      yield* PubSub.publish(changePubSub, input.projectId).pipe(Effect.ignore);
    }),
    clearMoving: Effect.fn("ProjectMoveFence.clearMoving")(function* (projectId, expectedMoveId) {
      const current = byProjectId.get(projectId);
      if (
        current?.kind === "moving" &&
        (expectedMoveId === undefined || current.moveId === expectedMoveId)
      ) {
        removeMovingIndex(projectId);
        byProjectId.delete(projectId);
        yield* PubSub.publish(changePubSub, projectId).pipe(Effect.ignore);
      }
    }),
    setMovedOut: Effect.fn("ProjectMoveFence.setMovedOut")(function* (notice) {
      putMovedOut(notice);
      yield* PubSub.publish(changePubSub, notice.projectId).pipe(Effect.ignore);
    }),
    clearMovedOutByWorkspaceRoot: Effect.fn("ProjectMoveFence.clearMovedOutByWorkspaceRoot")(
      function* (workspaceRoot) {
        const cleared = new Set<ProjectId>();
        for (const key of rootKeysFor(workspaceRoot)) {
          const existing = movedOutByRoot.get(key);
          if (existing !== undefined) {
            removeMovedOutIndex(existing.projectId);
            if (byProjectId.get(existing.projectId)?.kind === "moved_out") {
              byProjectId.delete(existing.projectId);
              cleared.add(existing.projectId);
            }
          }
        }
        for (const projectId of cleared) {
          yield* PubSub.publish(changePubSub, projectId).pipe(Effect.ignore);
        }
      },
    ),
    reload,
    changes: Stream.fromPubSub(changePubSub),
  });
});

export const layer = Layer.effect(ProjectMoveFence, makeProjectMoveFence);
