/**
 * [INPUT]: The rows that the checks wrote.
 * [OUTPUT]: Each service now and over 90 days, and the interruptions.
 * [POS]: Read side of the status page.
 * [PROTOCOL]: Update this header when making changes.
 */
import { targetsOf } from "./checks.ts";
import { DAY, type Env, MINUTE, type ServiceId, type State } from "./env.ts";

export const HISTORY_DAYS = 90;
export const SHORT_HISTORY_DAYS = HISTORY_DAYS / 2;
const STALE_AFTER = 3 * MINUTE;

export interface Incident {
  readonly service: ServiceId;
  readonly kind: "slow" | "down";
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly ownerTold: boolean;
}

interface HistoryDay {
  readonly state: State | "unknown";
  /** Time spent in the displayed state, only for a confirmed interruption. */
  readonly durationMs?: number;
}

export interface ServiceStatus {
  readonly id: ServiceId;
  /** Unknown when the last check is missing or old. */
  readonly state: State | "unknown";
  readonly checkedAt: number | null;
  readonly days: readonly HistoryDay[];
  /** In percent, rounded down so that any downtime shows. Null before the first check. */
  readonly uptime: number | null;
  readonly shortUptime: number | null;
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

interface Counts {
  readonly checks: number;
  readonly failed: number;
}

function uptimeOf(days: readonly (Counts | undefined)[]): number | null {
  let checked = 0;
  let failed = 0;
  for (const day of days) {
    checked += day?.checks ?? 0;
    failed += day?.failed ?? 0;
  }
  return checked === 0
    ? null
    : Math.max(0, Math.floor(((checked - failed) * 10_000) / checked) / 100);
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
    (dayRows as (Counts & { service: ServiceId; day: number })[]).map((row) => [
      `${row.service} ${row.day}`,
      row,
    ]),
  );
  const services = shown.map((id): ServiceStatus => {
    const row = rows.find((candidate) => candidate.id === id);
    const own = incidents.filter(({ service }) => service === id);
    const counts = Array.from({ length: HISTORY_DAYS }, (_, index) =>
      checks.get(`${id} ${first + index * DAY}`),
    );
    // Without a good reading there is no evidence yet that the service works.
    const unknown =
      row === undefined ||
      now - row.checked_at > STALE_AFTER ||
      (row.state === "ok" && !/^[12]*0/.test(row.recent));
    const days = counts.map((counted, index): HistoryDay => {
      if (!counted) return { state: "unknown" };
      const day = first + index * DAY;
      const touching = own.filter(
        ({ startedAt, endedAt }) => startedAt < day + DAY && (endedAt ?? now) > day,
      );
      if (!touching.length) return { state: "ok" };

      // Count only the state shown on this bar, and only its part of this UTC day.
      const state = touching.some(({ kind }) => kind === "down") ? "down" : "slow";
      let durationMs = 0;
      for (const { kind, startedAt, endedAt } of touching) {
        if (kind !== state) continue;
        if (unknown && endedAt === null) return { state };
        durationMs += Math.min(endedAt ?? now, day + DAY) - Math.max(startedAt, day);
      }
      return { state, durationMs };
    });
    return {
      id,
      state: unknown ? "unknown" : row.state,
      checkedAt: row?.checked_at ?? null,
      days,
      uptime: uptimeOf(counts),
      shortUptime: uptimeOf(counts.slice(-SHORT_HISTORY_DAYS)),
    };
  });
  return {
    services,
    open: incidents.filter(({ endedAt }) => endedAt === null),
    past: incidents.filter(({ endedAt }) => endedAt !== null),
  };
}
