/**
 * [INPUT]: The relay's answer about an account's plan, the time, the account that is signed in, and the saved dismissals.
 * [OUTPUT]: resolveTrialEnding (the day a trial ends, when that is today, tomorrow or in two days), createConnectPlanReader (reads the plan for each account on its own; a read without an answer clears what was known; after the relay answers that it does not bill, it asks nothing more until the app starts again), and parseDismissedTrialNoticeAccounts for the saved preference.
 * [POS]: Pure rule of the one line the phone shows about a plan. The phone sells nothing: the line has no price, no button and no link.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientPlanResponse } from "@t3tools/contracts/bottega";

/** The relay's answer for one account, while the relay bills. */
export type ConnectPlan = Extract<RelayClientPlanResponse, { readonly billing: "on" }>;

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
  /** The latest answer for the account that is signed in. Null: none, or the last read gave none. */
  readonly plan: ConnectPlan | null;
  readonly dismissed: boolean;
  readonly now: number;
}): TrialEnding | null {
  const { plan, now } = input;
  if (plan === null || input.dismissed) return null;
  if (plan.status !== "trial" || plan.trialEndsAt === null) return null;
  const endsAt = Date.parse(plan.trialEndsAt);
  if (Number.isNaN(endsAt) || endsAt <= now) return null;
  // Rounded: a day with a clock change is 23 or 25 hours long.
  const daysLeft = Math.round((startOfLocalDay(endsAt) - startOfLocalDay(now)) / DAY_MS);
  return TRIAL_ENDINGS[daysLeft] ?? null;
}

export interface ConnectPlanReaderPorts {
  /** The account that is signed in now, or null. */
  readonly accountId: () => string | null;
  /** Asks the relay for that account. Null, or a rejection, when it gave no answer. */
  readonly readPlan: (accountId: string) => Promise<RelayClientPlanResponse | null>;
  /** Receives the account's plan. Null: the read gave no answer, so nothing is known now. */
  readonly publish: (accountId: string, plan: ConnectPlan | null) => void;
  /** The relay does not bill: nothing is known about any account. */
  readonly forgetAll: () => void;
}

/**
 * Returns `read`. A caller decides when to read: the Connect screen does when it opens and
 * when the app returns to the foreground. Each account has its own read and its own answer.
 * A read without an answer clears the account's answer: a line from an older reading could
 * be wrong by now. "The relay does not bill" is final until the app starts again.
 */
export function createConnectPlanReader(ports: ConnectPlanReaderPorts): () => Promise<void> {
  let billingOff = false;
  const reading = new Set<string>();
  return async () => {
    const accountId = ports.accountId();
    if (billingOff || accountId === null || reading.has(accountId)) return;
    reading.add(accountId);
    let plan: RelayClientPlanResponse | null = null;
    try {
      plan = await ports.readPlan(accountId);
    } catch {
      // No answer.
    } finally {
      reading.delete(accountId);
    }
    // Another account's read learned meanwhile that the relay does not bill.
    if (billingOff) return;
    if (plan?.billing === "off") {
      billingOff = true;
      ports.forgetAll();
      return;
    }
    ports.publish(accountId, plan);
  };
}

/** The accounts that dismissed the line, from the saved preferences. Undefined when none is saved. */
export function parseDismissedTrialNoticeAccounts(
  value: unknown,
): ReadonlyArray<string> | undefined {
  return Array.isArray(value)
    ? value.filter((account): account is string => typeof account === "string")
    : undefined;
}
