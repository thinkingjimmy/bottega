/**
 * [INPUT]: The interruptions that the owner has not heard of.
 * [OUTPUT]: Two mails for each: when a service is down, and when it is back.
 * [POS]: The only alarm of the services. The mails are in Chinese, the language of the owner.
 * [PROTOCOL]: Update this header when making changes.
 */
import { type Context, errorText, log, MINUTE, type OwnerMail, type ServiceId } from "./env.ts";

const PAGE = "https://status.getbottega.app/zh-CN/";
const NAMES: Record<ServiceId, string> = {
  remote: "远程控制",
  login: "登录",
  billing: "购买和续费",
};
const DOWN: Record<ServiceId, string> = {
  remote: "远程控制连不上了",
  login: "登录用不了了",
  billing: "购买和续费用不了了",
};
const HINT: Record<ServiceId, string> = {
  remote: "先看 Cloudflare 和 PlanetScale 有没有出问题，再看中继最近一次部署。",
  login: "登录由 Clerk 提供。先看 https://status.clerk.com",
  billing: "先看订阅服务的日志和最近一次部署。",
};

interface IncidentRow {
  readonly id: number;
  readonly service: ServiceId;
  readonly reason: string;
  readonly started_at: number;
  readonly ended_at: number | null;
}

/** Sends what is due. A mail that fails stays due and leaves with a later minute. */
export async function mailOwner(c: Context): Promise<void> {
  const { DB: db, OWNER_TIME_ZONE: timeZone } = c.env;
  const clock = (at: number) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(at);
  const { results } = await db
    .prepare(
      `SELECT id, service, reason, started_at, ended_at FROM incidents WHERE kind = 'down'
       AND ((ended_at IS NULL AND told_start IS NULL) OR (ended_at IS NOT NULL AND told_end IS NULL)) ORDER BY id`,
    )
    .all<IncidentRow>();
  for (const row of results) {
    const started = clock(row.started_at);
    const mail: OwnerMail =
      row.ended_at === null
        ? {
            subject: DOWN[row.service],
            text: `从 ${started} 开始，连续几次检查都失败。\n原因：${row.reason}。\n\n${HINT[row.service]}\n\n状态页：${PAGE}\n`,
          }
        : {
            subject: `${NAMES[row.service]}恢复了`,
            text: `这次中断了 ${Math.round((row.ended_at - row.started_at) / MINUTE)} 分钟，从 ${started} 到 ${clock(row.ended_at)}。\n原因：${row.reason}。\n\n状态页：${PAGE}\n`,
          };
    const column = row.ended_at === null ? "told_start" : "told_end";
    // One mail that fails must not hold back the next one.
    try {
      await c.sendMail(mail);
      await db
        .prepare(`UPDATE incidents SET ${column} = ? WHERE id = ?`)
        .bind(c.now(), row.id)
        .run();
    } catch (error) {
      log("mail.failed", { incident: row.id, error: errorText(error) });
    }
  }
}
