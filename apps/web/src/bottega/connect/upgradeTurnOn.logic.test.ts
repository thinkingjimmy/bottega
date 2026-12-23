/**
 * [INPUT]: resolveUpgradeTurnOn, resolveUpgradeTurnOnEligibility, and the in-memory intent store.
 * [OUTPUT]: The matrix of turn-on, wait and drop: the upgrade turns this computer on once the account reads a paid Pro plan, and every wrong sign — another session, another computer, an old intent, a computer already on, a trial that only reads like Pro, an unloaded link state, a pending operation — keeps or drops it. The memory: a clearing while the checkout opens voids the write that finishes after it.
 * [POS]: Table test of upgradeTurnOn.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ConnectPlan } from "@t3tools/client-runtime/bottega/connect-plan";
import { EnvironmentId } from "@t3tools/contracts";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  clearUpgradeTurnOnIntent,
  readUpgradeTurnOnGeneration,
  readUpgradeTurnOnIntent,
  resolveUpgradeTurnOn,
  resolveUpgradeTurnOnEligibility,
  writeUpgradeTurnOnIntent,
} from "./upgradeTurnOn.logic";

const HERE = EnvironmentId.make("here");
const THERE = EnvironmentId.make("there");
const NOW = Date.UTC(2026, 11, 20, 10);
const SESSION = { accountId: "account-1" };

const plan = (patch: Partial<ConnectPlan>): ConnectPlan => ({
  billing: "on",
  status: "paid",
  plan: "pro",
  limit: 3,
  trialEndsAt: null,
  validUntil: "2027-12-20T10:00:00.000Z",
  expiredAt: null,
  version: 8,
  computersOn: [],
  offers: [],
  ...patch,
});

const intent = {
  session: SESSION,
  environmentId: HERE,
  planVersion: 7,
  at: NOW - 5 * 60_000,
};

const input = (patch: Partial<Parameters<typeof resolveUpgradeTurnOn>[0]>) => ({
  intent,
  session: SESSION,
  thisEnvironmentId: HERE,
  plan: plan({}),
  now: NOW,
  computerOn: false,
  linkLoaded: true,
  operationPending: false,
  ...patch,
});

describe("resolveUpgradeTurnOn", () => {
  it.each([
    ["the account reads paid Pro with a newer version", input({}), "turn-on"],
    ["no intent", input({ intent: null }), "wait"],
    ["the version the user saw", input({ plan: plan({ version: 7 }) }), "wait"],
    ["an older version", input({ plan: plan({ version: 6 }) }), "wait"],
    ["no plan yet", input({ plan: null }), "wait"],
    // A trial with three slots is not the paid upgrade: `paidPlanOf` would read it as Pro.
    ["a trial that reads like Pro", input({ plan: plan({ status: "trial" }) }), "wait"],
    ["a plan without its name", input({ plan: plan({ plan: null }) }), "wait"],
    ["a paid Basic year", input({ plan: plan({ plan: "basic" }) }), "wait"],
    ["an ended plan", input({ plan: plan({ status: "expired" }) }), "wait"],
    ["signed out", input({ session: null }), "drop"],
    ["another session of the same account", input({ session: { accountId: "account-1" } }), "drop"],
    ["the computer still loading", input({ thisEnvironmentId: null }), "wait"],
    ["another computer", input({ thisEnvironmentId: THERE }), "drop"],
    ["too old", input({ intent: { ...intent, at: NOW - 61 * 60_000 } }), "drop"],
    ["the computer already on", input({ computerOn: true }), "drop"],
    ["the link state still loading", input({ linkLoaded: false }), "wait"],
    ["an operation in progress", input({ operationPending: true }), "wait"],
  ] as const)("%s: %s", (_name, given, expected) => {
    expect(resolveUpgradeTurnOn(given)).toBe(expected);
  });
});

describe("resolveUpgradeTurnOnEligibility", () => {
  const eligible = {
    thisEnvironmentId: HERE,
    controllerOnly: false,
    linkLoaded: true,
    mayManage: true,
    computerOffOrPaused: true,
  };
  it.each([
    ["off on its own computer", eligible, true],
    ["hosted web: no computer of its own", { ...eligible, thisEnvironmentId: null }, false],
    ["controller-only", { ...eligible, controllerOnly: true }, false],
    ["still loading", { ...eligible, linkLoaded: false }, false],
    ["the account may not manage it", { ...eligible, mayManage: false }, false],
    ["already on", { ...eligible, computerOffOrPaused: false }, false],
  ] as const)("%s: %s", (_name, given, expected) => {
    expect(resolveUpgradeTurnOnEligibility(given)).toBe(expected);
  });
});

describe("the in-memory intent", () => {
  afterEach(() => {
    clearUpgradeTurnOnIntent();
  });

  it("a write lands when nothing cleared it since the click", () => {
    const atClick = readUpgradeTurnOnGeneration();
    writeUpgradeTurnOnIntent(intent, atClick);
    expect(readUpgradeTurnOnIntent()).toBe(intent);
  });

  it("a clearing while the checkout opens voids the write that finishes after it", () => {
    const atClick = readUpgradeTurnOnGeneration();
    clearUpgradeTurnOnIntent();
    writeUpgradeTurnOnIntent(intent, atClick);
    expect(readUpgradeTurnOnIntent()).toBeNull();
  });

  it("a write after the clearing starts a fresh intent", () => {
    clearUpgradeTurnOnIntent();
    const atClick = readUpgradeTurnOnGeneration();
    writeUpgradeTurnOnIntent(intent, atClick);
    expect(readUpgradeTurnOnIntent()).toBe(intent);
  });
});
