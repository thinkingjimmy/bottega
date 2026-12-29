/**
 * [INPUT]: The bindings and variables of wrangler.jsonc.
 * [OUTPUT]: The types and small helpers that every file of the status page uses.
 * [POS]: Lowest layer of the status page.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-console -- The status page is a small Worker without Effect, so that it stays up on its own.
export interface Env {
  readonly DB: D1Database;
  readonly OWNER_MAIL?: SendEmail;
  readonly OWNER_EMAIL?: string;
  readonly MAIL_FROM: string;
  readonly OWNER_TIME_ZONE: string;
  readonly REMOTE_URL: string;
  readonly LOGIN_URL: string;
  readonly BILLING_URL: string;
}

export interface OwnerMail {
  readonly subject: string;
  readonly text: string;
}

/** One request or one cron run. What reaches outside is passed in, so the tests give fakes. */
export interface Context {
  readonly env: Env;
  readonly now: () => number;
  /** Asks a service once: its HTTP status and how long the whole answer took. */
  readonly probe: (url: string) => Promise<{ readonly status: number; readonly ms: number }>;
  readonly sendMail: (mail: OwnerMail) => Promise<void>;
}

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export type ServiceId = "remote" | "login" | "billing";
export type State = "ok" | "slow" | "down";

export const log = (event: string, fields: Record<string, unknown> = {}): void =>
  console.log(JSON.stringify({ event, ...fields }));

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
