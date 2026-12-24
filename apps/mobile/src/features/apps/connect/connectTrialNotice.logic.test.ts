/**
 * [INPUT]: Plan answers written by hand, fixed times in the test runner's time zone, and a relay port the test answers.
 * [OUTPUT]: Proof of which day the trial line names, when it is absent, and how the plan is read for each account.
 * [POS]: Unit test of connectTrialNotice.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientPlanResponse } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  createConnectPlanReader,
  parseDismissedTrialNoticeAccounts,
  resolveTrialEnding,
  type ConnectPlan,
} from "./connectTrialNotice.logic";

// Local times, so the calendar days are the same in every time zone the tests run in.
const local = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

function plan(overrides: Partial<ConnectPlan> = {}): ConnectPlan {
  return {
    billing: "on",
    status: "trial",
    plan: null,
    limit: 3,
    trialEndsAt: new Date(local(24, 9)).toISOString(),
    validUntil: null,
    expiredAt: null,
    version: 1,
    computersOn: [],
    offers: [],
    ...overrides,
  } as ConnectPlan;
}

describe("resolveTrialEnding", () => {
  const ending = (now: number, input: { plan?: ConnectPlan | null; dismissed?: boolean } = {}) =>
    resolveTrialEnding({
      plan: input.plan === undefined ? plan() : input.plan,
      dismissed: input.dismissed ?? false,
      now,
    });

  it("names the calendar day the trial ends on, from two days before", () => {
    // The trial ends on the 24th at 09:00.
    expect(ending(local(21, 23))).toBeNull();
    expect(ending(local(22, 0))).toBe("in-two-days");
    expect(ending(local(22, 23))).toBe("in-two-days");
    // One hour before midnight the end is still "tomorrow", not "in 2 days".
    expect(ending(local(23, 23))).toBe("tomorrow");
    expect(ending(local(24, 0))).toBe("today");
    expect(ending(local(24, 8))).toBe("today");
    // An answer that was read before the end still says "trial" after it.
    expect(ending(local(24, 9))).toBeNull();
  });

  it("shows nothing without a reading, off a trial, or after a dismissal", () => {
    const now = local(23, 12);
    expect(ending(now)).toBe("tomorrow");
    expect(ending(now, { plan: null })).toBeNull();
    expect(ending(now, { plan: plan({ status: "paid" }) })).toBeNull();
    expect(ending(now, { plan: plan({ status: "expired" }) })).toBeNull();
    expect(ending(now, { plan: plan({ trialEndsAt: null }) })).toBeNull();
    expect(ending(now, { dismissed: true })).toBeNull();
  });
});

describe("createConnectPlanReader", () => {
  /** A reader whose relay answers when the test says so, one pending read at a time per account. */
  function makeReader() {
    const state = {
      accountId: "account-a" as string | null,
      reads: [] as Array<string>,
      plans: new Map<string, ConnectPlan>(),
    };
    const pending = new Map<
      string,
      { readonly answer: (plan: RelayClientPlanResponse | null) => void; readonly fail: () => void }
    >();
    const read = createConnectPlanReader({
      accountId: () => state.accountId,
      readPlan: (accountId) => {
        state.reads.push(accountId);
        return new Promise((resolve, reject) => {
          pending.set(accountId, { answer: resolve, fail: () => reject(new Error("no network")) });
        });
      },
      publish: (accountId, answer) => {
        if (answer === null) state.plans.delete(accountId);
        else state.plans.set(accountId, answer);
      },
      forgetAll: () => state.plans.clear(),
    });
    return { state, read, relay: (accountId: string) => pending.get(accountId)! };
  }

  it("clears the account's reading when a later read fails or gives no answer", async () => {
    const { state, read, relay } = makeReader();
    const trial = plan();

    let reading = read();
    relay("account-a").answer(trial);
    await reading;
    expect(state.plans.get("account-a")).toBe(trial);

    reading = read();
    relay("account-a").answer(null);
    await reading;
    expect(state.plans.has("account-a")).toBe(false);

    reading = read();
    relay("account-a").answer(trial);
    await reading;
    reading = read();
    relay("account-a").fail();
    await reading;
    expect(state.plans.has("account-a")).toBe(false);
    expect(state.reads).toHaveLength(4);
  });

  it("reads for a second account while the first account's read is still on its way", async () => {
    const { state, read, relay } = makeReader();
    const first = read();
    // A second opening for the same account asks nothing more.
    await read();
    expect(state.reads).toEqual(["account-a"]);

    state.accountId = "account-b";
    const second = read();
    expect(state.reads).toEqual(["account-a", "account-b"]);

    const paid = plan({ status: "paid" });
    relay("account-b").answer(paid);
    await second;
    // The first account's late answer is kept for that account, not shown as the second's.
    const trial = plan();
    relay("account-a").answer(trial);
    await first;
    expect([...state.plans]).toEqual([
      ["account-b", paid],
      ["account-a", trial],
    ]);
  });

  it("asks the relay nothing more once it answered that it does not bill, and forgets what it knew", async () => {
    const { state, read, relay } = makeReader();
    let reading = read();
    relay("account-a").answer(plan());
    await reading;

    reading = read();
    relay("account-a").answer({ billing: "off" });
    await reading;
    expect(state.plans.size).toBe(0);

    await read();
    state.accountId = "account-b";
    await read();
    expect(state.reads).toHaveLength(2);
  });

  it("does not ask while signed out", async () => {
    const { state, read } = makeReader();
    state.accountId = null;
    await read();
    expect(state.reads).toEqual([]);
  });
});

it("reads the saved dismissals and drops what is not an account id", () => {
  expect(parseDismissedTrialNoticeAccounts(["account-a", 7, null, "account-b"])).toEqual([
    "account-a",
    "account-b",
  ]);
  expect(parseDismissedTrialNoticeAccounts(undefined)).toBeUndefined();
  expect(parseDismissedTrialNoticeAccounts("account-a")).toBeUndefined();
});
