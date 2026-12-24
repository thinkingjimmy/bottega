import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";
import { describe, expect, it } from "vite-plus/test";

import { deriveMobileUsageRing } from "./composerUsageRing.logic";

const context = (usedTokens: number) =>
  ({
    usedTokens,
    maxTokens: 100_000,
    updatedAt: "2026-12-01T00:00:00.000Z",
  }) as ContextWindowSnapshot;

type Limits = UsageLimitsReport["accounts"][number]["limits"];
const report = (...limits: Limits[]) =>
  ({
    createdAt: "2026-12-01T00:00:00.000Z",
    notices: [],
    accounts: limits.map((entry, index) => ({
      id: `account-${index}`,
      driver: "claudeAgent",
      label: "Claude",
      limits: entry,
    })),
  }) as unknown as UsageLimitsReport;
const weekly = (usedPercent: number) =>
  ({
    checkedAt: "2026-12-01T00:00:00.000Z",
    windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent }],
  }) as unknown as Limits;
const waitingForAccess = {
  checkedAt: "2026-12-01T00:00:00.000Z",
  windows: [],
  needsUsageAccess: true,
} as unknown as Limits;

describe("deriveMobileUsageRing", () => {
  it("stays hidden with nothing to show", () => {
    expect(deriveMobileUsageRing({ contextWindow: null, report: null })).toBeNull();
  });

  it("fills with whichever of context and usage is closer to running out", () => {
    const usage = deriveMobileUsageRing({
      contextWindow: context(30_000),
      report: report(weekly(85)),
    });
    expect(usage).toMatchObject({ fillPercent: 85, tone: "warning", verdict: "warning-usage" });
    const contextFirst = deriveMobileUsageRing({
      contextWindow: context(90_000),
      report: report(weekly(85)),
    });
    expect(contextFirst).toMatchObject({
      fillPercent: 90,
      tone: "error",
      verdict: "error-context",
    });
  });

  it("asks for usage access instead of hiding the limits the agent cannot read yet", () => {
    const pending = deriveMobileUsageRing({
      contextWindow: null,
      report: report(waitingForAccess),
    });
    expect(pending).toMatchObject({
      needsUsageAccess: true,
      verdict: "usage-access",
      fillPercent: 0,
      accounts: [],
    });
    const withContext = deriveMobileUsageRing({
      contextWindow: context(40_000),
      report: report(waitingForAccess),
    });
    expect(withContext).toMatchObject({ verdict: "usage-access", contextPercent: 40 });
    const warning = deriveMobileUsageRing({
      contextWindow: context(75_000),
      report: report(waitingForAccess),
    });
    expect(warning?.verdict).toBe("warning-context");
  });
});
