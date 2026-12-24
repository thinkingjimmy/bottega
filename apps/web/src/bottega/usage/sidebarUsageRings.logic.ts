/**
 * [INPUT]: Connected environment presentations with provider usage limits and current timestamp.
 * [OUTPUT]: Normalized per-agent ring entries, pending usage-access prompts, constrained window summaries, overflow slicing, and compact label helpers.
 * [POS]: Pure logic backing the sidebar footer's horizontal agent usage rings, single-agent card, cascade popover, and pending-access banner.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig, ServerProvider } from "@t3tools/contracts/server";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  providersWithLimits,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";

import { nextPoolReset } from "~/components/chat/ThreadDetailsUsage.logic";
import { PROVIDER_ORDER, PROVIDER_PRESENTATION } from "~/components/usage/usageProviders";
import { type UsageRingTone, usageRemainingTone } from "./contextUsageRing.logic";

const MAX_VISIBLE_SIDEBAR_RINGS = 4;
/** Settings (32) + Updates (32) + Undo icon floor (24) + three flex gaps (12). */
const RESERVED_FOOTER_WIDTH_PX = 100;
const RING_BUTTON_WIDTH_PX = 28;
const RING_BUTTON_GAP_PX = 2;
const OVERFLOW_BADGE_WIDTH_PX = 24;

const DRIVER_RANK = new Map<ServerProvider["driver"], number>(
  PROVIDER_ORDER.map((provider, index) => [PROVIDER_PRESENTATION[provider].driverKind, index]),
);

export interface SidebarUsageAgentEntry {
  readonly driver: ServerProvider["driver"];
  readonly label: string | null;
  readonly plan: string | null;
  readonly accentColor: string | undefined;
  readonly accountCount: number;
  readonly minRemainingPercent: number;
  readonly tone: UsageRingTone;
  readonly primaryResetAt: number | null;
  readonly checkedAtMs: number | null;
  readonly pool: LimitPool;
  readonly windows: readonly LimitPoolWindow[];
}

export interface SidebarPendingUsagePrompt {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly driver: ServerProvider["driver"];
  readonly label: string;
}

export type CheckedAtAge =
  | { readonly kind: "just-now" }
  | { readonly kind: "duration"; readonly ms: number };

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Shorten verbose subscription names such as "ChatGPT Plus Subscription" for compact menu rows. */
export function formatCompactPlanLabel(plan: string | undefined): string | null {
  if (!plan) return null;
  const compact = plan
    .trim()
    .replace(/^ChatGPT\s+/i, "")
    .replace(/\s+Subscription$/i, "")
    .trim();
  return compact.length > 0 ? compact : null;
}

function sharedPlanLabel(pool: LimitPool): string | null {
  const plans = new Set(
    pool.accounts
      .map((account) => formatCompactPlanLabel(account.plan))
      .filter((plan): plan is string => plan !== null),
  );
  return plans.size === 1 ? ([...plans][0] ?? null) : null;
}

function freshestCheckedAt(pool: LimitPool): number | null {
  let latest: number | null = null;
  for (const account of pool.accounts) {
    const parsed = Date.parse(account.limits.checkedAt);
    if (!Number.isFinite(parsed)) continue;
    if (latest === null || parsed > latest) latest = parsed;
  }
  return latest;
}

function pickPrimaryWindow(
  windows: readonly LimitPoolWindow[],
  now: number,
): { readonly window: LimitPoolWindow; readonly resetAt: number | null } {
  let chosen = windows[0]!;
  let chosenRemaining = clampPercent(chosen.remainingPercent);
  let chosenReset = nextPoolReset(chosen, now)?.at ?? null;

  for (let index = 1; index < windows.length; index += 1) {
    const candidate = windows[index]!;
    const remaining = clampPercent(candidate.remainingPercent);
    const resetAt = nextPoolReset(candidate, now)?.at ?? null;
    if (
      remaining < chosenRemaining ||
      (remaining === chosenRemaining &&
        resetAt !== null &&
        (chosenReset === null || resetAt < chosenReset))
    ) {
      chosen = candidate;
      chosenRemaining = remaining;
      chosenReset = resetAt;
    }
  }
  return { window: chosen, resetAt: chosenReset };
}

function driverOrderRank(driver: ServerProvider["driver"]): number {
  return DRIVER_RANK.get(driver) ?? PROVIDER_ORDER.length;
}

