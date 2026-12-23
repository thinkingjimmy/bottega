/**
 * [INPUT]: Normalized thread usage limits, independent HTTP quotas, provider metadata, display mode, and current timestamp.
 * [OUTPUT]: Pure grouping, pace-aware tone evaluation, window readings, and collapsed single-line summary helpers.
 * [POS]: Pure logic backing ThreadDetailsUsageLimits so grouping, tones, and overflow alert propagation are unit-tested directly.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";

import { nextPoolReset } from "~/components/chat/ThreadDetailsUsage.logic";
import { providerClients } from "~/components/settings/providerDriverMeta";
import {
  type ComposerUsageLimitsDisplay,
  type UsageRingTone,
  usageRemainingTone,
} from "./contextUsageRing.logic";

export interface ThreadUsageQuotaWindow {
  readonly key: string;
  readonly sourceId: string;
  readonly accountId: string;
  readonly accountLabel: string | null;
  readonly window: ServerProviderUsageWindow;
}

export interface ThreadUsageLimitReading {
  readonly key: string;
  readonly window: ServerProviderUsageWindow | LimitPoolWindow;
  readonly pool: LimitPoolWindow | null;
  readonly accounts: number;
  readonly left: number;
  readonly displayed: number;
  readonly pace: LimitPace | null;
  readonly timeLeft: number | null;
  readonly tick: number | null;
  readonly next: ReturnType<typeof nextPoolReset>;
  readonly resetsAt: string | null;
  readonly resetAtMs: number | null;
  readonly ahead: boolean;
  readonly tone: UsageRingTone;
  readonly wide: boolean;
}

export interface ThreadUsageLimitGroup {
  readonly key: string;
  readonly driver: ProviderDriverKind | null;
  readonly label: string;
  readonly accountLabel: string | null;
  readonly accountCount: number;
  readonly isPool: boolean;
  readonly readings: readonly ThreadUsageLimitReading[];
}

export interface CollapsedUsageGroupSummary {
  readonly visible: readonly ThreadUsageLimitReading[];
  readonly hiddenCount: number;
  readonly hiddenWorstTone: UsageRingTone;
}

/** Severity rank for propagating alert tones across hidden windows. */
function toneSeverity(tone: UsageRingTone): number {
  if (tone === "error") return 2;
  if (tone === "warning") return 1;
  return 0;
}

/** Returns the most severe alert tone among a set of tones. */
export function worstUsageTone(tones: ReadonlyArray<UsageRingTone>): UsageRingTone {
  let worst: UsageRingTone = null;
  for (const tone of tones) {
    if (toneSeverity(tone) > toneSeverity(worst)) worst = tone;
  }
  return worst;
}

/** Evaluates a window's semantic tone, factoring in ahead-of-pace consumption. */
export function usageLimitTone(left: number, ahead: boolean): UsageRingTone {
  return usageRemainingTone(left) ?? (ahead ? "warning" : null);
}

/** Whether a window spans the full panel width instead of pairing in the 2-column grid. */
function isWideUsageWindowLabel(label: string): boolean {
  return label.length > 9 || label.includes("·");
}

/** Computes display percentage, pace tick, reset timing, and alert tone for one window. */
export function deriveUsageLimitReading(
  window: ServerProviderUsageWindow | LimitPoolWindow,
  now: number,
  showUsed: boolean,
  key: string,
): ThreadUsageLimitReading {
  const pool = "members" in window ? window : null;
  const left = Math.max(0, Math.min(100, pool ? pool.remainingPercent : remainingPercent(window)));
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = pool ? pool.pace : paceOf(window, now);
  const timeLeft = pool ? pool.paceRemainingPercent : paceRemainingPercent(window, now);
  const tick = timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed);
  const next = pool ? nextPoolReset(pool, now) : null;
  // A pooled limit can be ahead on average yet refill before running out; check the next refill clock.
  const untilReset = pool
    ? next
      ? paceRemainingPercent(next.member.window, now)
      : null
    : timeLeft;
  const ahead =
    pace === "ahead" && left > 0 && untilReset !== null && left < untilReset && untilReset < 100;
  const tone = usageLimitTone(left, ahead);
  const resetsAt =
    "members" in window ? (next?.member.window.resetsAt ?? null) : (window.resetsAt ?? null);
  const parsedReset = resetsAt ? Date.parse(resetsAt) : Number.NaN;
  const resetAtMs = Number.isFinite(parsedReset) && parsedReset > now ? parsedReset : null;
  return {
    key,
    window,
    pool,
    accounts: pool?.members.length ?? 1,
    left,
    displayed,
    pace,
    timeLeft,
    tick,
    next,
    resetsAt,
    resetAtMs,
    ahead,
    tone,
    wide: isWideUsageWindowLabel(window.label),
  };
}

