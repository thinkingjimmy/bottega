/**
 * [INPUT]: The upstream migration runner, the Bottega migration sequence, and the service preflight.
 * [OUTPUT]: Checks migration order, numbering, and ledger repair on new and existing databases.
 * [POS]: Tests of the Bottega migration sequence.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeSqlite from "node:sqlite";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import { runServicePreflight } from "../../cloud/servicePreflight.ts";
import { SERVICE_LAUNCHER_PROTOCOL } from "../../cloud/serviceProtocol.ts";
import { BUILD_MIGRATION_HEAD, databaseMigrationHead } from "../databaseMigrationHead.ts";
import { hasPendingMigrations, migrationManifest, runMigrations } from "../Migrations.ts";
import * as SqlitePersistence from "../Sqlite.ts";
import AppAiCalls from "./001_AppAiCalls.ts";
import ProjectMove from "./006_ProjectMove.ts";
import BasePendingWritebacks from "./007_BasePendingWritebacks.ts";
import InlineQuestions from "./014_InlineQuestions.ts";
import { BOTTEGA_LEDGER, bottegaMigrationManifest } from "./BottegaMigrations.ts";

// The last upstream migration that existed when Bottega recorded its own one as 103.
const LAST_UPSTREAM_BEFORE_THE_SPLIT = 102;
const upstreamSinceTheSplit = migrationManifest.filter(
  ([id]) => id > LAST_UPSTREAM_BEFORE_THE_SPLIT,
);

const memory = Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }));

const ledger = (table: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly migration_id: number; readonly name: string }>`
      SELECT migration_id, name FROM ${sql(table)} ORDER BY migration_id
    `;
    return rows.map((row) => [row.migration_id, row.name] as const);
  });

const tableExists = (name: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${name}`;
    return rows.length > 0;
  });

// Builds before the split recorded AppAiCalls as upstream migration 103 and had no Bottega ledger.
const databaseFromBeforeTheSplit = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* runMigrations({ toMigrationInclusive: LAST_UPSTREAM_BEFORE_THE_SPLIT });
  yield* AppAiCalls;
  yield* sql`
    INSERT INTO effect_sql_migrations (migration_id, created_at, name)
    VALUES (103, '2026-11-21 08:00:00', 'AppAiCalls')
  `;
  yield* sql`
    INSERT INTO bottega_app_ai_calls
      (project_id, app_id, name, at, duration_ms, status, instance_id, model)
    VALUES ('project', 'app', 'summarize', '2026-11-21T08:00:00Z', 12, 'ok', 'codex', 'model')
  `;
});

// Builds between the fourth upstream sync and the return of agent feedback had no migration 108:
// they ran 109 to 111 without it. Left: no ledger row and no table.
const databaseWithoutAgentFeedback = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* runMigrations();
  yield* sql`DROP TABLE agent_feedback`;
  yield* sql`DELETE FROM effect_sql_migrations WHERE migration_id = 108`;
  yield* sql`
    INSERT INTO bottega_app_ai_calls
      (project_id, app_id, name, at, duration_ms, status, instance_id, model)
    VALUES ('project', 'app', 'summarize', '2026-11-25T08:00:00Z', 12, 'ok', 'codex', 'model')
  `;
});

describe("Bottega migrations", () => {
  it.effect("keeps a failed legacy retirement pending after the current link is removed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: BUILD_MIGRATION_HEAD });
      yield* sql`
        INSERT INTO peer_environment_links
          (environment_id, secret_name, label, urls_json, access, linked_at, expires_at, last_error)
        VALUES
          ('box', 'current', 'Box', '[]', 'auto', '2026-12-01', '2027-01-01',
           'Previous access session could not be revoked on Box.'),
          ('other', 'other', 'Other', '[]', 'auto', '2026-12-01', '2027-01-01', 'Timed out')
      `;
      yield* runMigrations();
      yield* sql`DELETE FROM peer_environment_links WHERE environment_id = 'box'`;
      yield* runMigrations();

      const pending = yield* sql<{ environment_id: string; session_id: string }>`
        SELECT environment_id, session_id FROM bottega_pending_peer_revocations
      `;
      assert.strictEqual(pending.length, 1);
      assert.strictEqual(pending[0]?.environment_id, "box");
      assert.match(pending[0]!.session_id, /^unverified:[a-f0-9]{32}$/);
    }).pipe(memory),
  );

  it.effect(
    "retires legacy project and scratch grants without granting access or deleting data",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations();
        yield* sql`DROP TABLE bottega_base_legacy_grants`;
        yield* sql`DELETE FROM ${sql(BOTTEGA_LEDGER)} WHERE migration_id>=22`;
        yield* sql`INSERT INTO bottega_app_data_grants VALUES('library','scratch','["Books"]','old',NULL),('library','project','["Authors"]','old',NULL),('library','expired','[]','old','revoked')`;
        yield* runMigrations();
        yield* runMigrations();
        assert.lengthOf(
          yield* sql`SELECT * FROM bottega_app_data_grants WHERE revoked_at IS NULL`,
          0,
        );
        assert.lengthOf(yield* sql`SELECT * FROM bottega_app_data_grants`, 3);
        assert.lengthOf(yield* sql`SELECT * FROM bottega_base_legacy_grants`, 2);
        assert.lengthOf(yield* sql`SELECT * FROM bottega_base_grants`, 0);
      }).pipe(memory),
  );
  it.effect("a new database keeps the two sequences in their own ledgers", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();

      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), bottegaMigrationManifest);
      assert.isTrue(yield* tableExists("bottega_pending_peer_revocations"));
      assert.isTrue(yield* tableExists("bottega_app_ai_calls"));
      assert.isTrue(yield* tableExists("bottega_space_folders"));
      assert.isTrue(yield* tableExists("bottega_space_folder_items"));
      assert.isTrue(yield* tableExists("bottega_app_data"));
      assert.isTrue(yield* tableExists("bottega_app_data_grants"));
      const appDataColumns = yield* sql<{ readonly name: string }>`
        PRAGMA table_info(bottega_app_data)
      `;
      assert.include(
        appDataColumns.map((col) => col.name),
        "schema_version",
      );
      assert.isTrue(yield* tableExists("bottega_installed_apps"));
      assert.isTrue(yield* tableExists("bottega_installed_app_snapshots"));
      assert.isFalse(yield* tableExists("bottega_space_settings"));
      assert.isTrue(yield* tableExists("bottega_project_move_outgoing"));
      assert.isTrue(yield* tableExists("bottega_project_move_moved_out"));
      assert.isTrue(yield* tableExists("bottega_project_move_incoming"));
      assert.isTrue(yield* tableExists("bottega_project_move_origin"));
      assert.isTrue(yield* tableExists("bottega_base_pending_writebacks"));
      assert.isTrue(yield* tableExists("bottega_inline_questions"));
      assert.isTrue(yield* tableExists("bottega_inline_question_entries"));
      assert.isTrue(yield* tableExists("bottega_inline_question_thread_cursors"));
      assert.isFalse(yield* hasPendingMigrations());

      // Verify project-scoped Space folders tables and CHECK constraint on item_kind.
      yield* sql`PRAGMA foreign_keys = ON`;
      yield* sql`
        INSERT INTO bottega_space_folders (id, project_id, name, description, parent_id, default_design_system_id, created_at, updated_at)
        VALUES ('sfld_brand01', 'proj-1', 'Brand Assets', 'Logos and tokens', NULL, NULL, '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
      `;
      yield* sql`
        INSERT INTO bottega_space_folders (id, project_id, name, description, parent_id, default_design_system_id, created_at, updated_at)
        VALUES ('sfld_personal01', NULL, 'Personal Ideas', NULL, NULL, NULL, '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
      `;
      yield* sql`
        INSERT INTO bottega_space_folder_items (item_kind, item_key, folder_id, moved_at)
        VALUES ('artifact', 'art_0123456789', 'sfld_brand01', '2026-12-21T00:00:00.000Z')
      `;
      yield* sql`
        INSERT INTO bottega_space_folder_items (item_kind, item_key, folder_id, moved_at)
        VALUES ('base', 'proj-1:expenses', 'sfld_brand01', '2026-12-21T00:00:00.000Z')
      `;
      const invalidKind = yield* Effect.exit(
        sql`
          INSERT INTO bottega_space_folder_items (item_kind, item_key, folder_id, moved_at)
          VALUES ('app', 'proj-1:tracker', 'sfld_brand01', '2026-12-21T00:00:00.000Z')
        `,
      );
      assert.strictEqual(invalidKind._tag, "Failure");
    }).pipe(memory),
  );

  it.effect("006_ProjectMove enforces lease, moved-out, incoming, and origin constraints", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();

      const indexRows = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master
        WHERE type = 'index' AND name = 'idx_bottega_project_move_moved_out_root'
      `;
      assert.deepStrictEqual(indexRows, [{ name: "idx_bottega_project_move_moved_out_root" }]);

      // Outgoing lease defaults and single-active-move-per-project + unique move_id constraints.
      yield* sql`
        INSERT INTO bottega_project_move_outgoing
          (project_id, move_id, target_environment_id, target_label, phase, saved_enabled_task_ids_json, created_at, updated_at)
        VALUES
          ('proj-1', 'pmv-1', 'env-b', 'Mac mini', 'fencing', '["task-1"]', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
      `;
      const [lease] = yield* sql<{
        readonly cancel_requested: number;
        readonly strip_git: number;
        readonly saved_auto_pull: number;
        readonly total_bytes: number;
        readonly chunk_size: number;
        readonly uploaded_chunks: number;
        readonly total_chunks: number;
      }>`
        SELECT cancel_requested, strip_git, saved_auto_pull, total_bytes, chunk_size, uploaded_chunks, total_chunks
        FROM bottega_project_move_outgoing WHERE project_id = 'proj-1'
      `;
      assert.deepStrictEqual(lease, {
        cancel_requested: 0,
        strip_git: 0,
        saved_auto_pull: 0,
        total_bytes: 0,
        chunk_size: 8388608,
        uploaded_chunks: 0,
        total_chunks: 0,
      });
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
              INSERT INTO bottega_project_move_outgoing
                (project_id, move_id, target_environment_id, target_label, phase, saved_enabled_task_ids_json, created_at, updated_at)
              VALUES
                ('proj-1', 'pmv-2', 'env-c', 'Studio', 'fencing', '[]', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
            `,
        ))._tag,
        "Failure",
      );
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
              INSERT INTO bottega_project_move_outgoing
                (project_id, move_id, target_environment_id, target_label, phase, saved_enabled_task_ids_json, created_at, updated_at)
              VALUES
                ('proj-2', 'pmv-1', 'env-c', 'Studio', 'fencing', '[]', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
            `,
        ))._tag,
        "Failure",
      );

      // Moved-out table enforces unique project_id and move_id.
      yield* sql`
        INSERT INTO bottega_project_move_moved_out
          (project_id, workspace_root, move_id, target_environment_id, target_label, target_project_id, moved_at)
        VALUES
          ('proj-1', '/work/accounting', 'pmv-1', 'env-b', 'Mac mini', 'proj-b-1', '2026-12-21T00:01:00.000Z')
      `;
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
              INSERT INTO bottega_project_move_moved_out
                (project_id, workspace_root, move_id, target_environment_id, target_label, target_project_id, moved_at)
              VALUES
                ('proj-2', '/work/other', 'pmv-1', 'env-b', 'Mac mini', 'proj-b-2', '2026-12-21T00:01:00.000Z')
            `,
        ))._tag,
        "Failure",
      );

      // Incoming table enforces unique move_id.
      yield* sql`
        INSERT INTO bottega_project_move_incoming
          (move_id, source_environment_id, source_label, source_project_id, source_title, state, manifest_json, total_bytes, chunk_size, total_chunks, received_chunks_json, created_at, updated_at)
        VALUES
          ('pmv-1', 'env-a', 'MacBook', 'proj-1', 'Accounting', 'receiving', '{}', 1024, 8388608, 1, '[]', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
      `;
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
              INSERT INTO bottega_project_move_incoming
                (move_id, source_environment_id, source_label, source_project_id, source_title, state, manifest_json, total_bytes, chunk_size, total_chunks, received_chunks_json, created_at, updated_at)
              VALUES
                ('pmv-1', 'env-a', 'MacBook', 'proj-1', 'Accounting', 'aborted', '{}', 1024, 8388608, 1, '[]', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z')
            `,
        ))._tag,
        "Failure",
      );

      // Origin table enforces unique project_id, move_id, and (source_environment_id, source_project_id).
      yield* sql`
        INSERT INTO bottega_project_move_origin
          (project_id, move_id, source_environment_id, source_label, source_project_id, moved_at)
        VALUES
          ('proj-b-1', 'pmv-1', 'env-a', 'MacBook', 'proj-1', '2026-12-21T00:01:00.000Z')
      `;
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
              INSERT INTO bottega_project_move_origin
                (project_id, move_id, source_environment_id, source_label, source_project_id, moved_at)
              VALUES
                ('proj-b-2', 'pmv-2', 'env-a', 'MacBook', 'proj-1', '2026-12-21T00:02:00.000Z')
            `,
        ))._tag,
        "Failure",
      );

      // Re-running migration 006 is idempotent and preserves existing rows.
      yield* ProjectMove;
      const origins = yield* sql<{ readonly project_id: string }>`
        SELECT project_id FROM bottega_project_move_origin
      `;
      assert.deepStrictEqual(origins, [{ project_id: "proj-b-1" }]);
    }).pipe(memory),
  );

  it.effect("007_BasePendingWritebacks upgrades from 006 and enforces partial unique indexes", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      // Simulate an existing host database that is already up to date through 006_ProjectMove.
      yield* runMigrations();
      yield* sql`DROP TABLE bottega_base_pending_writebacks`;
      yield* sql`DELETE FROM ${sql(BOTTEGA_LEDGER)} WHERE migration_id >= 7`;
      yield* sql`
        INSERT INTO bottega_project_move_origin
          (project_id, move_id, source_environment_id, source_label, source_project_id, moved_at)
        VALUES
          ('proj-keep', 'pmv-keep', 'env-a', 'MacBook', 'proj-src', '2026-12-21T00:01:00.000Z')
      `;
      assert.isTrue(yield* hasPendingMigrations());

      // Running migrations sequentially upgrades 006 -> 007 while preserving 006 rows.
      yield* runMigrations();
      assert.isFalse(yield* hasPendingMigrations());
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), bottegaMigrationManifest);
      assert.deepStrictEqual(
        yield* sql<{ readonly project_id: string }>`
          SELECT project_id FROM bottega_project_move_origin
        `,
        [{ project_id: "proj-keep" }],
      );

      const indexRows = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master
        WHERE type = 'index'
          AND tbl_name = 'bottega_base_pending_writebacks'
          AND name IN ('idx_base_pending_item', 'idx_base_pending_req', 'idx_base_pending_unbound')
        ORDER BY name
      `;
      assert.deepStrictEqual(indexRows, [
        { name: "idx_base_pending_item" },
        { name: "idx_base_pending_req" },
        { name: "idx_base_pending_unbound" },
      ]);

      // Insert one unbound armed job (without request_id or source_item_id).
      yield* sql`
        INSERT INTO bottega_base_pending_writebacks (
          id, thread_id, run_id, project_id, table_name, table_id,
          row_key_json, record_revision, column_name, position,
          operation_id, request_hash, state, created_at, updated_at
        ) VALUES (
          'bpw-1', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
          '[{"column":"id","storage":"integer","value":2}]', '0:1', 'frame', 'append',
          'op-1', 'hash-1', 'armed', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
        )
      `;
      const [row1] = yield* sql<{ readonly retry_count: number }>`
        SELECT retry_count FROM bottega_base_pending_writebacks WHERE id = 'bpw-1'
      `;
      assert.deepStrictEqual(row1, { retry_count: 0 });

      // Duplicate operation_id fails.
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
            INSERT INTO bottega_base_pending_writebacks (
              id, thread_id, run_id, project_id, table_name, table_id,
              row_key_json, record_revision, column_name, position,
              operation_id, request_hash, request_id, state, created_at, updated_at
            ) VALUES (
              'bpw-dup-op', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
              '[{"column":"id","storage":"integer","value":3}]', '0:1', 'frame', 'append',
              'op-1', 'hash-2', 'req-1', 'armed', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
            )
          `,
        ))._tag,
        "Failure",
      );

      // Second unbound armed row without request_id or source_item_id in the same run fails (idx_base_pending_unbound).
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
            INSERT INTO bottega_base_pending_writebacks (
              id, thread_id, run_id, project_id, table_name, table_id,
              row_key_json, record_revision, column_name, position,
              operation_id, request_hash, state, created_at, updated_at
            ) VALUES (
              'bpw-2', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
              '[{"column":"id","storage":"integer","value":3}]', '0:1', 'frame', 'append',
              'op-2', 'hash-2', 'armed', '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
            )
          `,
        ))._tag,
        "Failure",
      );

      // Once bpw-1 binds to source_item_id, a second unbound armed row in the same run is allowed.
      yield* sql`
        UPDATE bottega_base_pending_writebacks
        SET state = 'bound', source_item_id = 'item-a', updated_at = '2026-12-21T00:00:01.000Z'
        WHERE id = 'bpw-1'
      `;
      yield* sql`
        INSERT INTO bottega_base_pending_writebacks (
          id, thread_id, run_id, project_id, table_name, table_id,
          row_key_json, record_revision, column_name, position,
          operation_id, request_hash, state, created_at, updated_at
        ) VALUES (
          'bpw-2', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
          '[{"column":"id","storage":"integer","value":3}]', '0:1', 'frame', 'append',
          'op-2', 'hash-2', 'armed', '2026-12-21T00:00:02.000Z', '2026-12-21T00:00:02.000Z'
        )
      `;

      // Duplicate (thread_id, run_id, source_item_id) fails (idx_base_pending_item).
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
            UPDATE bottega_base_pending_writebacks
            SET state = 'bound', source_item_id = 'item-a'
            WHERE id = 'bpw-2'
          `,
        ))._tag,
        "Failure",
      );

      // Multiple armed jobs with distinct request_id are allowed, while duplicate request_id fails (idx_base_pending_req).
      yield* sql`
        INSERT INTO bottega_base_pending_writebacks (
          id, thread_id, run_id, project_id, table_name, table_id,
          row_key_json, record_revision, column_name, position,
          operation_id, request_hash, request_id, state, created_at, updated_at
        ) VALUES (
          'bpw-req-1', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
          '[{"column":"id","storage":"integer","value":4}]', '0:1', 'frame', 'append',
          'op-req-1', 'hash-req-1', 'req-1', 'armed', '2026-12-21T00:00:03.000Z', '2026-12-21T00:00:03.000Z'
        )
      `;
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
            INSERT INTO bottega_base_pending_writebacks (
              id, thread_id, run_id, project_id, table_name, table_id,
              row_key_json, record_revision, column_name, position,
              operation_id, request_hash, request_id, state, created_at, updated_at
            ) VALUES (
              'bpw-req-dup', 'thread-1', 'run-1', 'proj-1', 'shots', 'tbl-shots',
              '[{"column":"id","storage":"integer","value":5}]', '0:1', 'frame', 'append',
              'op-req-dup', 'hash-req-dup', 'req-1', 'armed', '2026-12-21T00:00:03.000Z', '2026-12-21T00:00:03.000Z'
            )
          `,
        ))._tag,
        "Failure",
      );

      // Re-running migration 007 is idempotent and preserves existing rows.
      yield* BasePendingWritebacks;
      const countRows = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM bottega_base_pending_writebacks
      `;
      assert.deepStrictEqual(countRows, [{ count: 3 }]);
    }).pipe(memory),
  );

  it.effect("014_InlineQuestions enforces uniqueness, cascade delete, and idempotency", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      yield* sql`PRAGMA foreign_keys = ON`;

      yield* sql`
        INSERT INTO bottega_inline_questions (
          id, main_thread_id, message_id, turn_ordinal, anchor_version,
          anchor_text, anchor_start, anchor_end, anchor_prefix, anchor_suffix,
          anchor_state, provider_instance_id, model_selection_json,
          unread_count, created_at, updated_at
        ) VALUES (
          'iq_mig_1', 'thread-1', 'msg-1', 1, 1,
          'chunk', 0, 5, '', '',
          'anchored', 'codex', '{"instanceId":"codex","model":"gpt-5.4"}',
          0, '2026-12-26T00:00:00.000Z', '2026-12-26T00:00:00.000Z'
        )
      `;
      yield* sql`
        INSERT INTO bottega_inline_question_entries (
          id, question_id, main_thread_id, client_request_id, queue_order,
          user_text, assistant_text, status, snapshot_event_sequence,
          snapshot_main_run_ordinal, snapshot_main_item_ordinal,
          snapshot_source_message_id, snapshot_source_raw_offset,
          snapshot_prior_entry_ids_json, created_at
        ) VALUES (
          'iqe_mig_1', 'iq_mig_1', 'thread-1', 'req-1', 1,
          'Why 8 MiB?', '', 'queued', 10,
          1, 2, 'msg-1', 42, '[]', '2026-12-26T00:00:00.000Z'
        )
      `;

      // Duplicate (main_thread_id, client_request_id) must fail.
      assert.strictEqual(
        (yield* Effect.exit(
          sql`
            INSERT INTO bottega_inline_question_entries (
              id, question_id, main_thread_id, client_request_id, queue_order,
              user_text, assistant_text, status, snapshot_event_sequence,
              snapshot_main_run_ordinal, snapshot_main_item_ordinal,
              snapshot_source_message_id, snapshot_source_raw_offset,
              snapshot_prior_entry_ids_json, created_at
            ) VALUES (
              'iqe_mig_dup', 'iq_mig_1', 'thread-1', 'req-1', 2,
              'Duplicate', '', 'queued', 10,
              1, 2, 'msg-1', 42, '[]', '2026-12-26T00:00:01.000Z'
            )
          `,
        ))._tag,
        "Failure",
      );

      // Re-running migration 014 is idempotent and preserves existing rows.
      yield* InlineQuestions;
      const beforeDelete = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM bottega_inline_question_entries WHERE question_id = 'iq_mig_1'
      `;
      assert.deepStrictEqual(beforeDelete, [{ count: 1 }]);

      // Deleting parent question cascades to entries.
      yield* sql`DELETE FROM bottega_inline_questions WHERE id = 'iq_mig_1'`;
      const afterDelete = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM bottega_inline_question_entries WHERE question_id = 'iq_mig_1'
      `;
      assert.deepStrictEqual(afterDelete, [{ count: 0 }]);
    }).pipe(memory),
  );

  it.effect("a database from before the split runs upstream's 103 and keeps its data", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* databaseFromBeforeTheSplit;
      // The owner lock is taken only for a pending database, and the move writes.
      assert.isTrue(yield* hasPendingMigrations());

      // The migrator runs only ids above the highest recorded. With the Bottega row still at 103,
      // upstream's own 103 would never run.
      assert.deepStrictEqual(yield* runMigrations(), upstreamSinceTheSplit);
      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      assert.deepStrictEqual(
        yield* sql`SELECT migration_id, created_at, name FROM ${sql(BOTTEGA_LEDGER)} WHERE migration_id = 1`,
        [{ migration_id: 1, created_at: "2026-11-21 08:00:00", name: "AppAiCalls" }],
      );
      assert.deepStrictEqual(yield* sql`SELECT source_kind, source_key FROM bottega_app_ai_calls`, [
        { source_kind: "project", source_key: JSON.stringify(["v2", "project", "project", "app"]) },
      ]);
      assert.deepStrictEqual(yield* sql`SELECT name FROM bottega_app_ai_calls`, [
        { name: "summarize" },
      ]);

      // query_only rejects every write: a second start must find nothing to do.
      assert.isFalse(yield* hasPendingMigrations());
      yield* sql`PRAGMA query_only = ON`;
      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(memory),
  );

  it.effect("a move that stopped halfway finishes without a second ledger row", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* databaseFromBeforeTheSplit;
      yield* sql`
        CREATE TABLE ${sql(BOTTEGA_LEDGER)} (
          migration_id integer PRIMARY KEY NOT NULL,
          created_at datetime NOT NULL DEFAULT current_timestamp,
          name VARCHAR(255) NOT NULL
        )
      `;
      yield* sql`INSERT INTO ${sql(BOTTEGA_LEDGER)} (migration_id, name) VALUES (1, 'AppAiCalls')`;

      yield* runMigrations();

      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), bottegaMigrationManifest);
    }).pipe(memory),
  );

  it.effect("a database from a build without agent feedback runs upstream's 108 late", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* databaseWithoutAgentFeedback;
      assert.isTrue(yield* hasPendingMigrations());

      yield* runMigrations();

      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), bottegaMigrationManifest);
      // The table works, and the rest of the database is as it was.
      yield* sql`
        INSERT INTO agent_feedback
          (id, created_at, kind, subject, expected, actual, workaround, source)
        VALUES ('report', '2026-11-25T08:00:00Z', 'bug', 'general', 'a', 'b', '', 'mcp')
      `;
      const calls = yield* sql<{ readonly name: string }>`SELECT name FROM bottega_app_ai_calls`;
      assert.deepStrictEqual(calls, [{ name: "summarize" }]);
      assert.isFalse(yield* hasPendingMigrations());
      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(memory),
  );

  it.effect("a late 108 that finds its table only records the migration", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      yield* sql`
        INSERT INTO agent_feedback
          (id, created_at, kind, subject, expected, actual, workaround, source)
        VALUES ('kept', '2026-11-25T08:00:00Z', 'bug', 'general', 'a', 'b', '', 'mcp')
      `;
      yield* sql`DELETE FROM effect_sql_migrations WHERE migration_id = 108`;

      yield* runMigrations();

      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      const reports = yield* sql<{ readonly id: string }>`SELECT id FROM agent_feedback`;
      assert.deepStrictEqual(reports, [{ id: "kept" }]);
    }).pipe(memory),
  );

  it.effect("a database that stopped before 108 runs it in its place, not late", () =>
    Effect.gen(function* () {
      yield* runMigrations({ toMigrationInclusive: 107 });
      assert.isFalse(yield* tableExists("agent_feedback"));

      const ran = yield* runMigrations();

      assert.deepStrictEqual(
        ran.map(([id]) => id),
        migrationManifest.filter(([id]) => id > 107).map(([id]) => id),
      );
      assert.isTrue(yield* tableExists("agent_feedback"));
    }).pipe(memory),
  );

  it.effect("a partial upstream run does not start the Bottega sequence", () =>
    Effect.gen(function* () {
      yield* runMigrations({ toMigrationInclusive: 54 });

      assert.isFalse(yield* tableExists(BOTTEGA_LEDGER));
      assert.isFalse(yield* tableExists("bottega_app_ai_calls"));

      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE orchestration_v2_events (blocked INTEGER)`;
      assert.strictEqual((yield* Effect.exit(runMigrations()))._tag, "Failure");
      assert.isFalse(yield* tableExists(BOTTEGA_LEDGER));
      assert.isFalse(yield* tableExists("bottega_app_ai_calls"));

      yield* sql`DROP TABLE orchestration_v2_events`;
      yield* runMigrations();
      assert.deepStrictEqual(yield* ledger("effect_sql_migrations"), migrationManifest);
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), bottegaMigrationManifest);
    }).pipe(memory),
  );
  it.effect("refuses a database whose Bottega ledger a newer build wrote", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      const newerId = Math.max(...bottegaMigrationManifest.map(([id]) => id)) + 1;
      yield* sql`
        INSERT INTO ${sql(BOTTEGA_LEDGER)} (migration_id, created_at, name)
        VALUES (${newerId}, '2027-01-01 00:00:00', 'FromANewerBuild')
      `;
      const before = yield* ledger(BOTTEGA_LEDGER);

      const failure = yield* Effect.flip(runMigrations());
      assert.equal(failure._tag, "MigrationError");
      assert.include(failure.message, `bottega ${newerId}_FromANewerBuild`);
      // The refusal wrote nothing: the ledger is as the newer build left it.
      assert.deepStrictEqual(yield* ledger(BOTTEGA_LEDGER), before);
    }).pipe(memory),
  );
});

it.layer(NodeServices.layer)("Bottega migrations when the server opens its database", (it) => {
  // An upgrade between two builds with the same upstream migrations has only Bottega's to run.
  it.effect("runs them when the upstream sequence is current", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const databasePath = path.join(
        yield* fs.makeTempDirectoryScoped({ prefix: "bottega-upgrade-" }),
        "state.sqlite",
      );
      yield* runMigrations({ toMigrationInclusive: BUILD_MIGRATION_HEAD }).pipe(
        Effect.provide(NodeSqliteClient.layer({ filename: databasePath })),
      );

      const recorded = yield* ledger(BOTTEGA_LEDGER).pipe(
        Effect.provide(SqlitePersistence.layerFromPath(databasePath)),
      );
      assert.deepStrictEqual(recorded, bottegaMigrationManifest);
    }),
  );
});

it.layer(NodeServices.layer)("Bottega migrations in the service preflight", (it) => {
  it.effect("accepts a database from before the split and blocks a newer Bottega sequence", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const databasePath = path.join(
        yield* fs.makeTempDirectoryScoped({ prefix: "bottega-preflight-" }),
        "state.sqlite",
      );
      const db = new NodeSqlite.DatabaseSync(databasePath);
      db.exec("CREATE TABLE effect_sql_migrations (migration_id INTEGER PRIMARY KEY, name TEXT)");
      const insert = db.prepare("INSERT INTO effect_sql_migrations VALUES (?, ?)");
      for (const [id, name] of migrationManifest) {
        if (id <= LAST_UPSTREAM_BEFORE_THE_SPLIT) insert.run(id, name);
      }
      insert.run(103, "AppAiCalls");
      const preflight = () =>
        runServicePreflight({ databasePath, launcherProtocol: SERVICE_LAUNCHER_PROTOCOL });

      // The update to this build starts on that database, so the preflight must let it through.
      assert.strictEqual(preflight().status, "ready");
      assert.strictEqual(databaseMigrationHead(databasePath), BUILD_MIGRATION_HEAD);

      const newerId = Math.max(...bottegaMigrationManifest.map(([id]) => id)) + 1;
      db.exec(`CREATE TABLE ${BOTTEGA_LEDGER} (migration_id INTEGER PRIMARY KEY, name TEXT)`);
      db.prepare(`INSERT INTO ${BOTTEGA_LEDGER} VALUES (?, ?)`).run(newerId, "FromANewerBuild");
      db.close();

      const blocked = preflight();
      assert.strictEqual(blocked.status, "blocked");
      assert.include(
        blocked.status === "blocked" ? blocked.reason : "",
        `bottega ${newerId}_FromANewerBuild`,
      );
    }),
  );

  it.effect("accepts a database from a build without agent feedback", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const databasePath = path.join(
        yield* fs.makeTempDirectoryScoped({ prefix: "bottega-preflight-" }),
        "state.sqlite",
      );
      const db = new NodeSqlite.DatabaseSync(databasePath);
      db.exec("CREATE TABLE effect_sql_migrations (migration_id INTEGER PRIMARY KEY, name TEXT)");
      const insert = db.prepare("INSERT INTO effect_sql_migrations VALUES (?, ?)");
      for (const [id, name] of migrationManifest) {
        if (id !== 108) insert.run(id, name);
      }
      db.close();

      // The update to this build starts on that database, so the preflight must let it through.
      const preflight = runServicePreflight({
        databasePath,
        launcherProtocol: SERVICE_LAUNCHER_PROTOCOL,
      });
      assert.strictEqual(preflight.status === "blocked" ? preflight.reason : "ready", "ready");
    }),
  );

  // The ledger records ids, so a file that is not registered would never run.
  it.effect("registers every Bottega migration file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const files = (yield* fs.readDirectory(import.meta.dirname)).flatMap((name) => {
        const match = /^(\d+)_(\w+)\.ts$/.exec(name);
        return match ? [[Number(match[1]), match[2]] as const] : [];
      });
      assert.deepStrictEqual(
        files.toSorted(([a], [b]) => a - b),
        bottegaMigrationManifest,
      );
      assert.deepStrictEqual(
        bottegaMigrationManifest.map(([id]) => id),
        bottegaMigrationManifest.map((_, index) => index + 1),
      );
    }),
  );
});
