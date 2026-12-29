/**
 * [INPUT]: A clock, services and mail under control of the test, over the real SQL.
 * [OUTPUT]: Coverage for the alarms, the page and its languages.
 * [POS]: Runs the real handlers in Node. It replaces only the network, the clock and the mail.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/node-builtin-import -- The status page is a small Worker without Effect, so that it stays up on its own.
import * as NodeFS from "node:fs";
import * as NodeSqlite from "node:sqlite";

import { beforeEach, expect, it } from "vite-plus/test";

import { DAY, type Env, MINUTE, type OwnerMail } from "./env.ts";
import { readStatus } from "./history.ts";
import { createWorker } from "./worker.ts";

const SCHEMA = NodeFS.readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8");

/** The part of D1 that the status page uses, over SQLite in memory. A batch is one transaction. */
function openDatabase(): D1Database {
  const db = new NodeSqlite.DatabaseSync(":memory:");
  db.exec(SCHEMA);
  const prepare = (sql: string, values: NodeSqlite.SQLInputValue[] = []) => {
    const statement = db.prepare(sql);
    const all = () => {
      if (statement.columns().length > 0)
        return { results: statement.all(...values), meta: { changes: 0 } };
      return { results: [], meta: { changes: Number(statement.run(...values).changes) } };
    };
    return {
      bind: (...next: NodeSqlite.SQLInputValue[]) => prepare(sql, next),
      all: async () => all(),
      run: async () => all(),
      first: async () => statement.get(...values) ?? null,
      now: all,
    };
  };
  return {
    prepare,
    batch: async (statements: ReturnType<typeof prepare>[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.now());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

let env: Env;
beforeEach(() => {
  env = {
    DB: openDatabase(),
    REMOTE_URL: "https://relay.test/health",
    LOGIN_URL: "https://login.test/health",
    BILLING_URL: "https://billing.test/health",
    MAIL_FROM: "status@sender.test",
    OWNER_TIME_ZONE: "Asia/Shanghai",
  };
});

const T0 = Date.UTC(2026, 11, 28, 13, 0);

/** The services as they answer: a status, how long they take, or no answer at all. */
class World {
  now = T0;
  mails: OwnerMail[] = [];
  mailFails = false;
  answers: Record<string, { status?: number; ms?: number; fails?: "timeout" | "refused" }> = {};

  readonly #worker = createWorker(() => ({
    now: () => this.now,
    probe: async (url) => {
      const { status = 200, ms = 0, fails } = this.answers[new URL(url).hostname] ?? {};
      if (fails)
        throw Object.assign(new Error(fails), {
          name: fails === "timeout" ? "TimeoutError" : "TypeError",
        });
      return { status, ms };
    },
    sendMail: async (mail) => {
      if (this.mailFails) throw new Error("mail is down");
      this.mails.push(mail);
    },
  }));

  /** Runs the checks of this many minutes, one after the other. */
  async minutes(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      this.now += MINUTE;
      await this.run();
    }
  }

  /** One delivery of the cron, for the minute it is. */
  run = (use: Env = env): Promise<void> =>
    this.#worker.scheduled({ scheduledTime: this.now } as ScheduledController, use);

  async page(path = "/en/", headers: Record<string, string> = {}, use: Env = env): Promise<string> {
    return (
      await this.#worker.fetch(new Request(`https://status.test${path}`, { headers }), use)
    ).text();
  }

  async json(): Promise<
    Record<string, { state: string; since: string | null; checkedAt: string | null }>
  > {
    const { services } = JSON.parse(await this.page("/status.json")) as {
      services: { id: string; state: string; since: string | null; checkedAt: string | null }[];
    };
    return Object.fromEntries(services.map(({ id, ...rest }) => [id, rest]));
  }
}

it("announces an interruption after three failed minutes and its end after five good ones, one mail each", async () => {
  const world = new World();
  await world.minutes(5);
  expect(await world.page()).toContain("All services are working");

  world.answers["relay.test"] = { status: 503 };
  await world.minutes(2);
  expect((await world.json())["remote"]?.state).toBe("ok");
  expect(world.mails).toEqual([]);

  await world.minutes(1);
  const startedAt = new Date(T0 + 6 * MINUTE).toISOString();
  expect((await world.json())["remote"]).toMatchObject({ state: "down", since: startedAt });
  expect((await world.json())["login"]?.state).toBe("ok");
  const page = await world.page();
  expect(page).toContain("Remote control is down");
  expect(page).toContain("We have been alerted.");
  expect(page).toContain("Bottega still works on the computer itself.");
  await world.minutes(10);
  expect(world.mails.map(({ subject }) => subject)).toEqual(["远程控制连不上了"]);
  expect(world.mails[0]?.text).toContain("从 12/28 21:06 开始");
  expect(world.mails[0]?.text).toContain("返回了错误 503");

  world.answers = {};
  await world.minutes(4);
  expect((await world.json())["remote"]?.state).toBe("down");
  await world.minutes(1);
  expect((await world.json())["remote"]).toMatchObject({ state: "ok", since: null });
  expect(world.mails).toHaveLength(2);
  expect(world.mails[1]).toMatchObject({ subject: "远程控制恢复了" });
  expect(world.mails[1]?.text).toContain("中断了 13 分钟");
  const after = await world.page();
  expect(after).toContain("All services are working");
  expect(after).toContain("Remote control was down");
  expect(after).toContain("for 13 min");
  // 23 minutes were checked, 13 of them down.
  expect(after).toContain("43.47% uptime");
});

