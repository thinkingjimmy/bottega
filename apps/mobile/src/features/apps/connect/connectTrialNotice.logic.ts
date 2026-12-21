/**
 * [INPUT]: The relay's answer about the account's plan, the time, the account that is signed in, and the accounts that dismissed the line.
 * [OUTPUT]: resolveTrialEnding (the day a trial ends, when that is today, tomorrow or in two days) and createConnectPlanReader (reads the plan; after the relay answers that it does not bill, it asks nothing more until the app starts again).
 * [POS]: Pure rule of the one line the phone shows about a plan. The phone sells nothing: the line has no price, no button and no link.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientPlanResponse } from "@t3tools/contracts";

/** The relay's answer for one account, while the relay bills. */
export interface ConnectPlanReading {
  readonly accountId: string;
  readonly plan: Extract<RelayClientPlanResponse, { readonly billing: "on" }>;
}

export type TrialEnding = "today" | "tomorrow" | "in-two-days";

const TRIAL_ENDINGS: ReadonlyArray<TrialEnding> = ["today", "tomorrow", "in-two-days"];
const DAY_MS = 24 * 60 * 60_000;

function startOfLocalDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * The day the account's trial ends, counted as a calendar does in the phone's time zone, so
 * "tomorrow" is the next date. Null for every other account: one with no reading, one that
 * dismissed the line, one that is not on a trial, a trial with more than two days left, and
 * a trial whose end has passed.
 */
export function resolveTrialEnding(input: {
  readonly reading: ConnectPlanReading | null;
  readonly accountId: string | null;
  readonly dismissedAccountIds: ReadonlyArray<string>;
  readonly now: number;
}): TrialEnding | null {
  const { reading, accountId, now } = input;
  if (reading === null || accountId === null || reading.accountId !== accountId) return null;
  if (input.dismissedAccountIds.includes(accountId)) return null;
  if (reading.plan.status !== "trial" || reading.plan.trialEndsAt === null) return null;
  const endsAt = Date.parse(reading.plan.trialEndsAt);
  if (Number.isNaN(endsAt) || endsAt <= now) return null;
  // Rounded: a day with a clock change is 23 or 25 hours long.
  const daysLeft = Math.round((startOfLocalDay(endsAt) - startOfLocalDay(now)) / DAY_MS);
  return TRIAL_ENDINGS[daysLeft] ?? null;
}

export interface ConnectPlanReaderPorts {
  /** The account that is signed in now, or null. */
  readonly accountId: () => string | null;
  /** Asks the relay. Null, or a rejection, when it gave no answer. */
  readonly readPlan: () => Promise<RelayClientPlanResponse | null>;
  /** Receives the answer for the account that is signed in. Null: the relay does not bill. */
  readonly publish: (reading: ConnectPlanReading | null) => void;
}

/**
 * Returns `read`. A caller decides when to read: the Connect screen does when it opens and
 * when the app returns to the foreground. "The relay does not bill" is the relay's own
 * configuration, so it is final until the app starts again. A read that fails shows nothing
 * and leaves the next read free: the line is an extra, never an error.
 */
export function createConnectPlanReader(ports: ConnectPlanReaderPorts): () => Promise<void> {
  let billingOff = false;
  let reading = false;
  return async () => {
    const accountId = ports.accountId();
    if (billingOff || reading || accountId === null) return;
    reading = true;
    try {
      const plan = await ports.readPlan();
      if (plan === null) return;
      if (plan.billing === "off") {
        billingOff = true;
        ports.publish(null);
        return;
      }
      // An answer for an account that signed out meanwhile is not this account's.
      if (ports.accountId() === accountId) ports.publish({ accountId, plan });
    } catch {
      // No answer: nothing to show.
    } finally {
      reading = false;
    }
  };
}
