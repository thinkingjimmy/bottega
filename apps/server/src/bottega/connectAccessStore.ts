/**
 * [INPUT]: Local SQLite, verified relay mints, account and link identities.
 * [OUTPUT]: Durable Connect enrollment, revocations, login bindings and check evidence.
 * [POS]: A check and a receipt can survive separate crashes. No credentials are stored here.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ConnectRevocationTarget } from "@t3tools/contracts/bottega";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export interface CheckEvidence {
  readonly account: string;
  readonly environment: string;
  readonly binding: string;
  readonly version: number;
  readonly checkedAt: string;
  readonly observedAt: number;
  readonly latestWall: number;
  readonly elapsed: number;
}

export const makeConnectAccessStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The release switch controls new enrollments only. Removing it never weakens a host.
  const enroll = yield* Config.Boolean("BOTTEGA_CONNECT_HOST_CHECKS").pipe(
    Config.withDefault(false),
    Effect.orDie,
  );
  if (enroll)
    yield* sql`INSERT OR IGNORE INTO bottega_connect_check(id) VALUES (1)`.pipe(Effect.orDie);
  const enabled =
    (yield* sql`SELECT id FROM bottega_connect_check WHERE id = 1`.pipe(Effect.orDie)).length === 1;

  const load = sql<CheckEvidence & { pending: number | null }>`
    SELECT account, environment, binding, version, checked_at AS checkedAt, observed_at AS observedAt,
           latest_wall AS latestWall, elapsed, pending FROM bottega_connect_check WHERE id = 1
  `.pipe(Effect.map(([row]) => row));

  const save = (state: CheckEvidence) =>
    sql`
    UPDATE bottega_connect_check SET account = ${state.account}, environment = ${state.environment},
    binding = ${state.binding}, version = ${state.version}, checked_at = ${state.checkedAt},
    observed_at = ${state.observedAt}, latest_wall = ${state.latestWall}, elapsed = ${state.elapsed},
    pending = NULL WHERE id = 1
      AND (account IS NOT ${state.account} OR pending IS NULL OR pending <= ${state.version})
      AND (binding IS NOT ${state.binding} OR (
        COALESCE(version, 0) <= ${state.version} AND (checked_at IS NULL OR checked_at < ${state.checkedAt})
      )) RETURNING id`.pipe(Effect.map((rows) => rows.length === 1));
  const checkpoint = (state: CheckEvidence) => sql`
    UPDATE bottega_connect_check SET latest_wall = MAX(latest_wall, ${state.latestWall}),
      elapsed = MAX(elapsed, ${state.elapsed})
    WHERE binding = ${state.binding} AND checked_at = ${state.checkedAt}`;
  const requireVersion = (account: string, version: number) => sql`
    UPDATE bottega_connect_check SET
      pending = CASE WHEN account = ${account} THEN MAX(COALESCE(pending, 0), ${version}) ELSE ${version} END,
      binding = CASE WHEN account = ${account} THEN binding ELSE NULL END,
      account = ${account} WHERE id = 1`;

  const deny = (account: string, target: ConnectRevocationTarget) => sql`
    INSERT OR IGNORE INTO bottega_connect_denials(account, device, login)
    VALUES (${account}, ${target.proofKeyThumbprint}, ${target.signInId})`;
  const applied = (account: string, target: ConnectRevocationTarget, version: number) => sql`
    UPDATE bottega_connect_denials SET applied_version = MAX(applied_version, ${version})
    WHERE account = ${account} AND device = ${target.proofKeyThumbprint} AND login = ${target.signInId}`;
  const deniedVersion = (account: string, key: string, login?: string) =>
    sql<{ version: number }>`
      SELECT applied_version AS version FROM bottega_connect_denials WHERE account = ${account}
      AND device = ${key} AND (${login ?? null} IS NULL OR login = ${login ?? null}) LIMIT 1
    `.pipe(Effect.map(([row]) => row?.version));

  const mint = (id: string) =>
    sql<{ account: string; binding: string; login: string | null }>`
      SELECT account, binding, login FROM bottega_connect_mints WHERE id = ${id}
    `.pipe(Effect.map(([row]) => row));
  const bindMint = Effect.fnUntraced(function* (
    id: string,
    account: string,
    binding: string,
    login: string | undefined,
    expires: number,
  ) {
    const now = yield* Clock.currentTimeMillis;
    yield* sql`DELETE FROM bottega_connect_mints WHERE expires <= ${now}`;
    yield* sql`INSERT INTO bottega_connect_mints(id, account, binding, login, expires)
      VALUES (${id}, ${account}, ${binding}, ${login ?? null}, ${expires})`;
  });
  return {
    enabled,
    load,
    save,
    checkpoint,
    requireVersion,
    deny,
    deniedVersion,
    applied,
    mint,
    bindMint,
  };
});
export type ConnectAccessStore = Effect.Success<typeof makeConnectAccessStore>;
