/**
 * [INPUT]: The Bottega migration runner of the host state database.
 * [OUTPUT]: A bounded, indexed App AI metadata table.
 * [POS]: Installs persistent call history for AppAi on the host.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE bottega_app_ai_calls (
      id INTEGER PRIMARY KEY,
      project_id TEXT NOT NULL,
      app_id TEXT NOT NULL,
      name TEXT NOT NULL,
      at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      status TEXT NOT NULL,
      instance_id TEXT NOT NULL,
      model TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX bottega_app_ai_calls_app
    ON bottega_app_ai_calls(project_id, app_id, id DESC)
  `;
});
