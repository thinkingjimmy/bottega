/**
 * [INPUT]: The clock, the probe and the mail of a caller, and the D1 database of the status page.
 * [OUTPUT]: The page, status.json, and the check of every minute.
 * [POS]: Request and cron handlers of the status page, shared by the entry point and the tests.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/crypto-random-uuid -- The status page is a small Worker without Effect, so that it stays up on its own.
import { oncePerMinute, runChecks } from "./checks.ts";
import { type Context, type Env, errorText, log } from "./env.ts";
import { readStatus, type Status } from "./history.ts";
import { mailOwner } from "./mail.ts";
import { renderPage } from "./page.ts";
import { localeOfPath, preferredLocale } from "./text.ts";

export type Services = Omit<Context, "env">;

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());

/** For the apps and for the billing service, which looks whether the checks still run. */
const statusJson = ({ services, open }: Status) => ({
  services: services.map(({ id, state, checkedAt }) => ({
    id,
    state,
    since: iso(open.find(({ service }) => service === id)?.startedAt ?? null),
    checkedAt: iso(checkedAt),
  })),
});

export function createWorker(services: (env: Env) => Services) {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const c: Context = { ...services(env), env };
      const { pathname } = new URL(request.url);
      const locale =
        pathname === "/"
          ? preferredLocale(request.headers.get("accept-language"))
          : localeOfPath(pathname);
      if (locale === null && pathname !== "/status.json")
        return new Response("Not found\n", { status: 404 });
      const now = c.now();
      // Without its own data the page must say so, and not that all is well.
      const status = await readStatus(env, now).catch((error: unknown) => {
        log("status.failed", { error: errorText(error) });
        return null;
      });
      if (locale === null) {
        const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };
        return status === null
          ? Response.json({ error: "unavailable" }, { status: 503, headers })
          : Response.json(statusJson(status), { headers });
      }
      const nonce = crypto.randomUUID();
      return new Response(renderPage(status, locale, now, nonce), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy": `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
          "x-content-type-options": "nosniff",
          "referrer-policy": "strict-origin",
        },
      });
    },

    async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
      const c: Context = { ...services(env), env };
      await oncePerMinute(c, async (minute) => {
        await runChecks(c, minute);
        await mailOwner(c);
      });
    },
  };
}
