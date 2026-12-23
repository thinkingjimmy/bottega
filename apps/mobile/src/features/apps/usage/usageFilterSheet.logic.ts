/**
 * [INPUT]: Usage route params, environment statuses, environment presentations, provider metadata, and scoped usage summaries.
 * [OUTPUT]: Pure state transitions and projections for Option D Usage header mode, Filter usage sheet, active chips, exceptional status notices, and empty-filter guard.
 * [POS]: Owns Bottega mobile Usage filter semantics and header mode switching without rendering UI.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import { toggleUsageProvider } from "@t3tools/client-runtime/state/usage";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { USAGE_CONTRACT_VERSION, type UsageProviderKind } from "@t3tools/contracts/usage";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import {
  isCompatibleUsageContractVersion,
  mergeUsage,
  type EnvironmentUsage,
  type MergedUsage,
} from "@t3tools/shared/usageMerge";

import type { EnvironmentUsageStatus } from "../../../state/usage";
import type { UsageChartMetric } from "../../usage/usageChartData";
import { threadFilterBadgeValue } from "../workspace/threadFilterSheet.logic";

export type UsageRouteView = UsageChartMetric | "limits";
export type UsageHeaderMode = "usage" | "limits";

export interface UsageSelectionState {
  readonly params: string | undefined;
  readonly view: UsageRouteView;
  readonly lastMetric: UsageChartMetric;
}

export interface UsageEnvironmentPresentationMeta {
  readonly serverConfig: Parameters<typeof resolveEnvironmentMachineKind>[0];
  readonly connectionPhase: EnvironmentConnectionPhase;
}

export interface UsageFilterEnvironmentRow {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly kind: EnvironmentMachineKind;
  readonly connectionState: EnvironmentConnectionPhase;
  readonly online: boolean;
  readonly statusSubtitle: string;
  /** Checked only when individually selected; default "All" leaves rows unchecked. */
  readonly selected: boolean;
}

export interface UsageFilterProviderRow {
  readonly provider: UsageProviderKind;
  readonly label: string;
  readonly costUsd: number;
  readonly totalTokens: number;
  readonly hasActivity: boolean;
  /** Checked only when individually selected; default "All" leaves rows unchecked. */
  readonly selected: boolean;
}

export type UsageActiveFilterChip =
  | {
      readonly kind: "environment";
      readonly key: string;
      readonly environmentId: EnvironmentId;
      readonly label: string;
      readonly machineKind: EnvironmentMachineKind;
    }
  | {
      readonly kind: "provider";
      readonly key: string;
      readonly provider: UsageProviderKind;
      readonly label: string;
    };

export interface UsageEnvironmentNotice {
  readonly environmentId: EnvironmentId;
  readonly message: string;
}

export interface UsageFilterState {
  readonly environments: ReadonlyArray<UsageFilterEnvironmentRow>;
  readonly allEnvironmentsSelected: boolean;
  readonly showEnvironmentSection: boolean;
  readonly providers: ReadonlyArray<UsageFilterProviderRow>;
  readonly allProvidersSelected: boolean;
  readonly allProvidersCostUsd: number;
  readonly allProvidersTokens: number;
  readonly showProviderSection: boolean;
  readonly activeEnvironmentCount: number;
  readonly activeProviderCount: number;
  readonly activeCount: number;
  readonly badge: string | undefined;
  readonly hasChoices: boolean;
  readonly activeChips: ReadonlyArray<UsageActiveFilterChip>;
  readonly selectedEnvironmentLabels: ReadonlyArray<string>;
  readonly selectedProviderLabels: ReadonlyArray<string>;
  readonly exceptionalEnvironmentNotices: ReadonlyArray<UsageEnvironmentNotice>;
}

/** Maps a UsageProviderKind to the identifier expected by ProviderIcon. */
export function usageProviderDriverKind(provider: UsageProviderKind): string {
  return provider === "claude" ? "claudeAgent" : provider;
}

/** Builds the initial Option D Usage view/metric selection from the route's tab parameter. */
export function createUsageSelection(tabParam: string | undefined): UsageSelectionState {
  return {
    params: tabParam,
    view: tabParam === "usage" ? "cost" : "limits",
    lastMetric: "cost",
  };
}