/** Collects and orders per-agent usage ring entries across all connected environments. */
export function deriveSidebarUsageAgents(
  presentations: LimitPresentations,
  now: number,
): readonly SidebarUsageAgentEntry[] {
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const entries: SidebarUsageAgentEntry[] = [];

  for (const pool of pools) {
    const windows = displayLimitWindows(pool);
    if (windows.length === 0) continue;
    const primary = pickPrimaryWindow(windows, now);
    const minRemainingPercent = clampPercent(primary.window.remainingPercent);
    const singleAccount = pool.accounts.length === 1 ? pool.accounts[0] : undefined;
    entries.push({
      driver: pool.driver,
      label: singleAccount?.displayName?.trim() || null,
      plan: sharedPlanLabel(pool),
      accentColor: singleAccount?.accentColor,
      accountCount: pool.accounts.length,
      minRemainingPercent,
      tone: usageRemainingTone(minRemainingPercent),
      primaryResetAt: primary.resetAt,
      checkedAtMs: freshestCheckedAt(pool),
      pool,
      windows,
    });
  }

  return entries.toSorted(
    (left, right) =>
      driverOrderRank(left.driver) - driverOrderRank(right.driver) ||
      String(left.driver).localeCompare(String(right.driver)),
  );
}

export type SidebarPendingUsagePresentations = ReadonlyMap<
  EnvironmentId,
  {
    readonly entry: { readonly target: { readonly label: string } };
    readonly serverConfig: {
      readonly providers: readonly ServerProvider[];
      readonly settings?: Pick<ServerConfig["settings"], "providerInstances"> | undefined;
    } | null;
  }
>;

/** Collects enabled, installed, available providers whose usage access is still unanswered. */
export function derivePendingSidebarUsageAccess(
  presentations: SidebarPendingUsagePresentations,
): readonly SidebarPendingUsagePrompt[] {
  const prompts: SidebarPendingUsagePrompt[] = [];
  for (const [environmentId, presentation] of presentations) {
    const providerInstances = presentation.serverConfig?.settings?.providerInstances;
    if (!providerInstances) continue;
    const environmentLabel = presentation.entry.target.label;
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      if (!provider.usageLimits?.needsUsageAccess) continue;
      if (providerInstances[provider.instanceId]?.usageAccess !== undefined) continue;
      prompts.push({
        environmentId,
        environmentLabel,
        instanceId: provider.instanceId,
        driver: provider.driver,
        label: resolveProviderInstanceDisplayName(provider),
      });
    }
  }
  return prompts.toSorted(
    (left, right) =>
      driverOrderRank(left.driver) - driverOrderRank(right.driver) ||
      left.label.localeCompare(right.label) ||
      String(left.environmentId).localeCompare(String(right.environmentId)) ||
      String(left.instanceId).localeCompare(String(right.instanceId)),
  );
}

/** Computes how many inline rings fit inside the sidebar footer without crowding Settings, Undo, or Updates. */
export function maxVisibleSidebarRings(footerWidthPx: number | null, totalCount: number): number {
  const cap = Math.min(MAX_VISIBLE_SIDEBAR_RINGS, totalCount);
  if (cap <= 1 || footerWidthPx === null || !Number.isFinite(footerWidthPx)) {
    return Math.max(1, cap);
  }
  const budget = Math.max(0, footerWidthPx - RESERVED_FOOTER_WIDTH_PX);
  const widthFor = (rings: number, hasOverflow: boolean): number => {
    const gaps = Math.max(0, rings - 1 + (hasOverflow ? 1 : 0));
    return (
      rings * RING_BUTTON_WIDTH_PX +
      (hasOverflow ? OVERFLOW_BADGE_WIDTH_PX : 0) +
      gaps * RING_BUTTON_GAP_PX
    );
  };

  if (totalCount <= MAX_VISIBLE_SIDEBAR_RINGS && widthFor(totalCount, false) <= budget) {
    return totalCount;
  }
  for (let rings = Math.min(MAX_VISIBLE_SIDEBAR_RINGS, totalCount - 1); rings >= 1; rings -= 1) {
    if (widthFor(rings, true) <= budget) {
      return rings;
    }
  }
  return 1;
}

/** Splits agents into the rings shown inline in the footer and the overflow count badge. */
export function partitionSidebarUsageRings(
  entries: readonly SidebarUsageAgentEntry[],
  maxVisible = MAX_VISIBLE_SIDEBAR_RINGS,
): {
  readonly visible: readonly SidebarUsageAgentEntry[];
  readonly overflowCount: number;
} {
  if (entries.length <= maxVisible) {
    return { visible: entries, overflowCount: 0 };
  }
  return {
    visible: entries.slice(0, maxVisible),
    overflowCount: entries.length - maxVisible,
  };
}

/** Formats how long ago a pool snapshot was refreshed for the secondary detail header. */
export function deriveCheckedAtAge(checkedAtMs: number | null, now: number): CheckedAtAge | null {
  if (checkedAtMs === null || !Number.isFinite(checkedAtMs)) return null;
  const elapsed = Math.max(0, now - checkedAtMs);
  if (elapsed < 60_000) return { kind: "just-now" };
  return { kind: "duration", ms: elapsed };
}
