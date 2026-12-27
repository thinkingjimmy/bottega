/**
 * [INPUT]: Real ConnectionWorker subprocess, RetentionEngine, SqlPolicy, and X-shaped deferred-FK / tombstone / retention scenarios.
 * [OUTPUT]: Subprocess integration tests for conditional db.transaction, anti-resurrection invariants, tombstone watermark GC, write-time maxRows trimming, atomic applyRetentionPolicy guards, single-DB quota, and table-level SQLITE_READ whitelist.
 * [POS]: Verifies all five Stage 2 ProjectDb primitives on a real SQLite worker process.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Test uses temporary directories for isolated real SQLite databases.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { ProjectDbRetentionPolicy } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";
import { makeConnectionWorkers, defaultTimeLimits } from "./ConnectionWorker.ts";

const HISTORY_TABLES = [
  { name: "x_history", description: "Posts seen in the feed." },
  { name: "x_views", description: "Individual view timestamps." },
  { name: "x_history_state", description: "Internal history epochs and retention state." },
  { name: "x_deleted_posts", description: "Internal deletion tombstones." },
];

const HISTORY_MIGRATION_SQL = `
CREATE TABLE x_history (
  post_id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  handle TEXT NOT NULL,
  author_name TEXT,
  body TEXT,
  is_partial INTEGER NOT NULL DEFAULT 0,
  posted_at TEXT,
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
  paused INTEGER NOT NULL DEFAULT 0,
  time_zone TEXT NOT NULL DEFAULT 'America/New_York',
  keep_days INTEGER,
  max_posts INTEGER,
  retention_cutoff_at TEXT
);

CREATE TABLE x_deleted_posts (
  post_id TEXT PRIMARY KEY,
  deleted_epoch INTEGER NOT NULL,
  deleted_at TEXT NOT NULL
);

INSERT INTO x_history_state (id, time_zone) VALUES (1, 'America/New_York');

CREATE TRIGGER x_history_after_delete
AFTER DELETE ON x_history
BEGIN
  INSERT INTO x_deleted_posts (post_id, deleted_epoch, deleted_at)
  SELECT OLD.post_id, delete_epoch, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM x_history_state WHERE id = 1
  ON CONFLICT(post_id) DO UPDATE SET
    deleted_epoch = excluded.deleted_epoch,
    deleted_at = excluded.deleted_at;
  UPDATE x_history_state SET delete_epoch = delete_epoch + 1 WHERE id = 1;
END;
`;

function buildRecordViewSteps(input: {
  eventId: string;
  postId: string;
  seenAt: string;
  body: string;
  clearEpoch: number;
  deleteEpoch: number;
}) {
  return [
    {
      sql: `SELECT clear_epoch, delete_epoch, min_accepted_delete_epoch, paused, retention_cutoff_at
            FROM x_history_state WHERE id = 1`,
      readOnly: true,
    },
    {
      sql: `INSERT OR IGNORE INTO x_views (event_id, post_id, seen_at)
            SELECT ?, ?, ?
            FROM x_history_state
            WHERE id = 1
              AND clear_epoch = ?
              AND paused = 0
              AND ? >= min_accepted_delete_epoch
              AND (retention_cutoff_at IS NULL OR ? >= retention_cutoff_at)
              AND NOT EXISTS (
                SELECT 1 FROM x_deleted_posts
                WHERE post_id = ? AND deleted_epoch >= ?
              )`,
      params: [
        input.eventId,
        input.postId,
        input.seenAt,
        input.clearEpoch,
        input.deleteEpoch,
        input.seenAt,
        input.postId,
        input.deleteEpoch,
      ],
      onZeroChanges: "stop" as const,
    },
    {
      sql: `INSERT INTO x_history (post_id, url, handle, body, first_seen_at, last_seen_at, view_count)
            VALUES (?, ?, 'alice', ?, ?, ?, 1)
            ON CONFLICT(post_id) DO UPDATE SET
              body = CASE WHEN length(excluded.body) > length(coalesce(x_history.body, '')) THEN excluded.body ELSE x_history.body END,
              first_seen_at = CASE WHEN excluded.first_seen_at < x_history.first_seen_at THEN excluded.first_seen_at ELSE x_history.first_seen_at END,
              last_seen_at = CASE WHEN excluded.last_seen_at > x_history.last_seen_at THEN excluded.last_seen_at ELSE x_history.last_seen_at END,
              view_count = x_history.view_count + 1`,
      params: [
        input.postId,
        `https://x.com/alice/status/${input.postId}`,
        input.body,
        input.seenAt,
        input.seenAt,
      ],
    },
    {
      sql: `DELETE FROM x_history
            WHERE (SELECT max_posts FROM x_history_state WHERE id = 1) IS NOT NULL
              AND post_id NOT IN (
                SELECT post_id FROM x_history
                ORDER BY last_seen_at DESC, post_id ASC
                LIMIT COALESCE((SELECT max_posts FROM x_history_state WHERE id = 1), 999999999)
              )`,
    },
  ];
}

const RETENTION_POLICY_BASE: Omit<ProjectDbRetentionPolicy, "keepDays" | "maxRows"> = {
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
  cutoffSync: {
    stateTable: "x_history_state",
    stateIdColumn: "id",
    stateIdValue: 1,
    keepDaysColumn: "keep_days",
    maxRowsColumn: "max_posts",
    cutoffColumn: "retention_cutoff_at",
    deletedTable: "x_deleted_posts",
    deletedEpochColumn: "deleted_epoch",
    deletedAtColumn: "deleted_at",
    minAcceptedEpochColumn: "min_accepted_delete_epoch",
    tombstoneRetentionHours: 24,
  },
};

async function withTempWorker(
  options: { timeZone?: string; maxBytes?: number } | undefined,
  run: (ctx: {
    dir: string;
    conn: Awaited<ReturnType<ReturnType<typeof makeConnectionWorkers>["open"]>>;
  }) => Promise<void>,
) {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-stage2-worker-"));
  const workers = makeConnectionWorkers();
  try {
    const conn = await workers.open(
      { directory: dir, timeZone: options?.timeZone, maxBytes: options?.maxBytes },
      defaultTimeLimits.migrate,
    );
    try {
      await run({ dir, conn });
    } finally {
      await conn.close();
    }
  } finally {
    await workers.closeAll();
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
}

describe("ProjectDb Stage 2 worker primitives", () => {
  it("enforces deferred FK, 4-second re-view anti-resurrection, watermark GC, and write-time max_posts trim", async () => {
    await withTempWorker({ timeZone: "America/New_York" }, async ({ conn }) => {
      await conn.call(
        "migrate",
        {
          migration: {
            name: "init_history",
            sql: HISTORY_MIGRATION_SQL,
            source: "app:x-reader",
            tables: HISTORY_TABLES,
          },
        },
        defaultTimeLimits.migrate,
      );

      // 1. Initial deferred-FK write inserts x_views BEFORE x_history in one transaction.
      const first = await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-1",
            postId: "1001",
            seenAt: "2026-12-24T20:00:00.000Z",
            body: "Original tweet",
            clearEpoch: 1,
            deleteEpoch: 1,
          }),
        },
        defaultTimeLimits.exec,
      );
      expect(first.stoppedAt).toBeNull();
      expect(first.results[1]?.changes).toBe(1);
      expect(first.results[2]?.changes).toBe(1);

      // 2. Device B deletes post 1001 at 00:00:00 (cascade cleans x_views; trigger records tombstone & increments delete_epoch -> 2).
      await conn.call(
        "exec",
        { sql: "DELETE FROM x_history WHERE post_id = ?", params: ["1001"] },
        defaultTimeLimits.exec,
      );
      const stateAfterDelete = await conn.call(
        "query",
        { sql: "SELECT delete_epoch FROM x_history_state WHERE id = 1" },
        defaultTimeLimits.query,
      );
      expect(stateAfterDelete.rows[0]?.delete_epoch).toBe(2);

      // 3. Device B re-views post 1001 at 00:00:01 with refreshed deleteEpoch = 2 (tombstone stays intact!).
      const review = await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-review",
            postId: "1001",
            seenAt: "2026-12-25T05:00:01.000Z",
            body: "Original tweet",
            clearEpoch: 1,
            deleteEpoch: 2,
          }),
        },
        defaultTimeLimits.exec,
      );
      expect(review.stoppedAt).toBeNull();
      expect(review.results[1]?.changes).toBe(1);

      // 4. Stale Device A request (seen yesterday at 23:59:59 with old deleteEpoch = 1) arrives at 00:00:02 -> MUST STOP!
      const stale = await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-stale-a",
            postId: "1001",
            seenAt: "2026-12-25T04:59:59.000Z",
            body: "Original tweet",
            clearEpoch: 1,
            deleteEpoch: 1,
          }),
        },
        defaultTimeLimits.exec,
      );
      expect(stale.stoppedAt).toBe(1);
      expect(stale.results).toHaveLength(2);
      const rows = await conn.call(
        "query",
        { sql: "SELECT view_count, first_seen_at FROM x_history WHERE post_id = '1001'" },
        defaultTimeLimits.query,
      );
      expect(rows.rows).toEqual([{ view_count: 1, first_seen_at: "2026-12-25T05:00:01.000Z" }]);

      // 5. Simulate tombstone older than 24h -> enforceDueRetention advances min_accepted_delete_epoch and GCs tombstone,
      // yet zombie stale requests (deleteEpoch = 1) remain blocked forever!
      await conn.call(
        "exec",
        { sql: "UPDATE x_deleted_posts SET deleted_at = '2026-12-20T00:00:00.000Z'" },
        defaultTimeLimits.exec,
      );
      const preview = await conn.call(
        "previewRetentionPolicy",
        {
          policy: { ...RETENTION_POLICY_BASE, keepDays: null, maxRows: 2 },
          nowMs: Date.parse("2026-12-25T12:00:00.000Z"),
        },
        defaultTimeLimits.query,
      );
      const applied = await conn.call(
        "applyRetentionPolicy",
        {
          options: {
            expectedDataVersion: preview.dataVersion,
            expectedDayKey: preview.dayKey,
            policy: { ...RETENTION_POLICY_BASE, keepDays: null, maxRows: 2 },
          },
          nowMs: Date.parse("2026-12-25T12:00:00.000Z"),
        },
        defaultTimeLimits.migrate,
      );
      expect(applied.status).toBe("applied");

      const tombstones = await conn.call(
        "query",
        { sql: "SELECT COUNT(*) AS c FROM x_deleted_posts" },
        defaultTimeLimits.query,
      );
      expect(tombstones.rows[0]?.c).toBe(0);

      const zombie = await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-zombie",
            postId: "1001",
            seenAt: "2026-12-25T04:59:59.000Z",
            body: "Original tweet",
            clearEpoch: 1,
            deleteEpoch: 1,
          }),
        },
        defaultTimeLimits.exec,
      );
      expect(zombie.stoppedAt).toBe(1);

      // 6. Write-time max_posts = 2 trims immediately on commit with zero subsequent reads.
      await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-2002",
            postId: "2002",
            seenAt: "2026-12-25T06:00:00.000Z",
            body: "Second post",
            clearEpoch: 1,
            deleteEpoch: 3,
          }),
        },
        defaultTimeLimits.exec,
      );
      await conn.call(
        "transaction",
        {
          steps: buildRecordViewSteps({
            eventId: "ev-3003",
            postId: "3003",
            seenAt: "2026-12-25T07:00:00.000Z",
            body: "Third post",
            clearEpoch: 1,
            deleteEpoch: 3,
          }),
        },
        defaultTimeLimits.exec,
      );
      const remaining = await conn.call(
        "query",
        { sql: "SELECT post_id FROM x_history ORDER BY last_seen_at DESC" },
        defaultTimeLimits.query,
      );
      expect(remaining.rows).toEqual([{ post_id: "3003" }, { post_id: "2002" }]);
    });
  });

  it("rejects stale dataVersion or crossed dayKey on applyRetentionPolicy, enforces table visibility, quota, and SQLITE_READ whitelist", async () => {
    await withTempWorker(
      { timeZone: "America/New_York", maxBytes: 180 * 1024 },
      async ({ conn }) => {
        await conn.call(
          "migrate",
          {
            migration: {
              name: "init_history",
              sql: HISTORY_MIGRATION_SQL,
              source: "app:x-reader",
              tables: HISTORY_TABLES,
            },
          },
          defaultTimeLimits.migrate,
        );

        // Hide helper tables persistently in DB metadata.
        for (const helper of ["x_views", "x_history_state", "x_deleted_posts"]) {
          await conn.call(
            "setTableVisibility",
            { table: helper, hidden: true },
            defaultTimeLimits.exec,
          );
        }
        const tables = await conn.call("tables", null, defaultTimeLimits.tables);
        expect(tables.find((t) => t.name === "x_history")?.hidden).toBeUndefined();
        expect(tables.find((t) => t.name === "x_views")?.hidden).toBe(true);
        expect(tables.find((t) => t.name === "x_history_state")?.hidden).toBe(true);

        // Insert two posts: one yesterday, one today.
        await conn.call(
          "transaction",
          {
            steps: buildRecordViewSteps({
              eventId: "e-old",
              postId: "10",
              seenAt: "2026-12-24T15:00:00.000Z",
              body: "Old post",
              clearEpoch: 1,
              deleteEpoch: 1,
            }),
          },
          defaultTimeLimits.exec,
        );
        await conn.call(
          "transaction",
          {
            steps: buildRecordViewSteps({
              eventId: "e-new",
              postId: "20",
              seenAt: "2026-12-25T15:00:00.000Z",
              body: "Today post",
              clearEpoch: 1,
              deleteEpoch: 1,
            }),
          },
          defaultTimeLimits.exec,
        );

        const dec25 = Date.parse("2026-12-25T18:00:00.000Z");
        const policy: ProjectDbRetentionPolicy = {
          ...RETENTION_POLICY_BASE,
          keepDays: 1,
          maxRows: null,
        };
        const preview = await conn.call(
          "previewRetentionPolicy",
          { policy, nowMs: dec25 },
          defaultTimeLimits.query,
        );
        expect(preview.rowsToDelete).toBe(1);
        expect(preview.eventRowsToDelete).toBe(1);

        // Day crossed -> day_changed without touching data.
        const dayChanged = await conn.call(
          "applyRetentionPolicy",
          {
            options: {
              expectedDataVersion: preview.dataVersion,
              expectedDayKey: preview.dayKey,
              policy,
            },
            nowMs: Date.parse("2026-12-26T12:00:00.000Z"),
          },
          defaultTimeLimits.migrate,
        );
        expect(dayChanged.status).toBe("day_changed");

        // Concurrent Base/App edit increments dataVersion -> conflict without touching data.
        await conn.call(
          "exec",
          { sql: "UPDATE x_history SET body = 'Edited in Base' WHERE post_id = '20'" },
          defaultTimeLimits.exec,
        );
        const conflict = await conn.call(
          "applyRetentionPolicy",
          {
            options: {
              expectedDataVersion: preview.dataVersion,
              expectedDayKey: preview.dayKey,
              policy,
            },
            nowMs: dec25,
          },
          defaultTimeLimits.migrate,
        );
        expect(conflict.status).toBe("conflict");

        // Fresh preview + apply cleans expired post atomically.
        const freshPreview = await conn.call(
          "previewRetentionPolicy",
          { policy, nowMs: dec25 },
          defaultTimeLimits.query,
        );
        const applied = await conn.call(
          "applyRetentionPolicy",
          {
            options: {
              expectedDataVersion: freshPreview.dataVersion,
              expectedDayKey: freshPreview.dayKey,
              policy,
            },
            nowMs: dec25,
          },
          defaultTimeLimits.migrate,
        );
        expect(applied.status).toBe("applied");
        expect(applied.rowsDeleted).toBe(1);
        expect(applied.eventRowsDeleted).toBe(1);

        // Table-level SQLITE_READ whitelist allows x_history/x_views and denies x_history_state/x_deleted_posts.
        const allowed = await conn.call(
          "query",
          {
            sql: "SELECT h.post_id, v.seen_at FROM x_history h JOIN x_views v ON v.post_id = h.post_id",
            allowedTables: ["x_history", "x_views"],
          },
          defaultTimeLimits.query,
        );
        expect(allowed.rows).toHaveLength(1);
        await expect(
          conn.call(
            "query",
            {
              sql: "SELECT * FROM x_history_state",
              allowedTables: ["x_history", "x_views"],
            },
            defaultTimeLimits.query,
          ),
        ).rejects.toMatchObject({ code: "reserved_table" });

        // Quota enforcement rejects oversize insert without deleting existing rows.
        const huge = "x".repeat(220 * 1024);
        await expect(
          conn.call(
            "exec",
            {
              sql: "INSERT INTO x_history (post_id, url, handle, body, first_seen_at, last_seen_at) VALUES ('999', 'https://x.com/a/status/999', 'a', ?, '2026-12-25T16:00:00.000Z', '2026-12-25T16:00:00.000Z')",
              params: [huge],
            },
            defaultTimeLimits.exec,
          ),
        ).rejects.toMatchObject({ code: "quota_exceeded" });

        // Existing rows remain untouched after quota rejection.
        const afterQuota = await conn.call(
          "query",
          { sql: "SELECT post_id FROM x_history" },
          defaultTimeLimits.query,
        );
        expect(afterQuota.rows).toEqual([{ post_id: "20" }]);
      },
    );
  });

  it("supports onZeroChanges: 'rollback' inside db.transaction leaving zero partial writes", async () => {
    await withTempWorker({ timeZone: "UTC" }, async ({ conn }) => {
      await conn.call(
        "migrate",
        {
          migration: {
            name: "init_items",
            sql: "CREATE TABLE items (id TEXT PRIMARY KEY, count INTEGER NOT NULL);",
            source: "app:test-app",
            tables: [{ name: "items", description: "Test items." }],
          },
        },
        defaultTimeLimits.migrate,
      );
      const beforeMeta = await conn.call("getMetadata", null, defaultTimeLimits.tables);
      const tx = await conn.call(
        "transaction",
        {
          steps: [
            { sql: "INSERT INTO items (id, count) VALUES ('a', 1)" },
            {
              sql: "UPDATE items SET count = 2 WHERE id = 'nonexistent'",
              onZeroChanges: "rollback",
            },
          ],
        },
        defaultTimeLimits.exec,
      );
      expect(tx.stoppedAt).toBe(1);
      expect(tx.dataVersion).toBe(beforeMeta.dataVersion);
      const rows = await conn.call(
        "query",
        { sql: "SELECT * FROM items" },
        defaultTimeLimits.query,
      );
      expect(rows.rows).toEqual([]);
    });
  });
});