/** Reconciles the route's tab parameter without discarding a remembered Usage chart metric. */
export function syncUsageSelectionWithTabParam(
  current: UsageSelectionState,
  tabParam: string | undefined,
): UsageSelectionState {
  if (current.params === tabParam) return current;
  return {
    params: tabParam,
    view: tabParam === "usage" ? current.lastMetric : "limits",
    lastMetric: current.lastMetric,
  };
}

/** Switches the Option D header between Usage (restoring lastMetric) and Limits. */
export function selectUsageHeaderMode(
  current: UsageSelectionState,
  mode: UsageHeaderMode,
): UsageSelectionState {
  return {
    ...current,
    view: mode === "limits" ? "limits" : current.lastMetric,
  };
}

/** Switches the in-card Usage chart metric and remembers it across Limits visits. */
export function selectUsageMetric(
  current: UsageSelectionState,
  metric: UsageChartMetric,
): UsageSelectionState {
  return {
    ...current,
    view: metric,
    lastMetric: metric,
  };
}

/** Splits the route view into the Option D header mode and active chart metric. */
export function resolveUsageHeaderState(selection: UsageSelectionState): {
  readonly mode: UsageHeaderMode;
  readonly metric: UsageChartMetric;
} {
  if (selection.view === "limits") {
    return { mode: "limits", metric: selection.lastMetric };
  }
  return { mode: "usage", metric: selection.view };
}

/** True when an environment has a disconnected, errored, or incompatible usage read status. */
export function hasExceptionalUsageEnvironmentStatus(environment: EnvironmentUsageStatus): boolean {
  return (
    Boolean(environment.error) ||
    !environment.isConnected ||
    (environment.summary !== null &&
      !isCompatibleUsageContractVersion(
        environment.summary.contractVersion,
        USAGE_CONTRACT_VERSION,
      ))
  );
}

/**
 * Resets only the filter dimensions visible in the current tab:
 * - On Usage, resets both environments and providers.
 * - On Limits, resets environments while preserving the hidden Usage provider filter.
 */
export function resetUsageFiltersForMode(input: {
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly showingLimits: boolean;
}): {
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
} {
  return {
    selectedEnvironmentIds: null,
    hiddenProviders: input.showingLimits ? input.hiddenProviders : new Set(),
  };
}

/** True when active filters (environment or provider) yield zero activity without loading or read errors. */
export function shouldShowUsageFilteredEmptyCard(input: {
  readonly activeFilterCount: number;
  readonly mergedProviderCount: number;
  readonly sourceMessageCount: number;
  readonly progressLabel: string | null;
  readonly selectedEnvironments: ReadonlyArray<EnvironmentUsageStatus>;
}): boolean {
  if (
    input.activeFilterCount === 0 ||
    input.mergedProviderCount > 0 ||
    input.sourceMessageCount > 0 ||
    input.progressLabel !== null
  ) {
    return false;
  }
  return !input.selectedEnvironments.some(
    (environment) =>
      Boolean(environment.error) ||
      (!environment.isConnected && environment.summary === null) ||
      (environment.summary !== null &&
        !isCompatibleUsageContractVersion(
          environment.summary.contractVersion,
          USAGE_CONTRACT_VERSION,
        )),
  );
}

/**
 * Ergonomic All / Single / Multi-Select toggle for Usage environments:
 * - Tapping "All" (null) resets to all environments (null).
 * - From "All", tapping one environment focuses that environment in 1 tap.
 * - While filtered, tapping adds/removes; selecting all or removing the last item returns to "All".
 */
export function toggleUsageEnvironmentFilter(
  selected: ReadonlySet<EnvironmentId> | null,
  environments: ReadonlyArray<{ readonly environmentId: EnvironmentId }>,
  toggledId: EnvironmentId | null,
): ReadonlySet<EnvironmentId> | null {
  if (toggledId === null) return null;
  const ids = environments.map(({ environmentId }) => environmentId);
  if (!ids.includes(toggledId)) return selected;
  if (ids.length <= 1) return null;

  if (selected === null) {
    return new Set([toggledId]);
  }

  const next = new Set(ids.filter((id) => selected.has(id)));
  if (next.has(toggledId)) {
    next.delete(toggledId);
  } else {
    next.add(toggledId);
  }
  if (next.size === 0 || ids.every((id) => next.has(id))) {
    return null;
  }
  return next;
}

