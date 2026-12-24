/**
 * [INPUT]: Committed Base table names, the originating turn, and the orchestration event sink.
 * [OUTPUT]: makeRecordBaseTableCards persists table links in the conversation.
 * [POS]: ProjectDb calls this after an agent creates tables in the project's SQLite database.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type ProjectId,
  type RunId,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import { IdAllocatorV2 } from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";

interface BaseTableCreation {
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly runId: RunId | null;
  readonly tableNames: ReadonlyArray<string>;
}

export type RecordBaseTableCards = (creation: BaseTableCreation) => Effect.Effect<void>;

export const makeRecordBaseTableCards = Effect.fn("ThreadBaseTables.make")(function* () {
  const eventSink = yield* EventSinkV2;
  const ids = yield* IdAllocatorV2;

  return Effect.fn("ThreadBaseTables.record")(
    function* ({ projectId, threadId, runId, tableNames }: BaseTableCreation) {
      const now = yield* DateTime.now;
      const events = yield* Effect.forEach(tableNames, (name) =>
        ids.allocate.event({ threadId }).pipe(
          Effect.map((id): OrchestrationV2DomainEvent => ({
            id,
            type: "turn-item.updated",
            threadId,
            runId: runId ?? undefined,
            occurredAt: now,
            payload: {
              type: "system_notice",
              id: TurnItemId.make(`base-table:${id}`),
              threadId,
              runId,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 0,
              status: "completed",
              baseTable: { projectId, name },
              level: "info",
              title: name,
              message: name,
              startedAt: now,
              completedAt: now,
              updatedAt: now,
            },
          })),
        ),
      );
      yield* eventSink.write({ events });
    },
    (effect, { threadId }) =>
      effect.pipe(
        // The table has already committed before the conversation can save its card.
        Effect.catch((error) =>
          Effect.logWarning("Could not save Base table cards").pipe(
            Effect.annotateLogs({ threadId, failure: error._tag }),
          ),
        ),
      ),
  );
});
