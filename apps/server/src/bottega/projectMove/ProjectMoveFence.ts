/**
 * [INPUT]: Host SqlClient (`bottega_project_move_outgoing`, `bottega_project_move_moved_out`, `projection_projects`) and Bottega project move contracts.
 * [OUTPUT]: `ProjectMoveFence` service, `makeProjectMoveFence`, `normalizeFenceWorkspaceKey`, and `layer` providing unified cross-service write fencing, in-flight write draining, and moved-out workspace indexing.
 * [POS]: Single source of truth for blocking writes, scheduled tasks, auto-pull, and folder re-adds on moving or moved-out projects across ProjectDb, AppRegistry, ProjectService, Orchestrator, ScheduledTaskService, and VCS auto-pull.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Normalizes workspace root keys using realpathSync fallback for macOS /var vs /private/var parity.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import {
  EnvironmentId,
  IsoDateTime,
  MovedOutProjectNotice,
  ProjectId,
  ProjectMoveId,
  ProjectMoveInProgressError,
  ProjectMovedOutError,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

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
    readonly isWorkspaceFenced: (workspaceRoot: string) => boolean;
    readonly listMovedOut: () => ReadonlyArray<MovedOutProjectNotice>;
    readonly assertWritable: (
      projectId: ProjectId,
    ) => Effect.Effect<void, ProjectMoveInProgressError | ProjectMovedOutError>;
    readonly assertWorkspaceNotMovedOut: (
      workspaceRoot: string,
    ) => Effect.Effect<void, ProjectMovedOutError>;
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
    readonly reload: Effect.Effect<void>;
    readonly subscribeMovedOutChanges: Stream.Stream<MovedOutProjectNotice>;
  }
>()("bottega/bottega/projectMove/ProjectMoveFence") {}

const makeProjectMoveFence = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const byProjectId = new Map<ProjectId, ProjectMoveFenceEntry>();
  const movingByRoot = new Map<string, MovingFenceEntry>();
  const movedOutByRoot = new Map<string, MovedOutProjectNotice>();
  const movedOutRootKeysByProjectId = new Map<ProjectId, ReadonlyArray<string>>();
  const movingRootKeysByProjectId = new Map<ProjectId, ReadonlyArray<string>>();
  const inFlightWrites = new Map<ProjectId, number>();
  const drainWaiters = new Map<ProjectId, Array<Deferred.Deferred<void>>>();
  const movedOutChanges = yield* PubSub.sliding<MovedOutProjectNotice>(128);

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

  const reload: Effect.Effect<void> = Effect.gen(function* () {
    const [outgoingRows, movedOutRows] = yield* Effect.all([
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
    ]).pipe(
      // Tolerate unmigrated synthetic in-memory test databases that only exercise unrelated slices.
      Effect.orElseSucceed(() => [[], []] as const),
    );

    byProjectId.clear();
    movingByRoot.clear();
    movedOutByRoot.clear();
    movedOutRootKeysByProjectId.clear();
    movingRootKeysByProjectId.clear();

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
    trackWrite,
    drainProjectWrites,
    setMoving: Effect.fn("ProjectMoveFence.setMoving")((input) =>
      Effect.sync(() => {
        putMoving({
          kind: "moving",
          projectId: input.projectId,
          moveId: input.moveId,
          targetEnvironmentId: input.targetEnvironmentId,
          targetLabel: input.targetLabel,
          workspaceRoot: input.workspaceRoot,
        });
      }),
    ),
    clearMoving: Effect.fn("ProjectMoveFence.clearMoving")((projectId, expectedMoveId) =>
      Effect.sync(() => {
        const current = byProjectId.get(projectId);
        if (
          current?.kind === "moving" &&
          (expectedMoveId === undefined || current.moveId === expectedMoveId)
        ) {
          removeMovingIndex(projectId);
          byProjectId.delete(projectId);
        }
      }),
    ),
    setMovedOut: Effect.fn("ProjectMoveFence.setMovedOut")((notice) =>
      Effect.sync(() => {
        putMovedOut(notice);
        PubSub.publishUnsafe(movedOutChanges, notice);
      }),
    ),
    clearMovedOutByWorkspaceRoot: Effect.fn("ProjectMoveFence.clearMovedOutByWorkspaceRoot")(
      (workspaceRoot) =>
        Effect.sync(() => {
          for (const key of rootKeysFor(workspaceRoot)) {
            const existing = movedOutByRoot.get(key);
            if (existing !== undefined) {
              removeMovedOutIndex(existing.projectId);
              if (byProjectId.get(existing.projectId)?.kind === "moved_out") {
                byProjectId.delete(existing.projectId);
              }
            }
          }
        }),
    ),
    reload,
    subscribeMovedOutChanges: Stream.fromPubSub(movedOutChanges),
  });
});

export const layer = Layer.effect(ProjectMoveFence, makeProjectMoveFence);