/**
 * Ergonomic All / Single / Multi-Select toggle for Usage providers backed by `hiddenProviders`:
 * - Tapping "All" (null) clears all hidden providers.
 * - From "All" (empty hidden set), tapping one provider focuses that provider in 1 tap.
 * - While filtered, tapping adds/removes; selecting all or unchecking the last selected provider returns to "All".
 */
export function toggleUsageProviderFilter(
  hidden: ReadonlySet<UsageProviderKind>,
  provider: UsageProviderKind | null,
  allProviders: ReadonlyArray<UsageProviderKind>,
): ReadonlySet<UsageProviderKind> {
  if (provider === null) return new Set();
  if (!allProviders.includes(provider)) return new Set(hidden);

  if (hidden.size === 0) {
    return new Set(allProviders.filter((candidate) => candidate !== provider));
  }

  const next = toggleUsageProvider(hidden, provider);
  const remainingSelected = allProviders.filter((candidate) => !next.has(candidate));
  if (remainingSelected.length === 0 || remainingSelected.length === allProviders.length) {
    return new Set();
  }
  return next;
}

/** Merges usage across the active environment scope before provider filtering for sheet totals. */
export function mergeUnfilteredProviderUsage(
  environments: ReadonlyArray<EnvironmentUsageStatus>,
  selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null,
): MergedUsage {
  const scoped =
    selectedEnvironmentIds === null
      ? environments
      : environments.filter(({ environmentId }) => selectedEnvironmentIds.has(environmentId));
  const answered: EnvironmentUsage[] = scoped.flatMap((environment) =>
    environment.summary === null
      ? []
      : [
          {
            environmentId: environment.environmentId,
            label: environment.label,
            summary: environment.summary,
          },
        ],
  );
  return mergeUsage(answered, USAGE_CONTRACT_VERSION);
}

