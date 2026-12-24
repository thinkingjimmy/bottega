/**
 * [INPUT]: Pure grouping, tone, reading, and collapsed summary helpers for thread details usage limits.
 * [OUTPUT]: Unit test coverage for pace-aware tones, used/remaining projections, grouping, and overflow alert propagation.
 * [POS]: Fast Vitest unit tests alongside threadDetailsUsageLimits.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadUsageGroups,
  deriveUsageLimitReading,
  summarizeCollapsedUsageGroup,
  usageLimitTone,
  worstUsageTone,
} from "./threadDetailsUsageLimits.logic";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");

function makeWindow(
  overrides: Partial<ServerProviderUsageWindow> & {
    readonly id: string;
    readonly label: string;
    readonly usedPercent: number;
  },
): ServerProviderUsageWindow {
  return {
    kind: "session",
    ...overrides,
  };
}

function makePoolWindow(
  overrides: Partial<LimitPoolWindow> & {
    readonly id: string;
    readonly label: string;
    readonly remainingPercent: number;
  },
): LimitPoolWindow {
  const memberWindow = makeWindow({
    id: overrides.id,
    kind: overrides.kind ?? "session",
    label: overrides.label,
    usedPercent: 100 - overrides.remainingPercent,
    windowDurationMins: 300,
    resetsAt: "2026-12-14T14:00:00.000Z",
  });
  return {
    kind: "session",
    pace: "on",
    paceRemainingPercent: 40,
    columns: [{} as never, {} as never, {} as never],
    members: [
      {
        account: { driver: "claudeAgent" } as never,
        window: memberWindow,
      },
      {
        account: { driver: "claudeAgent" } as never,
        window: memberWindow,
      },
    ],
    resets: [
      {
        at: Date.parse("2026-12-14T14:00:00.000Z"),
        restoresPercent: 33,
        member: {
          account: { driver: "claudeAgent" } as never,
          window: memberWindow,
        },
      },
    ],
    ...overrides,
  } as LimitPoolWindow;
}

const claudeProvider = {
  instanceId: ProviderInstanceId.make("claude-work"),
  driver: "claudeAgent",
  enabled: true,
  displayName: "Work Claude",
  auth: { status: "authenticated" },
} as unknown as ServerProvider;

describe("usageLimitTone and worstUsageTone", () => {
  it("promotes ahead-of-pace readings without masking error and ranks error over warning", () => {
    expect(usageLimitTone(10, true)).toBe("error");
    expect(usageLimitTone(63, true)).toBe("warning");
    expect(usageLimitTone(63, false)).toBeNull();
    expect(worstUsageTone([null, "warning", "error"])).toBe("error");
    expect(worstUsageTone([null, "warning", null])).toBe("warning");
    expect(worstUsageTone([null, null])).toBeNull();
  });
});

describe("deriveUsageLimitReading", () => {
  it("flips displayed percent and pace tick for showUsed while preserving remaining-based tone", () => {
    const window = makeWindow({
      id: "session",
      label: "Session",
      usedPercent: 83,
      windowDurationMins: 300,
      // 2h left out of 5h => 40% time remaining, while only 17% quota left => ahead of pace.
      resetsAt: "2026-12-14T14:00:00.000Z",
    });

    const leftReading = deriveUsageLimitReading(window, NOW, false, "session:session");
    expect(leftReading.left).toBe(17);
    expect(leftReading.displayed).toBe(17);
    expect(leftReading.timeLeft).toBe(40);
    expect(leftReading.tick).toBe(40);
    expect(leftReading.ahead).toBe(true);
    expect(leftReading.tone).toBe("warning");
    expect(leftReading.wide).toBe(false);

    const usedReading = deriveUsageLimitReading(window, NOW, true, "session:session");
    expect(usedReading.left).toBe(17);
    expect(usedReading.displayed).toBe(83);
    expect(usedReading.tick).toBe(60);
    expect(usedReading.ahead).toBe(true);
    expect(usedReading.tone).toBe("warning");
  });

  it("marks long or middle-dot labels as wide full-row windows", () => {
    const shortReading = deriveUsageLimitReading(
      makeWindow({ id: "w", label: "Weekly", usedPercent: 20 }),
      NOW,
      false,
      "weekly:w",
    );
    const dotReading = deriveUsageLimitReading(
      makeWindow({ id: "s", label: "Weekly · Sonnet", usedPercent: 37 }),
      NOW,
      false,
      "weekly:s",
    );
    const longReading = deriveUsageLimitReading(
      makeWindow({ id: "m", label: "Monthly extra", usedPercent: 94 }),
      NOW,
      false,
      "monthly:m",
    );
    expect(shortReading.wide).toBe(false);
    expect(dotReading.wide).toBe(true);
    expect(longReading.wide).toBe(true);
  });
});

describe("buildThreadUsageGroups", () => {
  it("groups provider limits separately from external HTTP quota accounts and preserves pool counts", () => {
    const groups = buildThreadUsageGroups({
      limits: {
        kind: "pool",
        windows: [
          makePoolWindow({ id: "session", label: "Session", remainingPercent: 17, pace: "ahead" }),
          makePoolWindow({
            id: "weekly",
            kind: "weekly",
            label: "Weekly",
            remainingPercent: 33,
            pace: "on",
          }),
        ],
      },
      quotas: [
        {
          key: "http:src-a:team-1:monthly",
          sourceId: "src-a",
          accountId: "team-1",
          accountLabel: "Team Proxy",
          window: makeWindow({ id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 35 }),
        },
        {
          key: "http:src-b:team-2:monthly",
          sourceId: "src-b",
          accountId: "team-2",
          accountLabel: "Team Proxy",
          window: makeWindow({ id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 80 }),
        },
      ],
      provider: claudeProvider,
      agentName: "Work Claude",
      fallbackLabel: "Usage",
      now: NOW,
      showUsed: false,
    });

    expect(groups).toHaveLength(3);
    expect(groups[0]?.driver).toBe("claudeAgent");
    expect(groups[0]?.accountLabel).toBeNull();
    expect(groups[0]?.isPool).toBe(true);
    expect(groups[0]?.accountCount).toBe(3);
    expect(groups[0]?.readings).toHaveLength(2);

    expect(groups[1]?.driver).toBe("claudeAgent");
    expect(groups[1]?.accountLabel).toBe("Team Proxy");
    expect(groups[1]?.isPool).toBe(false);
    expect(groups[1]?.readings[0]?.displayed).toBe(65);

    expect(groups[2]?.accountLabel).toBe("Team Proxy");
    expect(groups[2]?.key).not.toBe(groups[1]?.key);
    expect(groups[2]?.readings[0]?.displayed).toBe(20);

    const renamed = buildThreadUsageGroups({
      limits: { kind: "instance", windows: [] },
      quotas: [
        {
          key: "http:src-a:team-1:monthly",
          sourceId: "src-a",
          accountId: "team-1",
          accountLabel: "Renamed Proxy",
          window: makeWindow({ id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 35 }),
        },
      ],
      provider: claudeProvider,
      agentName: "Work Claude",
      fallbackLabel: "Usage",
      now: NOW,
      showUsed: false,
    });
    expect(renamed[0]?.key).toBe(groups[1]?.key);
  });

  it("uses the provider instance display name directly for single-instance limits", () => {
    const groups = buildThreadUsageGroups({
      limits: {
        kind: "instance",
        windows: [makeWindow({ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 37 })],
      },
      quotas: [],
      provider: claudeProvider,
      agentName: "Work Claude",
      fallbackLabel: "Usage",
      now: NOW,
      showUsed: false,
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("Work Claude");
    expect(groups[0]?.accountCount).toBe(1);
  });
});

describe("summarizeCollapsedUsageGroup", () => {
  it("keeps up to 3 readings verbatim and propagates worst alert tone onto +N when >3", () => {
    const readings = [
      deriveUsageLimitReading(
        makeWindow({ id: "1", label: "Session", usedPercent: 48 }),
        NOW,
        false,
        "1",
      ),
      deriveUsageLimitReading(
        makeWindow({ id: "2", label: "Weekly", usedPercent: 59 }),
        NOW,
        false,
        "2",
      ),
      deriveUsageLimitReading(
        makeWindow({ id: "3", label: "Weekly · Opus", usedPercent: 82 }),
        NOW,
        false,
        "3",
      ),
      deriveUsageLimitReading(
        makeWindow({ id: "4", label: "Monthly extra", usedPercent: 94 }),
        NOW,
        false,
        "4",
      ),
    ];

    const three = summarizeCollapsedUsageGroup(readings.slice(0, 3));
    expect(three.visible.map((r) => r.displayed)).toEqual([52, 41, 18]);
    expect(three.hiddenCount).toBe(0);
    expect(three.hiddenWorstTone).toBeNull();

    const four = summarizeCollapsedUsageGroup(readings);
    expect(four.visible.map((r) => r.displayed)).toEqual([52, 41]);
    expect(four.hiddenCount).toBe(2);
    expect(four.hiddenWorstTone).toBe("error");
  });
});