it("ignores single bad minutes, and a minute that is delivered twice", async () => {
  const world = new World();
  await world.minutes(5);
  for (let i = 0; i < 4; i++) {
    world.answers["relay.test"] = { fails: "refused" };
    await world.minutes(2);
    world.answers = {};
    await world.minutes(1);
  }
  world.answers["relay.test"] = { fails: "refused" };
  await world.minutes(1);
  await world.run();
  await Promise.all([world.run(), world.run()]);
  expect((await world.json())["remote"]?.state).toBe("ok");
  expect(world.mails).toEqual([]);
});

it("counts an answer that is too slow to use as down, and a slow one only as slow", async () => {
  const world = new World();
  world.answers["login.test"] = { ms: 2_500 };
  await world.minutes(3);
  expect((await world.json())["login"]?.state).toBe("slow");
  expect(await world.page()).toContain("Sign-in is slow");
  expect(world.mails).toEqual([]);

  world.answers["login.test"] = { ms: 5_000 };
  await world.minutes(3);
  expect((await world.json())["login"]).toMatchObject({
    state: "down",
    since: new Date(T0 + 4 * MINUTE).toISOString(),
  });
  expect(world.mails[0]?.text).toContain("慢到用不了");
});

it("sends a mail that failed with the next minute, and only the last one when it is over by then", async () => {
  const world = new World();
  world.answers["billing.test"] = { fails: "timeout" };
  world.mailFails = true;
  await world.minutes(4);
  expect(await world.page()).not.toContain("We have been alerted.");
  world.mailFails = false;
  await world.minutes(1);
  expect(world.mails.map(({ subject }) => subject)).toEqual(["购买和续费用不了了"]);

  world.mailFails = true;
  world.answers = { "login.test": { fails: "timeout" } };
  await world.minutes(5);
  world.answers = {};
  await world.minutes(5);
  world.mailFails = false;
  await world.minutes(1);
  expect(world.mails.slice(1).map(({ subject }) => subject)).toEqual([
    "购买和续费恢复了",
    "登录恢复了",
  ]);
});

it("does not claim that all is well without fresh checks or without its data", async () => {
  const world = new World();
  expect(await world.page()).toContain("We can’t confirm the status right now");
  await world.minutes(1);
  world.now += 4 * MINUTE;
  expect(await world.page()).toContain("We can’t confirm the status right now");
  const broken = {
    ...env,
    DB: {
      batch: () => Promise.reject(new Error("no database")),
      prepare: () => ({ bind: () => null }),
    },
  } as unknown as Env;
  expect(await world.page("/en/", {}, broken)).toContain("We can’t confirm the status right now");
});

it("answers in the language of the browser or of the address, and leads back to the same one", async () => {
  const world = new World();
  await world.minutes(1);
  const languageOf = (page: string) => [
    /<html lang="([^"]+)"/.exec(page)?.[1],
    /href="https:\/\/www\.getbottega\.app(\/[^"]*)"/.exec(page)?.[1],
  ];
  const cases = [
    ["zh-CN,zh;q=0.9,en;q=0.8", "zh-CN", "/zh-CN/"],
    ["de,fr;q=0.5", "fr", "/fr/"],
    ["es-MX", "es", "/es/"],
    ["de", "en", "/"],
  ] as const;
  for (const [accepted, language, back] of cases) {
    const page = await world.page("/", { "accept-language": accepted });
    expect(languageOf(page)).toEqual([language, back]);
  }
  expect(languageOf(await world.page("/ja/", { "accept-language": "zh-CN" }))).toEqual([
    "ja",
    "/ja/",
  ]);
});

it("hides the purchases while they have no address, and colors only the days with an interruption", async () => {
  const world = new World();
  world.answers["relay.test"] = { fails: "refused" };
  await world.minutes(3);
  world.answers = {};
  await world.minutes(5);
  world.now += DAY;
  await world.minutes(1);
  const page = await world.page("/en/", {}, { ...env, BILLING_URL: "" });
  expect(page).not.toContain("Purchases");
  const remote = /<div class="bars"[^>]*>(.*?)<\/div>/.exec(page)?.[1] ?? "";
  expect(remote.match(/<i class="unknown">/g)).toHaveLength(88);
  expect(remote).toMatch(/<i class="down" data-duration="3 min"><\/i><i class="ok"><\/i>$/);

  // The outage leaves the 45-day chart before it leaves the 90-day chart.
  world.now += 44 * DAY;
  const { services } = await readStatus(env, world.now);
  expect(services.find(({ id }) => id === "remote")).toMatchObject({
    uptime: 66.66,
    shortUptime: 100,
  });
});

