/**
 * [INPUT]: resolveUpgradeTurnOn with an intent and the readings around it.
 * [OUTPUT]: The matrix of turn-on, wait and drop: the upgrade turns this computer on once the account reads Pro, and every wrong sign — another account, another computer, an old intent, a computer already on, a controller, a renewal's version — keeps or drops it.
 * [POS]: Unit test of upgradeTurnOn.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ConnectPlan } from "@t3tools/client-runtime/bottega/connect-plan";
import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveUpgradeTurnOn, type UpgradeTurnOnIntent } from "./upgradeTurnOn.logic";

const NOW = Date.UTC(2026, 11, 20, 10);
const HERE = EnvironmentId.make("here");
const intent = (overrides: Partial<UpgradeTurnOnIntent> = {}): UpgradeTurnOnIntent => ({
  accountId: "account-1",
  environmentId: HERE as string,
  planVersion: 3,
  at: NOW - 5 * 60_000,
  ...overrides,
});
const proPlan = (version: number): ConnectPlan => ({
  billing: "on",
  status: "paid",
  plan: "pro",
  limit: 3,
  trialEndsAt: null,
  validUntil: "2027-12-20T10:00:00.000Z",
  expiredAt: null,
  version,
  computersOn: [],
  offers: [],
});
const reading = (overrides: Partial<Parameters<typeof resolveUpgradeTurnOn>[0]> = {}) => ({
  intent: intent(),
  accountId: "account-1",
  thisEnvironmentId: HERE as EnvironmentId,
  plan: proPlan(4),
  now: NOW,
  computerOn: false,
  controllerOnly: false,
  ...overrides,
});

describe("resolveUpgradeTurnOn", () => {
  it.each([
    { name: "the account reads Pro with a newer version", is: "turn-on" },
    { name: "no intent stored", intent: null, is: "wait" },
    { name: "the plan is not read yet", plan: null, is: "wait" },
    {
      name: "the plan is Pro but the version is the one the user saw",
      plan: proPlan(3),
      is: "wait",
    },
    {
      name: "the plan version is newer but the plan is still Basic",
      plan: { ...proPlan(4), plan: "basic" as const, limit: 1 },
      is: "wait",
    },
    { name: "another account is signed in", accountId: "account-2", is: "drop" },
    { name: "signed out", accountId: null, is: "drop" },
    {
      name: "a browser that is not on the computer",
      thisEnvironmentId: null,
      is: "drop",
    },
    {
      name: "another computer of the same account",
      thisEnvironmentId: EnvironmentId.make("other") as EnvironmentId,
      is: "drop",
    },
    {
      name: "the window has passed",
      intent: intent({ at: NOW - 61 * 60_000 }),
      is: "drop",
    },
    { name: "the computer is already on", computerOn: true, is: "drop" },
    { name: "a controller-only computer", controllerOnly: true, is: "drop" },
  ] as const)("$name: $is", ({ is, ...overrides }) => {
    expect(resolveUpgradeTurnOn(reading(overrides))).toBe(is);
  });
});
