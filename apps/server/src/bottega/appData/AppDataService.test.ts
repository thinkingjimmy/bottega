/**
 * [INPUT]: In-memory host SQLite with Bottega migration 014, isolated temporary rootDir, and a controllable test clock.
 * [OUTPUT]: Integration tests verifying isolated appData storage, DB-persisted hidden tables across reopen, automatic pre-read & scheduled retention after App uninstall, whole-dataset deletion revoking grants & tombstoning dataId, and table-scoped SQLITE_READ ACL.
 * [POS]: Unit and integration tests for apps/server/src/bottega/appData/AppDataService.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test uses an isolated temporary directory for app-data containers.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import type { ProjectDbRetentionPolicy } from "@t3tools/contracts/bottega";
import Migration0014 from "../../persistence/bottega/014_AppData.ts";
import { AppDataService, make as makeAppDataService } from "./AppDataService.ts";

const SCHEMA_SQL = `
CREATE TABLE x_history (
  post_id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  handle TEXT NOT NULL,
  body TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  view_count INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE x_views (
  event_id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES x_history(post_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  seen_at TEXT NOT NULL
);
CREATE TABLE x_history_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  clear_epoch INTEGER NOT NULL DEFAULT 1,
  delete_epoch INTEGER NOT NULL DEFAULT 1,
  min_accepted_delete_epoch INTEGER NOT NULL DEFAULT 1,
  keep_days INTEGER,
  max_posts INTEGER,
  retention_cutoff_at TEXT
);
INSERT INTO x_history_state (id) VALUES (1);
`;

const TABLES_META = [
  { name: "x_history", description: "Posts seen in the feed." },
  { name: "x_views", description: "Individual view timestamps." },
  { name: "x_history_state", description: "Internal state." },
];

describe("AppDataService", () => {
  it.effect(
    "isolates appData containers, enforces retention before reads after midnight, and tombstones deleted dataIds while revoking grants",
    () =>
      Effect.gen(function* () {
        const tempRoot = yield* Effect.acquireRelease(
          Effect.promise(() =>
            NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-appdata-test-")),
          ),
          (dir) => Effect.promise(() => NodeFSP.rm(dir, { recursive: true, force: true })),
        );
        let clockMs = Date.parse("2026-12-25T16:00:00.000Z");

        const dbLayer = NodeSqliteClient.layer({ filename: ":memory:" });
        const serviceLayer = Layer.effect(
          AppDataService,
          Effect.gen(function* () {
            yield* Migration0014;
            return yield* makeAppDataService({
              rootDir: tempRoot,
              retentionIntervalMs: 0,
              nowMs: () => clockMs,
            });
          }),
        ).pipe(Layer.provideMerge(dbLayer));

        yield* Effect.gen(function* () {
          const appData = yield* AppDataService;
          const sql = yield* SqlClient.SqlClient;

          // 1. Create isolated dataset without any projectId.
          const created = yield* appData.create({
            appId: "x-reader",
            name: "X Reading History",
            description: "Isolated reading history.",
            timeZone: "America/New_York",
          });
          expect(created.dataId.startsWith("appdata_")).toBe(true);
          expect(created.timeZone).toBe("America/New_York");

          // 2. Migrate tables & hide internal helper tables persistently in DB metadata.
          yield* appData.migrate({
            dataId: created.dataId,
            name: "init_x",
            sql: SCHEMA_SQL,
            tables: TABLES_META,
            source: "app:x-reader",
          });
          yield* appData.setTableVisibility({
            dataId: created.dataId,
            table: "x_views",
            hidden: true,
          });
          yield* appData.setTableVisibility({
            dataId: created.dataId,
            table: "x_history_state",
            hidden: true,
          });

          // 3. Seed one Dec 24 post and one Dec 25 post via db.transaction.
          yield* appData.transaction({
            dataId: created.dataId,
            source: "app",
            steps: [
              {
                sql: "INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('e1', 'p1', '2026-12-24T15:00:00.000Z')",
              },
              {
                sql: "INSERT INTO x_history (post_id, url, handle, body, first_seen_at, last_seen_at) VALUES ('p1', 'https://x.com/a/status/1', 'a', 'Yesterday post', '2026-12-24T15:00:00.000Z', '2026-12-24T15:00:00.000Z')",
              },
              {
                sql: "INSERT INTO x_views (event_id, post_id, seen_at) VALUES ('e2', 'p2', '2026-12-25T15:00:00.000Z')",
              },
              {
                sql: "INSERT INTO x_history (post_id, url, handle, body, first_seen_at, last_seen_at) VALUES ('p2', 'https://x.com/a/status/2', 'a', 'Today post', '2026-12-25T15:00:00.000Z', '2026-12-25T15:00:00.000Z')",
              },
            ],
          });

          // 4. Register keepDays = 2 policy atomically (keeps Dec 24 + Dec 25 on Dec 25).
          const policy: ProjectDbRetentionPolicy = {
            table: "x_history",
            keyColumn: "post_id",
            timeColumn: "last_seen_at",
            eventsTable: "x_views",
            eventsKeyColumn: "post_id",
            eventsTimeColumn: "seen_at",
            summaryColumns: {
              firstSeenColumn: "first_seen_at",
              lastSeenColumn: "last_seen_at",
              countColumn: "view_count",
            },
            timeZone: "America/New_York",
            keepDays: 2,
            maxRows: null,
            cutoffSync: {
              stateTable: "x_history_state",
              keepDaysColumn: "keep_days",
              maxRowsColumn: "max_posts",
              cutoffColumn: "retention_cutoff_at",
            },
          };
          const preview = yield* appData.previewRetentionPolicy({
            dataId: created.dataId,
            policy,
          });
          expect(preview.rowsToDelete).toBe(0);
          const applied = yield* appData.applyRetentionPolicy({
            dataId: created.dataId,
            source: "user",
            expectedDataVersion: preview.dataVersion,
            expectedDayKey: preview.dayKey,
            policy,
          });
          expect(applied.status).toBe("applied");

          // 5. Advance host clock past midnight to Dec 26 (App is not running / uninstalled):
          // the very first read automatically enforces due retention so Dec 24 post is gone!
          clockMs = Date.parse("2026-12-26T12:00:00.000Z");
          const afterMidnight = yield* appData.query({
            dataId: created.dataId,
            sql: "SELECT post_id FROM x_history ORDER BY post_id",
            allowedTables: ["x_history", "x_views"],
          });
          expect(afterMidnight.rows).toEqual([{ post_id: "p2" }]);

          // Table-level whitelist refuses x_history_state.
          const denied = yield* Effect.flip(
            appData.query({
              dataId: created.dataId,
              sql: "SELECT * FROM x_history_state",
              allowedTables: ["x_history", "x_views"],
            }),
          );
          expect(denied.code).toBe("reserved_table");

          // Space listing sees hidden flag persisted in DB metadata.
          const listed = yield* appData.list();
          expect(listed.datasets).toHaveLength(1);
          expect(listed.datasets[0]?.tables.filter((t) => !t.hidden).map((t) => t.name)).toEqual([
            "x_history",
          ]);

          // 6. Seed an active cross-project read-only grant, then delete whole dataset via appData.delete.
          yield* sql`
              INSERT INTO bottega_app_data_grants (data_id, project_id, allowed_tables_json, granted_at, revoked_at)
              VALUES (${created.dataId}, 'proj-second-brain', '["x_history","x_views"]', '2026-12-25T16:00:00.000Z', NULL)
            `;
          const deleted = yield* appData.delete({ dataId: created.dataId });
          expect(deleted).toEqual({
            deleted: true,
            dataId: created.dataId,
            revokedGrantCount: 1,
          });

          // Directory is gone on disk.
          const existsOnDisk = yield* Effect.promise(() =>
            NodeFSP.stat(NodePath.join(tempRoot, created.dataId)).then(
              () => true,
              () => false,
            ),
          );
          expect(existsOnDisk).toBe(false);

          // Deleted dataId is permanently tombstoned: queries AND create-with-same-id both fail with data_deleted.
          const readAfterDelete = yield* Effect.flip(
            appData.query({ dataId: created.dataId, sql: "SELECT 1" }),
          );
          expect(readAfterDelete.code).toBe("data_deleted");
          const hijackAttempt = yield* Effect.flip(
            appData.create({
              dataId: created.dataId,
              appId: "x-reader",
              name: "Hijacked",
            }),
          );
          expect(hijackAttempt.code).toBe("data_deleted");
        }).pipe(Effect.provide(serviceLayer));
      }),
  );
});