/** Projects all filter sheet sections, active dimension badge, removable chips, and exceptional environment notices. */
export function buildUsageFilterState(input: {
  readonly environments: ReadonlyArray<EnvironmentUsageStatus>;
  readonly environmentMetaById: ReadonlyMap<EnvironmentId, UsageEnvironmentPresentationMeta>;
  readonly environmentSubtitlesById: ReadonlyMap<EnvironmentId, string>;
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly showingLimits: boolean;
  readonly metric: UsageChartMetric;
  readonly unfilteredMerged: MergedUsage;
  readonly providerOrder: ReadonlyArray<UsageProviderKind>;
  readonly providerLabels: Readonly<Record<UsageProviderKind, string>>;
}): UsageFilterState {
  const allProviders = input.providerOrder;
  const allEnvironmentsSelected = input.selectedEnvironmentIds === null;
  const hideProviderFilter = input.showingLimits || isHidden("mobile-usage-provider-filter");
  const effectiveHiddenProviders = hideProviderFilter
    ? new Set<UsageProviderKind>()
    : input.hiddenProviders;
  const allProvidersSelected = effectiveHiddenProviders.size === 0;

  const environments: UsageFilterEnvironmentRow[] = input.environments.map((environment) => {
    const meta = input.environmentMetaById.get(environment.environmentId);
    const connectionState: EnvironmentConnectionPhase =
      meta?.connectionPhase ?? (environment.isConnected ? "connected" : "offline");
    return {
      environmentId: environment.environmentId,
      label: environment.label,
      kind: resolveEnvironmentMachineKind(meta?.serverConfig ?? null),
      connectionState,
      online: connectionState === "connected",
      statusSubtitle: input.environmentSubtitlesById.get(environment.environmentId) ?? "",
      selected:
        !allEnvironmentsSelected && input.selectedEnvironmentIds.has(environment.environmentId),
    };
  });

  const totalsByProvider = new Map(
    input.unfilteredMerged.providers.map((entry) => [entry.provider, entry] as const),
  );

  const rawProviders: UsageFilterProviderRow[] = allProviders.map((provider) => {
    const totals = totalsByProvider.get(provider);
    const costUsd = totals?.costUsd ?? 0;
    const totalTokens = totals?.totalTokens ?? 0;
    const hasActivity = totalTokens > 0 || costUsd > 0;
    return {
      provider,
      label: input.providerLabels[provider],
      costUsd,
      totalTokens,
      hasActivity,
      selected: !allProvidersSelected && !effectiveHiddenProviders.has(provider),
    };
  });

  // Rank active providers first by the current metric, keeping inactive providers in stable order below.
  const providers = [...rawProviders].sort((left, right) => {
    if (left.hasActivity !== right.hasActivity) return left.hasActivity ? -1 : 1;
    if (left.hasActivity && right.hasActivity) {
      const diff =
        input.metric === "tokens"
          ? right.totalTokens - left.totalTokens || right.costUsd - left.costUsd
          : right.costUsd - left.costUsd || right.totalTokens - left.totalTokens;
      if (diff !== 0) return diff;
    }
    return allProviders.indexOf(left.provider) - allProviders.indexOf(right.provider);
  });

  const hasExceptionalEnvironment = input.environments.some(hasExceptionalUsageEnvironmentStatus);
  const showEnvironmentSection =
    environments.length > 1 || !allEnvironmentsSelected || hasExceptionalEnvironment;
  const showProviderSection = !hideProviderFilter;
  const activeEnvironmentCount = allEnvironmentsSelected ? 0 : 1;
  const activeProviderCount = showProviderSection && !allProvidersSelected ? 1 : 0;
  const activeCount = activeEnvironmentCount + activeProviderCount;

  const activeChips: UsageActiveFilterChip[] = [];
  const selectedEnvironmentLabels: string[] = [];
  const selectedProviderLabels: string[] = [];

  if (!allEnvironmentsSelected) {
    for (const environment of environments) {
      if (!environment.selected) continue;
      selectedEnvironmentLabels.push(environment.label);
      activeChips.push({
        kind: "environment",
        key: `env:${environment.environmentId}`,
        environmentId: environment.environmentId,
        label: environment.label,
        machineKind: environment.kind,
      });
    }
  }

  if (showProviderSection && !allProvidersSelected) {
    for (const provider of providers) {
      if (!provider.selected) continue;
      selectedProviderLabels.push(provider.label);
      activeChips.push({
        kind: "provider",
        key: `provider:${provider.provider}`,
        provider: provider.provider,
        label: provider.label,
      });
    }
  }

  const selectedIds = input.selectedEnvironmentIds;
  const scopedEnvironments =
    selectedIds === null
      ? input.environments
      : input.environments.filter(({ environmentId }) => selectedIds.has(environmentId));
  const exceptionalEnvironmentNotices: UsageEnvironmentNotice[] = scopedEnvironments.flatMap(
    (environment) => {
      if (!hasExceptionalUsageEnvironmentStatus(environment)) return [];
      const subtitle = input.environmentSubtitlesById.get(environment.environmentId)?.trim();
      if (!subtitle) return [];
      return [
        {
          environmentId: environment.environmentId,
          message: scopedEnvironments.length > 1 ? `${environment.label}: ${subtitle}` : subtitle,
        },
      ];
    },
  );

  const hasChoices =
    showEnvironmentSection || (showProviderSection && allProviders.length > 1) || activeCount > 0;

  return {
    environments,
    allEnvironmentsSelected,
    showEnvironmentSection,
    providers,
    allProvidersSelected,
    allProvidersCostUsd: input.unfilteredMerged.costUsd,
    allProvidersTokens: input.unfilteredMerged.totalTokens,
    showProviderSection,
    activeEnvironmentCount,
    activeProviderCount,
    activeCount,
    badge: threadFilterBadgeValue(activeCount),
    hasChoices,
    activeChips,
    selectedEnvironmentLabels,
    selectedProviderLabels,
    exceptionalEnvironmentNotices,
  };
}
