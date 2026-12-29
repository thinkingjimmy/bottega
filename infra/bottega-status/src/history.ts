/**
 * [INPUT]: The rows that the checks wrote.
 * [OUTPUT]: Each service now and over 90 days, and the interruptions.
 * [POS]: Read side of the status page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { targetsOf } from "./checks.ts";
import { DAY, type Env, MINUTE, type ServiceId, type State } from "./env.ts";

export const HISTORY_DAYS = 90;
const STALE_AFTER = 3 * MINUTE;

export interface Incident {
  readonly service: ServiceId;
  readonly kind: "slow" | "down";
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly ownerTold: boolean;
}

export interface ServiceStatus {
  readonly id: ServiceId;
  /** Unknown when the last check is missing or old. */
  readonly state: State | "unknown";
  readonly checkedAt: number | null;
  readonly days: readonly (State | "unknown")[];
  /** In percent, rounded down so that any downtime shows. Null before the first check. */
  readonly uptime: number | null;
}

export interface Status {
  readonly services: readonly ServiceStatus[];
  readonly open: readonly Incident[];
  readonly past: readonly Incident[];
}

interface IncidentRow {
  readonly service: ServiceId;
  readonly kind: "slow" | "down";
  readonly started_at: number;
  readonly ended_at: number | null;
  readonly told_start: number | null;
}

export async function readStatus(env: Env, now: number): Promise<Status> {
  const today = now - (now % DAY);
  const first = today - (HISTORY_DAYS - 1) * DAY;
  const [serviceRows = [], dayRows = [], incidentRows = []] = (
    await env.DB.batch([
      env.DB.prepare("SELECT id, checked_at, recent, state FROM services"),
      env.DB.prepare("SELECT service, day, checks, failed FROM days WHERE day >= ?").bind(first),
      env.DB.prepare(
        "SELECT service, kind, started_at, ended_at, told_start FROM incidents WHERE ended_at IS NULL OR ended_at > ? ORDER BY started_at DESC",
      ).bind(first),
    ])
  ).map(({ results }) => results);
  const shown = targetsOf(env).map(({ id }) => id);
  const incidents = (incidentRows as IncidentRow[])
    .filter(({ service }) => shown.includes(service))
    .map((row) => ({
      service: row.service,
      kind: row.kind,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      ownerTold: row.told_start !== null,
    }));
  const rows = serviceRows as {
    id: ServiceId;
    checked_at: number;
    recent: string;
    state: State;
  }[];
  const checks = new Map(
    (dayRows as { service: ServiceId; day: number; checks: number; failed: number }[]).map(
      (row) => [`${row.service} ${row.day}`, row],
    ),
  );
  const services = shown.map((id): ServiceStatus => {
    const row = rows.find((candidate) => candidate.id === id);
    const own = incidents.filter(({ service }) => service === id);
    let checked = 0;
    let failed = 0;
    const days = Array.from({ length: HISTORY_DAYS }, (_, index) => {
      const day = first + index * DAY;
      const counted = checks.get(`${id} ${day}`);
      checked += counted?.checks ?? 0;
      failed += counted?.failed ?? 0;
      if (counted === undefined) return "unknown";
      const touching = own.filter(
        ({ startedAt, endedAt }) => startedAt < day + DAY && (endedAt ?? now) > day,
      );
      if (touching.some(({ kind }) => kind === "down")) return "down";
      if (touching.length > 0) return "slow";
      return "ok";
    });
    // Without a good reading there is no evidence yet that the service works.
    const unknown =
      row === undefined ||
      now - row.checked_at > STALE_AFTER ||
      (row.state === "ok" && !/^[12]*0/.test(row.recent));
    return {
      id,
      state: unknown ? "unknown" : row.state,
      checkedAt: row?.checked_at ?? null,
      days,
      uptime:
        checked === 0
          ? null
          : Math.max(0, Math.floor(((checked - failed) * 10_000) / checked) / 100),
    };
  });
  return {
    services,
    open: incidents.filter(({ endedAt }) => endedAt === null),
    past: incidents.filter(({ endedAt }) => endedAt !== null),
  };
}
