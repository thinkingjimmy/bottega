/**
 * [INPUT]: One answer of each service every minute, and its last readings.
 * [OUTPUT]: The state of each service, its counts per day, and the interruption it belongs to.
 * [POS]: Decides what is an interruption. It takes three failures in a row, so one slow minute alarms nobody.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/global-fetch -- The status page is a small Worker without Effect, so that it stays up on its own.
import {
  type Context,
  DAY,
  type Env,
  errorText,
  log,
  MINUTE,
  type ServiceId,
  type State,
} from "./env.ts";

interface Target {
  readonly id: ServiceId;
  readonly url: string;
}

/**
 * From here an answer counts as failed. The relay's health check asks its database once and a
 * connection asks it more often, so at this speed connecting times out while /health still answers.
 */
const TOO_SLOW_MS = 4_000;
const SLOW_MS = 2_000;
const TIMEOUT_MS = 8_000;

/** In the order of the page. A service without an address is not checked and not shown. */
export const targetsOf = (env: Env): readonly Target[] =>
  (
    [
      { id: "remote", url: env.REMOTE_URL },
      { id: "login", url: env.LOGIN_URL },
      { id: "billing", url: env.BILLING_URL },
    ] as const
  ).filter(({ url }) => url !== "");

export async function probe(url: string): Promise<{ status: number; ms: number }> {
  const startedAt = Date.now();
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "user-agent": "bottega-status", "cache-control": "no-cache" },
  });
  await response.arrayBuffer();
  return { status: response.status, ms: Date.now() - startedAt };
}

interface Answer {
  readonly digit: "0" | "1" | "2";
  /** For the owner's mail. */
  readonly reason: string;
}

async function read(c: Context, target: Target): Promise<Answer> {
  try {
    const { status, ms } = await c.probe(target.url);
    if (status < 200 || status > 299) return { digit: "2", reason: `返回了错误 ${status}` };
    const seconds = (ms / 1_000).toFixed(1);
    if (ms >= TOO_SLOW_MS)
      return { digit: "2", reason: `有回应，但用了 ${seconds} 秒，慢到用不了` };
    return { digit: ms >= SLOW_MS ? "1" : "0", reason: `用了 ${seconds} 秒` };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { digit: "2", reason: timedOut ? `超过 ${TIMEOUT_MS / 1_000} 秒没有回应` : "连接失败" };
  }
}

/**
 * One bad minute is a blip: it takes three in a row to get worse. An interruption ends after five
 * minutes without a failure, and a slow time after five good ones.
 */
export function settle(before: State, recent: string): State {
  if (recent.endsWith("222")) return "down";
  if (before === "down" && !/^[01]{5}$/.test(recent)) return "down";
  if (recent === "00000") return "ok";
  return before !== "ok" || /[12]{3}$/.test(recent) ? "slow" : "ok";
}

interface ServiceRow {
  readonly checked_at: number;
  readonly recent: string;
  readonly state: State;
}

interface Reading {
  readonly digit: Answer["digit"];
  readonly at: number;
}

/** `recent` is the digits and then the times, as in `002:1,2,4`. Without times they are one minute apart. */
function readingsOf({ recent, checked_at }: ServiceRow): readonly Reading[] {
  const [digits = "", times = ""] = recent.split(":");
  const read = times === "" ? [] : times.split(",").map(Number);
  return Array.from(digits, (digit, index) => ({
    digit: digit as Reading["digit"],
    at: read[index] ?? checked_at - (digits.length - 1 - index) * MINUTE,
  }));
}

/** A cron run can be missed. Up to here the readings still count as one after the other. */
const LONGEST_GAP = 3 * MINUTE;
/** A slow time that turned into an interruption at once is no event of its own. */
const SHORTEST_SLOW = 3 * MINUTE;

async function record(
  db: D1Database,
  id: ServiceId,
  minute: number,
  { digit, reason }: Answer,
): Promise<void> {
  const row = await db
    .prepare("SELECT checked_at, recent, state FROM services WHERE id = ?")
    .bind(id)
    .first<ServiceRow>();
  const unbroken = row !== null && minute - row.checked_at <= LONGEST_GAP;
  const readings = [...(unbroken ? readingsOf(row) : []), { digit, at: minute }].slice(-5);
  const recent = readings.map((reading) => reading.digit).join("");
  const before = row?.state ?? "ok";
  const state = settle(before, recent);
  // The three failures that make an interruption count too, each for its own day.
  const failures = (
    state !== "down" ? [] : before === "down" ? readings.slice(-1) : readings.slice(-3)
  ).filter((reading) => reading.digit === "2");
  const statements = [
    db
      .prepare(
        "INSERT INTO services (id, checked_at, recent, state) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET checked_at = excluded.checked_at, recent = excluded.recent, state = excluded.state",
      )
      .bind(id, minute, `${recent}:${readings.map(({ at }) => at).join(",")}`, state),
    db
      .prepare(
        "INSERT INTO days (service, day, checks, failed) VALUES (?, ?, 1, 0) ON CONFLICT (service, day) DO UPDATE SET checks = checks + 1",
      )
      .bind(id, minute - (minute % DAY)),
    ...failures.map(({ at }) =>
      db
        .prepare("UPDATE days SET failed = failed + 1 WHERE service = ? AND day = ?")
        .bind(id, at - (at % DAY)),
    ),
  ];
  if (state !== before) {
    // The readings that decided it: the failures, or the bad minutes, or the five better ones.
    const deciding = state === "down" ? /2*$/ : before === "ok" ? /[12]*$/ : /[01]*$/;
    const turnedAt = readings.at(-(deciding.exec(recent)?.[0].length ?? 1))?.at ?? minute;
    statements.push(
      db
        .prepare(
          "UPDATE incidents SET ended_at = MAX(?, started_at) WHERE service = ? AND ended_at IS NULL",
        )
        .bind(turnedAt, id),
      db
        .prepare(
          "DELETE FROM incidents WHERE service = ? AND kind = 'slow' AND ended_at - started_at < ?",
        )
        .bind(id, SHORTEST_SLOW),
    );
    if (state !== "ok")
      statements.push(
        db
          .prepare("INSERT INTO incidents (service, kind, reason, started_at) VALUES (?, ?, ?, ?)")
          .bind(id, state, reason, turnedAt),
      );
  }
  await db.batch(statements);
}

/** One service that cannot be recorded must not keep the others, or the mails, from their turn. */
export async function runChecks(c: Context, minute: number): Promise<void> {
  await Promise.all(
    targetsOf(c.env).map(async (target) => {
      const answer = await read(c, target);
      await record(c.env.DB, target.id, minute, answer).catch((error: unknown) =>
        log("check.not_recorded", { service: target.id, error: errorText(error) }),
      );
    }),
  );
}

/** Longer than a run can take: the checks, the database and a few mails all have a limit. */
const LOCK_MS = 3 * MINUTE;

/**
 * Runs `work` for the minute it is now, unless another run has it: a cron run can be delivered
 * twice, late, or while the one before still works.
 */
export async function oncePerMinute(
  c: Context,
  work: (minute: number) => Promise<void>,
): Promise<void> {
  const now = c.now();
  const minute = now - (now % MINUTE);
  const { meta } = await c.env.DB.prepare(
    "UPDATE run_lock SET minute = ?1, until = ?2 WHERE minute < ?1 AND until <= ?3",
  )
    .bind(minute, now + LOCK_MS, now)
    .run();
  if (meta.changes === 0) return;
  try {
    await work(minute);
  } finally {
    await c.env.DB.prepare("UPDATE run_lock SET until = 0 WHERE minute = ?").bind(minute).run();
  }
}
