/**
 * [INPUT]: Completed composer entries and the host state database.
 * [OUTPUT]: Durable save and take operations and a live feed for paired clients.
 * [POS]: Shares the host's stash across WebSocket sessions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { MAX_STASH_ENTRIES, PromptStashError } from "@t3tools/contracts/bottega";
import { SharedStashedPrompt, type StashedPrompt } from "@t3tools/contracts/composerContext";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

const changes = ["prompt-stash"];
const MAX_STASH_BYTES = 8 * 1024 * 1024;
const entryJson = Schema.fromJsonString(SharedStashedPrompt);
const decode = Schema.decodeEffect(entryJson);
const encode = Schema.encodeEffect(entryJson);
const storageError = () => new PromptStashError({ message: "Could not access the prompt stash." });

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const updates = yield* Reactivity.make;

  const save = Effect.fn("PromptStash.save")(
    function* (entry: StashedPrompt) {
      const [existing] = yield* sql<{ taken: number }>`
        SELECT entry IS NULL AS taken FROM bottega_prompt_stash WHERE id = ${entry.id}
      `;
      if (existing) return existing.taken ? ("taken" as const) : ("saved" as const);
      const json = yield* encode(entry);
      const [usage] = yield* sql<{ count: number; bytes: number }>`
        SELECT count(*) AS count, coalesce(sum(octet_length(entry)), 0) AS bytes
        FROM bottega_prompt_stash WHERE entry IS NOT NULL
      `;
      if (
        usage &&
        (usage.count >= MAX_STASH_ENTRIES ||
          usage.bytes + Buffer.byteLength(json) > MAX_STASH_BYTES)
      ) {
        return "full" as const;
      }
      yield* sql`INSERT INTO bottega_prompt_stash (id, entry) VALUES (${entry.id}, ${json})`;
      yield* sql.afterCommit(updates.invalidate(changes));
      return "saved" as const;
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  const take = Effect.fn("PromptStash.take")(
    function* ({ id, requestId }: { readonly id: string; readonly requestId: string }) {
      const rows = yield* sql`
        UPDATE bottega_prompt_stash SET entry = NULL, taken_by = ${requestId}
        WHERE id = ${id} AND entry IS NOT NULL RETURNING id
      `;
      if (rows.length > 0) {
        yield* sql.afterCommit(updates.invalidate(changes));
        return true;
      }
      const [prior] =
        yield* sql`SELECT 1 FROM bottega_prompt_stash WHERE id = ${id} AND taken_by = ${requestId}`;
      return prior !== undefined;
    },
    sql.withTransaction,
    Effect.mapError(storageError),
  );

  const subscribe = () =>
    updates
      .stream(
        changes,
        sql<{ id: string }>`
      SELECT id FROM bottega_prompt_stash WHERE entry IS NOT NULL ORDER BY id
    `,
      )
      .pipe(
        Stream.mapAccumEffect(
          () => new Set<string>(),
          (previous, rows) =>
            Effect.gen(function* () {
              const ids = rows.map((row) => row.id);
              const missing = ids.filter((id) => !previous.has(id));
              const entries =
                missing.length === 0
                  ? []
                  : yield* sql<{ entry: string }>`
            SELECT entry FROM bottega_prompt_stash WHERE entry IS NOT NULL AND id IN ${sql.in(missing)}
          `;
              const added = yield* Effect.forEach(entries, (row) => decode(row.entry));
              return [new Set(ids), [{ ids, added }]] as const;
            }),
        ),
        Stream.mapError(storageError),
      );
  return { save, take, subscribe };
});

export class PromptStash extends Context.Service<PromptStash, Effect.Success<typeof make>>()(
  "bottega/bottega/PromptStash",
) {}