/** Resolves a concise display label for a usage group without redundant "Usage ·" prefixes. */
export function resolveUsageGroupLabel(input: {
  readonly driver: ProviderDriverKind | null;
  readonly isPool: boolean;
  readonly accountLabel: string | null;
  readonly provider: ServerProvider | undefined;
  readonly agentName: string | null;
  readonly fallbackLabel: string;
}): string {
  const { driver, isPool, accountLabel, provider, agentName, fallbackLabel } = input;
  const ownName = provider?.displayName?.trim() || agentName?.trim() || "";
  if (driver && driver === provider?.driver && !isPool && !accountLabel && ownName) {
    return ownName;
  }
  if (driver) {
    return providerClients.get(driver)?.label ?? driver;
  }
  return ownName || fallbackLabel;
}

/** Groups provider limit windows and independent HTTP quota accounts by stable source/account identity. */
export function buildThreadUsageGroups(input: {
  readonly limits: ComposerUsageLimitsDisplay;
  readonly quotas: ReadonlyArray<ThreadUsageQuotaWindow>;
  readonly provider: ServerProvider | undefined;
  readonly agentName: string | null;
  readonly fallbackLabel: string;
  readonly now: number;
  readonly showUsed: boolean;
}): readonly ThreadUsageLimitGroup[] {
  const { limits, quotas, provider, agentName, fallbackLabel, now, showUsed } = input;
  const limitWindows: ReadonlyArray<ServerProviderUsageWindow | LimitPoolWindow> =
    limits.kind === "pool" || limits.kind === "instance" ? limits.windows : [];

  const entries: Array<{
    readonly groupKey: string;
    readonly driver: ProviderDriverKind | null;
    readonly accountLabel: string | null;
    readonly isPool: boolean;
    readonly accountCount: number;
    readonly reading: ThreadUsageLimitReading;
  }> = [];

  for (const window of limitWindows) {
    const pool = "members" in window ? window : null;
    const driver = (pool ? pool.members[0]?.account.driver : provider?.driver) ?? null;
    const groupKey = JSON.stringify([driver, null]);
    entries.push({
      groupKey,
      driver,
      accountLabel: null,
      isPool: pool !== null,
      accountCount: pool?.columns.length ?? 1,
      reading: deriveUsageLimitReading(window, now, showUsed, `${window.kind}:${window.id}`),
    });
  }

  for (const quota of quotas) {
    const driver = provider?.driver ?? null;
    const accountLabel = quota.accountLabel?.trim() || null;
    const groupKey = JSON.stringify([driver, quota.sourceId, quota.accountId]);
    entries.push({
      groupKey,
      driver,
      accountLabel,
      isPool: false,
      accountCount: 1,
      reading: deriveUsageLimitReading(quota.window, now, showUsed, quota.key),
    });
  }

  const grouped = new Map<
    string,
    {
      driver: ProviderDriverKind | null;
      accountLabel: string | null;
      isPool: boolean;
      accountCount: number;
      readings: ThreadUsageLimitReading[];
    }
  >();

  for (const entry of entries) {
    const existing = grouped.get(entry.groupKey);
    if (existing) {
      existing.readings.push(entry.reading);
      if (entry.isPool) {
        existing.isPool = true;
        existing.accountCount = Math.max(existing.accountCount, entry.accountCount);
      }
    } else {
      grouped.set(entry.groupKey, {
        driver: entry.driver,
        accountLabel: entry.accountLabel,
        isPool: entry.isPool,
        accountCount: entry.accountCount,
        readings: [entry.reading],
      });
    }
  }

  return Array.from(grouped.entries(), ([key, group]) => ({
    key,
    driver: group.driver,
    label: resolveUsageGroupLabel({
      driver: group.driver,
      isPool: group.isPool,
      accountLabel: group.accountLabel,
      provider,
      agentName,
      fallbackLabel,
    }),
    accountLabel: group.accountLabel,
    accountCount: group.accountCount,
    isPool: group.isPool,
    readings: group.readings,
  }));
}

/** Selects up to 3 collapsed summary values; >3 keeps the first 2 and propagates hidden alert severity. */
export function summarizeCollapsedUsageGroup(
  readings: ReadonlyArray<ThreadUsageLimitReading>,
): CollapsedUsageGroupSummary {
  if (readings.length <= 3) {
    return { visible: readings, hiddenCount: 0, hiddenWorstTone: null };
  }
  const visible = readings.slice(0, 2);
  const hidden = readings.slice(2);
  return {
    visible,
    hiddenCount: hidden.length,
    hiddenWorstTone: worstUsageTone(hidden.map((reading) => reading.tone)),
  };
}
