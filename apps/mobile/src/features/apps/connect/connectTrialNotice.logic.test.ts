/**
 * [INPUT]: Plan answers written by hand, fixed times in the test runner's time zone, and a relay port the test answers.
 * [OUTPUT]: Proof of which day the trial line names, when it is absent, and when the plan is read.
 * [POS]: Unit test of connectTrialNotice.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientPlanResponse } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  createConnectPlanReader,
  resolveTrialEnding,
  type ConnectPlanReading,
} from "./connectTrialNotice.logic";

type BilledPlan = ConnectPlanReading["plan"];

const ACCOUNT = "account-1";
// Local times, so the calendar days are the same in every time zone the tests run in.
const local = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

function plan(overrides: Partial<BilledPlan> = {}): BilledPlan {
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
  } as BilledPlan;
}

function ending(input: {
  readonly plan?: BilledPlan | null;
  readonly now: number;
  readonly accountId?: string | null;
  readonly dismissed?: ReadonlyArray<string>;
}) {
  return resolveTrialEnding({
    reading: input.plan === null ? null : { accountId: ACCOUNT, plan: input.plan ?? plan() },
    accountId: input.accountId === undefined ? ACCOUNT : input.accountId,
    dismissedAccountIds: input.dismissed ?? [],
    now: input.now,
  });
}

describe("resolveTrialEnding", () => {
  it("names the calendar day the trial ends on, from two days before", () => {
    // The trial ends on the 24th at 09:00.
    expect(ending({ now: local(21, 23) })).toBeNull();
    expect(ending({ now: local(22, 0) })).toBe("in-two-days");
    expect(ending({ now: local(22, 23) })).toBe("in-two-days");
    // One hour before midnight the end is still "tomorrow", not "in 2 days".
    expect(ending({ now: local(23, 23) })).toBe("tomorrow");
    expect(ending({ now: local(24, 0) })).toBe("today");
    expect(ending({ now: local(24, 8) })).toBe("today");
    // An answer that was read before the end still says "trial" after it.
    expect(ending({ now: local(24, 9) })).toBeNull();
  });

  it("shows nothing for an account that is not on a trial, dismissed the line, or is not the reader", () => {
    const now = local(23, 12);
    expect(ending({ now })).toBe("tomorrow");
    expect(ending({ now, plan: null })).toBeNull();
    expect(ending({ now, plan: plan({ status: "paid" }) })).toBeNull();
    expect(ending({ now, plan: plan({ status: "expired" }) })).toBeNull();
    expect(ending({ now, plan: plan({ trialEndsAt: null }) })).toBeNull();
    expect(ending({ now, dismissed: [ACCOUNT] })).toBeNull();
    expect(ending({ now, dismissed: ["account-2"] })).toBe("tomorrow");
    expect(ending({ now, accountId: "account-2" })).toBeNull();
    expect(ending({ now, accountId: null })).toBeNull();
  });
});

describe("createConnectPlanReader", () => {
  function makeReader(answers: Array<RelayClientPlanResponse | null | Error>) {
    const state = {
      accountId: ACCOUNT as string | null,
      reads: 0,
      published: [] as Array<ConnectPlanReading | null>,
    };
    const read = createConnectPlanReader({
      accountId: () => state.accountId,
      readPlan: async () => {
        const answer = answers[state.reads];
        state.reads += 1;
        if (answer instanceof Error) throw answer;
        return answer ?? null;
      },
      publish: (reading) => {
        state.published.push(reading);
      },
    });
    return { state, read };
  }

  it("asks the relay nothing more once it answered that it does not bill", async () => {
    const { state, read } = makeReader([{ billing: "off" }, plan()]);
    await read();
    await read();
    await read();
    expect(state.reads).toBe(1);
    expect(state.published).toEqual([null]);
  });

  it("publishes each answer of a relay that bills, and shows nothing for a read that fails", async () => {
    const trial = plan();
    const paid = plan({ status: "paid" });
    const { state, read } = makeReader([new Error("no network"), null, trial, paid]);
    await read();
    await read();
    expect(state.published).toEqual([]);
    await read();
    await read();
    expect(state.reads).toBe(4);
    expect(state.published).toEqual([
      { accountId: ACCOUNT, plan: trial },
      { accountId: ACCOUNT, plan: paid },
    ]);
  });

  it("does not ask while signed out, and drops an answer for an account that signed out", async () => {
    const state = { accountId: null as string | null, reads: 0 };
    const published: Array<ConnectPlanReading | null> = [];
    let answer: (plan: RelayClientPlanResponse) => void = () => undefined;
    const read = createConnectPlanReader({
      accountId: () => state.accountId,
      readPlan: () => {
        state.reads += 1;
        return new Promise((resolve) => {
          answer = resolve;
        });
      },
      publish: (reading) => {
        published.push(reading);
      },
    });

    await read();
    expect(state.reads).toBe(0);

    state.accountId = ACCOUNT;
    const pending = read();
    // A second opening while the first read is on its way asks nothing.
    await read();
    expect(state.reads).toBe(1);

    state.accountId = "account-2";
    answer(plan());
    await pending;
    expect(published).toEqual([]);
  });
});