it("sends one mail when the cron is delivered twice at once", async () => {
  const world = new World();
  world.answers["relay.test"] = { status: 500 };
  await world.minutes(2);
  world.now += MINUTE;
  await Promise.all([world.run(), world.run()]);
  expect(world.mails).toHaveLength(1);
});

it("announces a second interruption after a slow time, and does not count the slow minutes as down", async () => {
  const world = new World();
  await world.minutes(5);
  const answer = async (minutes: number, reply: { status?: number; ms?: number }) => {
    world.answers["relay.test"] = reply;
    await world.minutes(minutes);
  };
  await answer(3, { status: 500 });
  await answer(5, { ms: 2_500 });
  expect((await world.json())["remote"]?.state).toBe("slow");
  await answer(3, { status: 500 });
  await answer(4, {});
  expect((await world.json())["remote"]?.state).toBe("down");
  await answer(1, {});
  expect(world.mails.map(({ subject }) => subject)).toEqual([
    "远程控制连不上了",
    "远程控制恢复了",
    "远程控制连不上了",
    "远程控制恢复了",
  ]);
  // 21 checks, 6 of them failed.
  expect(await world.page()).toContain("71.42% uptime");
  const { services } = await readStatus(env, world.now);
  expect(services.find(({ id }) => id === "remote")?.days.at(-1)).toEqual({
    state: "down",
    durationMs: 6 * MINUTE,
  });
});

it("still decides when every third minute is missed", async () => {
  const world = new World();
  const gappy = async (rounds: number) => {
    for (let i = 0; i < rounds; i++) {
      await world.minutes(2);
      world.now += MINUTE;
    }
  };
  await gappy(3);
  world.answers["relay.test"] = { status: 500 };
  await gappy(2);
  expect((await world.json())["remote"]?.state).toBe("down");
  world.answers = {};
  await gappy(3);
  expect((await world.json())["remote"]?.state).toBe("ok");
  expect(world.mails).toHaveLength(2);
});

it("does not call a service working before one check succeeded", async () => {
  const world = new World();
  world.answers["relay.test"] = { status: 500 };
  await world.minutes(2);
  expect((await world.json())["remote"]?.state).toBe("unknown");
  expect(await world.page()).toContain("We can’t confirm the status right now");
});

it("mails about one service when another cannot be recorded", async () => {
  const world = new World();
  world.answers["relay.test"] = { status: 500 };
  // Sign-in readings never reach the database.
  const prepare = (sql: string) => {
    const statement = env.DB.prepare(sql);
    const bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      if (values[0] === "login") throw new Error("no write");
      return bind(...values);
    };
    return statement;
  };
  const broken = { ...env, DB: { prepare, batch: env.DB.batch.bind(env.DB) } } as unknown as Env;
  for (let i = 0; i < 3; i++) {
    world.now += MINUTE;
    await world.run(broken);
  }
  expect(world.mails.map(({ subject }) => subject)).toEqual(["远程控制连不上了"]);
});

it("does not promise connected computers anything while remote control is down too", async () => {
  const world = new World();
  world.answers = { "relay.test": { status: 500 }, "login.test": { status: 500 } };
  await world.minutes(3);
  const page = await world.page();
  expect(page).toContain("You can’t sign in right now. Don’t sign out.");
  expect(page).not.toContain("Computers that are already connected");
});

it("dates an interruption by its readings when minutes are missed", async () => {
  const world = new World();
  await world.minutes(1);
  world.answers["relay.test"] = { status: 500 };
  const first = world.now + MINUTE;
  for (let i = 0; i < 3; i++) {
    await world.minutes(1);
    world.now += MINUTE;
  }
  expect((await world.json())["remote"]?.since).toBe(new Date(first).toISOString());
  world.answers = {};
  const back = world.now + MINUTE;
  for (let i = 0; i < 5; i++) {
    await world.minutes(1);
    world.now += MINUTE;
  }
  expect(world.mails[1]?.text).toContain(`中断了 ${(back - first) / MINUTE} 分钟`);
});

it("counts each failure for the day on which it was read", async () => {
  const world = new World();
  world.now = Date.UTC(2026, 11, 28, 23, 56);
  await world.minutes(1);
  world.answers["relay.test"] = { status: 500 };
  await world.minutes(3);
  const { results } = await env.DB.prepare(
    "SELECT checks, failed FROM days WHERE service = 'remote' ORDER BY day",
  ).all();
  expect(results).toEqual([
    { checks: 3, failed: 2 },
    { checks: 1, failed: 1 },
  ]);

  world.answers = {};
  await world.minutes(5);
  const { services } = await readStatus(env, world.now);
  expect(services.find(({ id }) => id === "remote")?.days.slice(-2)).toEqual([
    { state: "down", durationMs: 2 * MINUTE },
    { state: "down", durationMs: MINUTE },
  ]);
});
