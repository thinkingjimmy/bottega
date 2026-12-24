/**
 * [INPUT]: Provider windows, including scoped limits and partial account reports.
 * [OUTPUT]: Coverage for pairing, retaining other periods, and sorting the displayed percentages.
 * [POS]: Unit tests for the desktop limits table adapter.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { collectLimitPools, type LimitAccount } from "@t3tools/shared/usageLimits";
import { expect, it } from "vite-plus/test";

import { groupUsageLimits, sortUsageLimits } from "./usageLimitsTable.logic";

const checkedAt = "2026-12-08T10:00:00Z";
const now = Date.parse(checkedAt);
const session = {
  id: "five_hour",
  kind: "session",
  label: "Session",
  usedPercent: 40,
  windowDurationMins: 300,
} as const;
const weekly = { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 25 } as const;

function account(driver: string, windows: readonly ServerProviderUsageWindow[]): LimitAccount {
  return {
    key: driver,
    driver: ProviderDriverKind.make(driver),
    displayName: null,
    email: undefined,
    plan: undefined,
    accentColor: undefined,
    environments: [],
    sourceLabel: null,
    redeem: null,
    limits: { checkedAt, windows },
  };
}

it("pairs the base limits without absorbing a model-specific allowance or a monthly cap", () => {
  const pools = collectLimitPools(
    [
      account("claudeAgent", [
        { ...weekly, id: "seven_day_fable", label: "Fable" },
        session,
        weekly,
        { id: "spend", kind: "monthly", label: "Spend", usedPercent: 42 },
      ]),
      account("muse", [{ ...session, windowDurationMins: 120 }, weekly]),
      account("codex", [
        { ...session, id: "primary", windowDurationMins: 120 },
        { ...weekly, id: "secondary", usedPercent: 100 },
      ]),
    ],
    now,
  );
  const { rows, otherPools } = groupUsageLimits(pools);
  expect(rows.map((row) => [row.model, row.session?.id, row.weekly?.id])).toEqual([
    ["", "five_hour", "seven_day"],
    ["Fable", undefined, "seven_day_fable"],
    ["", undefined, "seven_day"],
    ["", undefined, "weekly"],
  ]);
  expect(
    otherPools.map((pool) => [pool.driver, ...pool.windows.map((window) => window.id)]),
  ).toEqual([
    ["claudeAgent", "spend"],
    ["muse", "five_hour"],
    ["codex", "session"],
  ]);
});

it("keeps both windows when the provider reuses a label", () => {
  const pools = collectLimitPools([account("custom", [weekly, { ...weekly, id: "extra" }])], now);
  const { rows, otherPools } = groupUsageLimits(pools);
  expect(rows[0]?.weekly?.id).toBe("seven_day");
  expect(otherPools[0]?.windows.map((window) => window.id)).toEqual(["extra"]);
});

it("sorts by the pooled value in the active display mode with missing limits last", () => {
  const standard = account("codex", [{ ...session, usedPercent: 20 }]);
  const pools = collectLimitPools(
    [
      account("muse", [weekly]),
      { ...standard, plan: "ChatGPT Plus Subscription" },
      {
        ...account("codex", [{ ...session, usedPercent: 80 }]),
        key: "second",
        plan: "ChatGPT Pro 100 Subscription",
      },
      account("claudeAgent", [session]),
    ],
    now,
  );
  const { rows } = groupUsageLimits(pools);
  expect(rows[1]?.session?.remainingPercent).toBe(30);
  expect(rows[1]?.session?.members).toHaveLength(2);
  expect(sortUsageLimits(rows, "session", false).map((row) => row.driver)).toEqual([
    "codex",
    "claudeAgent",
    "muse",
  ]);
  expect(sortUsageLimits(rows, "session", true).map((row) => row.driver)).toEqual([
    "claudeAgent",
    "codex",
    "muse",
  ]);
  expect(sortUsageLimits(rows, null, true).map((row) => row.driver)).toEqual([
    "muse",
    "codex",
    "claudeAgent",
  ]);
});
