/**
 * [INPUT]: Deleted project bindings, the host database and its model settings.
 * [OUTPUT]: Retryable removal of per-binding model overrides.
 * [POS]: The SQL trigger removes history synchronously. Settings can be on a separate disk.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { ServerSettingsService } from "../../serverSettings.ts";

const decodeKey = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));
export const cleanupAppAi = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const settings = Option.getOrUndefined(yield* Effect.serviceOption(ServerSettingsService));
  if (!settings) return Effect.void;
  return Effect.gen(function* () {
    const rows = yield* sql<{ binding_id: string }>`SELECT binding_id FROM bottega_app_ai_cleanup`;
    if (!rows.length) return;
    const removed = new Set(rows.map((r) => r.binding_id));
    const current = yield* settings.getSettings;
    const patch: Record<string, null> = {};
    for (const key of Object.keys(current.appAiModelOverrides)) {
      const parts = Option.getOrUndefined(decodeKey(key));
      if (
        parts &&
        parts.length === 7 &&
        parts[0] === "v2" &&
        parts[1] === "installedProject" &&
        removed.has(parts[6]!)
      )
        patch[key] = null;
    }
    if (Object.keys(patch).length) yield* settings.updateSettings({ appAiModelOverrides: patch });
    yield* sql`DELETE FROM bottega_app_ai_cleanup WHERE binding_id IN ${sql.in([...removed])}`;
  }).pipe(
    Effect.catch(() => Effect.logWarning("Deferred removal of detached App model settings.")),
  );
});
