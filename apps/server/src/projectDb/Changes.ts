/**
 * [INPUT]: Committed write and migration events from ProjectDb, and its callback for a project that lost its last subscriber.
 * [OUTPUT]: Streams filtered by project and table names, with pending invalidations combined by source, and whether a project has a subscriber.
 * [POS]: The shared change feed for local and remote database clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectDbChanged, ProjectDbSubscribeInput } from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { nameKey } from "./worker/SqlPolicy.ts";

interface PendingChange {
  readonly tables: Set<string>;
  schemaChanged: boolean;
  at: string;
}

type Notify = (change: ProjectDbChanged) => void;
type Unwatched = (projectId: ProjectId) => Effect.Effect<void>;

export const make = Effect.fn("ProjectDb.changes")((onUnwatched: Unwatched = () => Effect.void) =>
  Effect.sync(() => {
    const subscribers = new Map<ProjectId, Set<Notify>>();

    return {
      isWatched: (projectId: ProjectId) => subscribers.has(projectId),
      publish: (change: Omit<ProjectDbChanged, "at">) =>
        DateTime.now.pipe(
          Effect.map((at) => {
            const event = { ...change, at: DateTime.formatIso(at) };
            for (const notify of subscribers.get(change.projectId) ?? []) notify(event);
          }),
        ),
      subscribe: ({ projectId, tables }: ProjectDbSubscribeInput) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const watched = new Set(tables.map(nameKey));
            const pending = new Map<ProjectDbChanged["source"], PendingChange>();
            const ready = yield* Queue.sliding<void>(1);
            const notify: Notify = ({ tables, source, schemaChanged, at }) => {
              if (watched.size > 0 && !tables.some((table) => watched.has(nameKey(table)))) return;
              const next = pending.get(source) ?? { tables: new Set(), schemaChanged: false, at };
              for (const table of tables) next.tables.add(table);
              next.schemaChanged ||= schemaChanged;
              next.at = at;
              pending.delete(source);
              pending.set(source, next);
              Queue.offerUnsafe(ready, undefined);
            };
            yield* Effect.acquireRelease(
              Effect.sync(() => {
                const group = subscribers.get(projectId) ?? new Set<Notify>();
                group.add(notify);
                subscribers.set(projectId, group);
                return group;
              }),
              (group) =>
                Effect.suspend(() => {
                  group.delete(notify);
                  if (group.size > 0) return Effect.void;
                  subscribers.delete(projectId);
                  return onUnwatched(projectId);
                }),
            );
            return Stream.fromIterableEffectRepeat(
              Queue.take(ready).pipe(
                Effect.map(() => {
                  const events = Array.from(pending, ([source, change]): ProjectDbChanged => ({
                    projectId,
                    source,
                    tables: [...change.tables].sort(),
                    schemaChanged: change.schemaChanged,
                    at: change.at,
                  }));
                  pending.clear();
                  return events;
                }),
              ),
            );
          }),
        ),
    };
  }),
);
