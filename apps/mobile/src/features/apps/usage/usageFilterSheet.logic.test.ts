/**
 * [INPUT]: Synthetic usage environment statuses, provider summaries, and filter selections.
 * [OUTPUT]: Unit coverage for Option D selection transitions, All/Single/Multi-select toggles, Limits reset scoping, exceptional environment status, and empty-filter guards.
 * [POS]: Guards Bottega mobile Usage filtering and header navigation logic without rendering UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { USAGE_CONTRACT_VERSION, type UsageProviderKind } from "@t3tools/contracts/usage";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentUsageStatus } from "../../../state/usage";
import {
  buildUsageFilterState,
  createUsageSelection,
  resetUsageFiltersForMode,
  resolveUsageHeaderState,
  selectUsageHeaderMode,
  selectUsageMetric,
  shouldShowUsageFilteredEmptyCard,
  syncUsageSelectionWithTabParam,
  toggleUsageEnvironmentFilter,
  toggleUsageProviderFilter,
  type UsageEnvironmentPresentationMeta,
} from "./usageFilterSheet.logic";

const STUDIO = EnvironmentId.make("env-studio");
const LAPTOP = EnvironmentId.make("env-laptop");
const LINUX = EnvironmentId.make("env-linux");

const PROVIDERS: readonly UsageProviderKind[] = ["claude", "codex", "opencode", "pi"];
const PROVIDER_LABELS: Record<UsageProviderKind, string> = {
  claude: "Claude Code",
  codex: "Codex",
  grok: "Grok",
  cursor: "Grok Build",
  opencode: "OpenCode",
  antigravity: "Antigravity",
  pi: "Pi",
  githubCopilot: "GitHub Copilot",
  muse: "Muse Code",
};

function makeEnvironment(
  environmentId: EnvironmentId,
  label: string,
  overrides: Partial<EnvironmentUsageStatus> = {},
): EnvironmentUsageStatus {
  return {
    environmentId,
    label,
    isPending: false,
    isConnected: true,
    canReadDiagnostics: true,
    accessRequests: [],
    error: null,
    summary: null,
    ...overrides,
  };
}

function makeMerged(
  entries: ReadonlyArray<{
    readonly provider: UsageProviderKind;
    readonly costUsd: number;
    readonly totalTokens: number;
  }>,
): MergedUsage {
  const costUsd = entries.reduce((sum, entry) => sum + entry.costUsd, 0);
  const totalTokens = entries.reduce((sum, entry) => sum + entry.totalTokens, 0);
  return {
    costUsd,
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens,
    records: entries.length,
    sessions: entries.length,
    providers: entries.map((entry) => ({
      provider: entry.provider,
      costUsd: entry.costUsd,
      totalTokens: entry.totalTokens,
      records: 1,
      sessions: 1,
      costShare: costUsd > 0 ? entry.costUsd / costUsd : 0,
      tokenShare: totalTokens > 0 ? entry.totalTokens / totalTokens : 0,
    })),
    models: [],
    daily: [],
    hourly: [],
    costQuality: {
      providerReportedShare: 1,
      modelPricedShare: 0,
      unpricedShare: 0,
      cacheSavingsUsd: 0,
      cacheSavingsStatus: "unavailable",
    },
    categoryCost: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, unsplit: 0 },
    speedCost: { standard: 0, fast: 0, ultrafast: 0, premium: 0 },
    duplicateSources: [],
    contributingEnvironments: [],
    contractMismatches: [],
  };
}

describe("usageFilterSheet.logic", () => {
  it("focuses a single provider in 1 tap, supports multi-select, and collapses cleanly back to All", () => {
    const focusedClaude = toggleUsageProviderFilter(new Set(), "claude", PROVIDERS);
    expect([...focusedClaude].sort()).toEqual(["codex", "opencode", "pi"]);

    const addedCodex = toggleUsageProviderFilter(focusedClaude, "codex", PROVIDERS);
    expect([...addedCodex].sort()).toEqual(["opencode", "pi"]);

    const backToClaudeOnly = toggleUsageProviderFilter(addedCodex, "codex", PROVIDERS);
    expect([...backToClaudeOnly].sort()).toEqual(["codex", "opencode", "pi"]);

    // Unchecking the sole selected provider returns to All rather than an empty hidden-all dead end.
    const uncheckedLast = toggleUsageProviderFilter(backToClaudeOnly, "claude", PROVIDERS);
    expect(uncheckedLast.size).toBe(0);

    // Selecting every remaining provider also collapses back to All.
    const almostAll = new Set<UsageProviderKind>(["pi"]);
    expect(toggleUsageProviderFilter(almostAll, "pi", PROVIDERS).size).toBe(0);

    // Explicit All clears any active provider filter.
    expect(toggleUsageProviderFilter(focusedClaude, null, PROVIDERS).size).toBe(0);
  });

  it("focuses a single environment in 1 tap and collapses back to All when empty or complete", () => {
    const envs = [{ environmentId: STUDIO }, { environmentId: LAPTOP }, { environmentId: LINUX }];

    const focusedStudio = toggleUsageEnvironmentFilter(null, envs, STUDIO);
    expect(focusedStudio).toEqual(new Set([STUDIO]));

    const twoEnvs = toggleUsageEnvironmentFilter(focusedStudio, envs, LAPTOP);
    expect(twoEnvs).toEqual(new Set([STUDIO, LAPTOP]));

    // Adding the last environment collapses back to All (null).
    expect(toggleUsageEnvironmentFilter(twoEnvs, envs, LINUX)).toBeNull();

    // Removing the sole focused environment also collapses back to All (null).
    expect(toggleUsageEnvironmentFilter(focusedStudio, envs, STUDIO)).toBeNull();

    // A single connected environment stays on All.
    expect(toggleUsageEnvironmentFilter(null, [{ environmentId: STUDIO }], STUDIO)).toBeNull();
  });

  it("projects dimension badge, active-first provider ordering, chips, Limits scoping, and Limits reset", () => {
    const environments = [
      makeEnvironment(STUDIO, "Mac Studio", { isConnected: true }),
      makeEnvironment(LAPTOP, "MacBook Pro", { isConnected: false }),
    ];
    const meta = new Map<EnvironmentId, UsageEnvironmentPresentationMeta>([
      [
        STUDIO,
        {
          serverConfig: {
            environment: { platform: { machine: "desktop" } },
          } as unknown as UsageEnvironmentPresentationMeta["serverConfig"],
          connectionPhase: "connected",
        },
      ],
      [
        LAPTOP,
        {
          serverConfig: {
            environment: { platform: { machine: "laptop" } },
          } as unknown as UsageEnvironmentPresentationMeta["serverConfig"],
          connectionPhase: "offline",
        },
      ],
    ]);
    const subtitles = new Map<EnvironmentId, string>([
      [STUDIO, "Usage up to date"],
      [LAPTOP, "Disconnected · showing saved usage"],
    ]);
    const unfilteredMerged = makeMerged([
      { provider: "opencode", costUsd: 9.2, totalTokens: 3_400_000 },
      { provider: "claude", costUsd: 86.4, totalTokens: 28_400_000 },
      { provider: "codex", costUsd: 42.7, totalTokens: 40_000_000 },
    ]);

    // Default unfiltered state: All rows checked, individual rows unchecked, active providers ranked by cost.
    const defaultState = buildUsageFilterState({
      environments,
      environmentMetaById: meta,
      environmentSubtitlesById: subtitles,
      selectedEnvironmentIds: null,
      hiddenProviders: new Set(),
      showingLimits: false,
      metric: "cost",
      unfilteredMerged,
      providerOrder: PROVIDERS,
      providerLabels: PROVIDER_LABELS,
    });
    expect(defaultState.allEnvironmentsSelected).toBe(true);
    expect(defaultState.allProvidersSelected).toBe(true);
    expect(defaultState.activeCount).toBe(0);
    expect(defaultState.badge).toBeUndefined();
    expect(defaultState.activeChips).toEqual([]);
    expect(defaultState.environments.every((row) => !row.selected)).toBe(true);
    expect(defaultState.providers.every((row) => !row.selected)).toBe(true);
    expect(defaultState.providers.map((row) => [row.provider, row.hasActivity])).toEqual([
      ["claude", true],
      ["codex", true],
      ["opencode", true],
      ["pi", false],
    ]);
    expect(defaultState.allProvidersCostUsd).toBeCloseTo(138.3);

    // Tokens metric re-ranks active providers by token volume while keeping inactive rows below.
    const hidden = new Set<UsageProviderKind>(["opencode", "pi"]);
    const selectedEnvs = new Set([STUDIO]);
    const tokensState = buildUsageFilterState({
      environments,
      environmentMetaById: meta,
      environmentSubtitlesById: subtitles,
      selectedEnvironmentIds: selectedEnvs,
      hiddenProviders: hidden,
      showingLimits: false,
      metric: "tokens",
      unfilteredMerged,
      providerOrder: PROVIDERS,
      providerLabels: PROVIDER_LABELS,
    });
    expect(tokensState.providers.map((row) => [row.provider, row.selected])).toEqual([
      ["codex", true],
      ["claude", true],
      ["opencode", false],
      ["pi", false],
    ]);
    expect(tokensState.activeCount).toBe(2);
    expect(tokensState.badge).toBe("2");
    expect(tokensState.activeChips.map((chip) => `${chip.kind}:${chip.label}`)).toEqual([
      "environment:Mac Studio",
      "provider:Codex",
      "provider:Claude Code",
    ]);

    // Limits tab hides provider filters, only counts the environment dimension, and resetting preserves hidden providers.
    const limitsState = buildUsageFilterState({
      environments,
      environmentMetaById: meta,
      environmentSubtitlesById: subtitles,
      selectedEnvironmentIds: selectedEnvs,
      hiddenProviders: hidden,
      showingLimits: true,
      metric: "cost",
      unfilteredMerged,
      providerOrder: PROVIDERS,
      providerLabels: PROVIDER_LABELS,
    });
    expect(limitsState.showProviderSection).toBe(false);
    expect(limitsState.activeCount).toBe(1);
    expect(limitsState.badge).toBe("1");
    expect(limitsState.activeChips.map((chip) => `${chip.kind}:${chip.label}`)).toEqual([
      "environment:Mac Studio",
    ]);

    const afterLimitsReset = resetUsageFiltersForMode({
      selectedEnvironmentIds: selectedEnvs,
      hiddenProviders: hidden,
      showingLimits: true,
    });
    expect(afterLimitsReset.selectedEnvironmentIds).toBeNull();
    expect(afterLimitsReset.hiddenProviders).toBe(hidden);

    const afterUsageReset = resetUsageFiltersForMode({
      selectedEnvironmentIds: selectedEnvs,
      hiddenProviders: hidden,
      showingLimits: false,
    });
    expect(afterUsageReset.selectedEnvironmentIds).toBeNull();
    expect(afterUsageReset.hiddenProviders.size).toBe(0);
  });

  it("preserves exceptional sole-environment status and gates empty-filter card accurately", () => {
    const healthySole = makeEnvironment(STUDIO, "Mac Studio", { isConnected: true });
    const erroredSole = makeEnvironment(STUDIO, "Mac Studio", {
      isConnected: true,
      error: "Could not read usage",
    });
    const disconnectedNoSummary = makeEnvironment(STUDIO, "Mac Studio", {
      isConnected: false,
      summary: null,
    });
    const disconnectedSavedSummary = makeEnvironment(STUDIO, "Mac Studio", {
      isConnected: false,
      summary: {
        contractVersion: USAGE_CONTRACT_VERSION,
        sinceDay: "2026-11-15" as never,
        untilDay: "2026-12-14" as never,
        timeZone: "UTC",
        readAt: "2026-12-14T00:00:00Z",
        buckets: [],
        sources: [],
        pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 0 },
        scanDurationMs: 1,
      },
    });
    const incompatibleSole = makeEnvironment(STUDIO, "Mac Studio", {
      isConnected: true,
      summary: {
        contractVersion: USAGE_CONTRACT_VERSION + 1,
        sinceDay: "2026-11-15" as never,
        untilDay: "2026-12-14" as never,
        timeZone: "UTC",
        readAt: "2026-12-14T00:00:00Z",
        buckets: [],
        sources: [],
        pricing: { status: "fresh", source: "test", fetchedAt: null, knownModels: 0 },
        scanDurationMs: 1,
      },
    });
    const emptyMerged = makeMerged([]);

    const healthyState = buildUsageFilterState({
      environments: [healthySole],
      environmentMetaById: new Map(),
      environmentSubtitlesById: new Map([[STUDIO, "Usage up to date"]]),
      selectedEnvironmentIds: null,
      hiddenProviders: new Set(),
      showingLimits: false,
      metric: "cost",
      unfilteredMerged: emptyMerged,
      providerOrder: PROVIDERS,
      providerLabels: PROVIDER_LABELS,
    });
    expect(healthyState.showEnvironmentSection).toBe(false);
    expect(healthyState.exceptionalEnvironmentNotices).toEqual([]);

    const erroredState = buildUsageFilterState({
      environments: [erroredSole],
      environmentMetaById: new Map(),
      environmentSubtitlesById: new Map([[STUDIO, "Could not read usage"]]),
      selectedEnvironmentIds: null,
      hiddenProviders: new Set(),
      showingLimits: false,
      metric: "cost",
      unfilteredMerged: emptyMerged,
      providerOrder: PROVIDERS,
      providerLabels: PROVIDER_LABELS,
    });
    expect(erroredState.showEnvironmentSection).toBe(true);
    expect(erroredState.exceptionalEnvironmentNotices).toEqual([
      { environmentId: STUDIO, message: "Could not read usage" },
    ]);

    // An environment-only filter with zero activity triggers the empty card; failed/incompatible reads do not.
    expect(
      shouldShowUsageFilteredEmptyCard({
        activeFilterCount: 1,
        mergedProviderCount: 0,
        sourceMessageCount: 0,
        progressLabel: null,
        selectedEnvironments: [healthySole],
      }),
    ).toBe(true);
    expect(
      shouldShowUsageFilteredEmptyCard({
        activeFilterCount: 1,
        mergedProviderCount: 0,
        sourceMessageCount: 0,
        progressLabel: null,
        selectedEnvironments: [erroredSole],
      }),
    ).toBe(false);
    expect(
      shouldShowUsageFilteredEmptyCard({
        activeFilterCount: 1,
        mergedProviderCount: 0,
        sourceMessageCount: 0,
        progressLabel: null,
        selectedEnvironments: [disconnectedNoSummary],
      }),
    ).toBe(false);
    expect(
      shouldShowUsageFilteredEmptyCard({
        activeFilterCount: 1,
        mergedProviderCount: 0,
        sourceMessageCount: 0,
        progressLabel: null,
        selectedEnvironments: [disconnectedSavedSummary],
      }),
    ).toBe(true);
    expect(
      shouldShowUsageFilteredEmptyCard({
        activeFilterCount: 1,
        mergedProviderCount: 0,
        sourceMessageCount: 0,
        progressLabel: null,
        selectedEnvironments: [incompatibleSole],
      }),
    ).toBe(false);
  });

  it("remembers Tokens across Tokens -> Limits -> Usage transitions and route param updates", () => {
    const initial = createUsageSelection("usage");
    expect(resolveUsageHeaderState(initial)).toEqual({ mode: "usage", metric: "cost" });

    const onTokens = selectUsageMetric(initial, "tokens");
    expect(resolveUsageHeaderState(onTokens)).toEqual({ mode: "usage", metric: "tokens" });

    const onLimits = selectUsageHeaderMode(onTokens, "limits");
    expect(resolveUsageHeaderState(onLimits)).toEqual({ mode: "limits", metric: "tokens" });

    const backOnUsage = selectUsageHeaderMode(onLimits, "usage");
    expect(resolveUsageHeaderState(backOnUsage)).toEqual({ mode: "usage", metric: "tokens" });

    // Route navigating to Limits (tab=undefined) and back to Usage (tab="usage") keeps the remembered Tokens metric.
    const paramToLimits = syncUsageSelectionWithTabParam(onTokens, undefined);
    expect(resolveUsageHeaderState(paramToLimits)).toEqual({ mode: "limits", metric: "tokens" });
    expect(resolveUsageHeaderState(selectUsageHeaderMode(paramToLimits, "usage"))).toEqual({
      mode: "usage",
      metric: "tokens",
    });
    const paramBackToUsage = syncUsageSelectionWithTabParam(paramToLimits, "usage");
    expect(resolveUsageHeaderState(paramBackToUsage)).toEqual({ mode: "usage", metric: "tokens" });
  });
});
