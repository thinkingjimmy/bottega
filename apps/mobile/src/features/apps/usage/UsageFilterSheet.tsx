/**
 * [INPUT]: Active Usage environment statuses, environment metadata, provider filters, metric mode, and update callbacks.
 * [OUTPUT]: A Home/Settings-aligned Filter usage bottom sheet (no header Reset) and controller hook returning the header AppBarMenu and chip state.
 * [POS]: Replaces upstream's native submenu on mobile Usage with Bottega's unified Inset Grouped filter sheet across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import { formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { part, plural, useGT } from "gt-react-native";
import { use, useMemo, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { ProviderIcon } from "../../../components/ProviderIcon";
import type { AppBarMenu } from "../../../components/ui/AppBar.types";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import { cn } from "../../../lib/cn";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { environmentPresentations } from "../../../state/presentation";
import type { EnvironmentUsageStatus } from "../../../state/usage";
import { useAtomValueWhileVisible } from "../../home/home-route-visibility";
import type { UsageChartMetric } from "../../usage/usageChartData";
import { PROVIDER_LABEL, PROVIDER_ORDER, useProviderColors } from "../../usage/usageProviders";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "../settings/iosSettingsStyle";
import { settingsFilterButtonIcon } from "../settings/settingsFilterSheet.logic";
import {
  EnvironmentPhaseDot,
  ThreadFilterCheckmark,
} from "../workspace/ThreadFilterEnvironmentSection";
import {
  buildUsageFilterState,
  mergeUnfilteredProviderUsage,
  resetUsageFiltersForMode,
  toggleUsageEnvironmentFilter,
  toggleUsageProviderFilter,
  usageProviderDriverKind,
  type UsageEnvironmentPresentationMeta,
  type UsageFilterState,
} from "./usageFilterSheet.logic";

function usageEnvironmentStatusTextClassName(phase: EnvironmentConnectionPhase): string {
  if (phase === "error") return "text-danger-foreground";
  if (phase === "connecting" || phase === "reconnecting" || phase === "unsupported") {
    return "text-warning-foreground";
  }
  return "text-foreground-muted";
}

export function UsageFilterSheet(props: {
  readonly state: UsageFilterState;
  readonly metric: UsageChartMetric;
  readonly onSelectAllEnvironments: () => void;
  readonly onToggleEnvironment: (environmentId: EnvironmentId) => void;
  readonly onSelectAllProviders: () => void;
  readonly onToggleProvider: (provider: UsageProviderKind) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const providerColors = useProviderColors();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const { state, metric } = props;
  const multiEnvironment = state.environments.length > 1;

  const formatMetricTotal = (costUsd: number, totalTokens: number): string =>
    metric === "tokens" ? formatTokens(totalTokens, locale) : formatUsd(costUsd, locale);

  const allProvidersTotal =
    state.allProvidersTokens > 0 || state.allProvidersCostUsd > 0
      ? formatMetricTotal(state.allProvidersCostUsd, state.allProvidersTokens)
      : null;

  return (
    <Sheet title={gt`Filter usage`} headerStyle="centered-close" onClose={props.onClose}>
      <IosSettingsStyleContext value>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-4 px-4 pt-1 pb-6"
        >
          {state.showEnvironmentSection ? (
            <ListSection
              title={gt({ context: "filter menu heading" })`Environment`}
              radius={IOS_SETTINGS_GROUP_RADIUS}
            >
              {multiEnvironment ? (
                <RowPressable
                  testID="usage-filter-env-all"
                  accessibilityRole="checkbox"
                  accessibilityLabel={gt`All environments`}
                  accessibilityState={{ checked: state.allEnvironmentsSelected }}
                  android_ripple={{ color: rippleStyle.backgroundColor }}
                  unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                  className="bg-grouped-card"
                  onPress={props.onSelectAllEnvironments}
                >
                  <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                    <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
                      <SymbolView
                        name="globe"
                        size={13}
                        tintColorClassName="accent-icon"
                        type="monochrome"
                        weight="semibold"
                      />
                    </View>
                    <Text
                      textRole="body"
                      numberOfLines={1}
                      className="min-w-0 flex-1 text-foreground"
                    >
                      {gt`All environments`}
                    </Text>
                    <ThreadFilterCheckmark selected={state.allEnvironmentsSelected} />
                  </View>
                </RowPressable>
              ) : null}

              {state.environments.map((environment, index) => {
                const rowContent = (
                  <View className="min-h-[54px] flex-row items-center gap-3 px-4 py-2.5">
                    <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
                      <EnvironmentMachineSymbol
                        kind={environment.kind}
                        size={13}
                        tintColorClassName={
                          environment.online ? "accent-icon" : "accent-icon-muted"
                        }
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text
                        textRole="body"
                        numberOfLines={1}
                        className={cn(
                          environment.online ? "text-foreground" : "text-foreground-muted",
                        )}
                      >
                        {environment.label}
                      </Text>
                      {environment.statusSubtitle ? (
                        <View className="flex-row items-center gap-1.5">
                          <EnvironmentPhaseDot phase={environment.connectionState} />
                          <Text
                            textRole="caption"
                            numberOfLines={1}
                            className={cn(
                              "min-w-0 flex-1",
                              usageEnvironmentStatusTextClassName(environment.connectionState),
                            )}
                          >
                            {environment.statusSubtitle}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {multiEnvironment ? (
                      <ThreadFilterCheckmark selected={environment.selected} />
                    ) : null}
                  </View>
                );

                if (!multiEnvironment) {
                  return (
                    <View
                      key={environment.environmentId}
                      testID={`usage-filter-env-${environment.environmentId}`}
                      className={cn(
                        "bg-grouped-card",
                        index > 0 && "border-t border-border-subtle",
                      )}
                    >
                      {rowContent}
                    </View>
                  );
                }

                return (
                  <RowPressable
                    key={environment.environmentId}
                    testID={`usage-filter-env-${environment.environmentId}`}
                    accessibilityRole="checkbox"
                    accessibilityLabel={environment.label}
                    accessibilityState={{ checked: environment.selected }}
                    android_ripple={{ color: rippleStyle.backgroundColor }}
                    unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                    className="border-t border-border-subtle bg-grouped-card"
                    onPress={() => props.onToggleEnvironment(environment.environmentId)}
                  >
                    {rowContent}
                  </RowPressable>
                );
              })}
            </ListSection>
          ) : null}

          {state.showProviderSection ? (
            <ListSection
              title={gt({ context: "filter menu heading" })`Providers`}
              footer={gt`Tap one provider to focus, or select several to compare.`}
              radius={IOS_SETTINGS_GROUP_RADIUS}
            >
              <RowPressable
                testID="usage-filter-provider-all"
                accessibilityRole="checkbox"
                accessibilityLabel={gt`All providers`}
                accessibilityState={{ checked: state.allProvidersSelected }}
                android_ripple={{ color: rippleStyle.backgroundColor }}
                unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                className="bg-grouped-card"
                onPress={props.onSelectAllProviders}
              >
                <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                  <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
                    <SymbolView
                      name="square.grid.2x2"
                      size={13}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                      weight="semibold"
                    />
                  </View>
                  <Text
                    textRole="body"
                    numberOfLines={1}
                    className="min-w-0 flex-1 text-foreground"
                  >
                    {gt`All providers`}
                  </Text>
                  {allProvidersTotal ? (
                    <Text
                      textRole="footnote"
                      numberOfLines={1}
                      className="shrink-0 tabular-nums text-foreground-muted"
                    >
                      {allProvidersTotal}
                    </Text>
                  ) : null}
                  <ThreadFilterCheckmark selected={state.allProvidersSelected} />
                </View>
              </RowPressable>

              {state.providers.map((row) => {
                const summary = row.hasActivity
                  ? formatMetricTotal(row.costUsd, row.totalTokens)
                  : gt({ context: "usage filter provider with zero activity" })`No activity`;
                return (
                  <RowPressable
                    key={row.provider}
                    testID={`usage-filter-provider-${row.provider}`}
                    accessibilityRole="checkbox"
                    accessibilityLabel={row.label}
                    accessibilityState={{ checked: row.selected }}
                    accessibilityValue={{ text: summary }}
                    android_ripple={{ color: rippleStyle.backgroundColor }}
                    unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                    className="border-t border-border-subtle bg-grouped-card"
                    onPress={() => props.onToggleProvider(row.provider)}
                  >
                    <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                      <View className="size-6 shrink-0 items-center justify-center">
                        <ProviderIcon provider={usageProviderDriverKind(row.provider)} size={20} />
                      </View>
                      <Text
                        textRole="body"
                        numberOfLines={1}
                        className={cn(
                          "min-w-0 flex-1",
                          row.hasActivity ? "text-foreground" : "text-foreground-muted",
                        )}
                      >
                        {row.label}
                      </Text>
                      <View className="shrink-0 flex-row items-center gap-1.5">
                        {row.hasActivity ? (
                          <View
                            className="size-[7px] rounded-full"
                            style={{ backgroundColor: providerColors[row.provider] }}
                          />
                        ) : null}
                        <Text
                          textRole="footnote"
                          numberOfLines={1}
                          className="tabular-nums text-foreground-muted"
                        >
                          {summary}
                        </Text>
                      </View>
                      <ThreadFilterCheckmark selected={row.selected} />
                    </View>
                  </RowPressable>
                );
              })}
            </ListSection>
          ) : null}
        </ScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}

/** Wires UsageFilterSheet state, dimension badge, and header trigger menu for UsageRouteScreen. */
export function useUsageFilterController(input: {
  readonly environments: ReadonlyArray<EnvironmentUsageStatus>;
  readonly formatEnvironmentStatus: (environment: EnvironmentUsageStatus) => string;
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly setSelectedEnvironmentIds: (
    updater:
      | ReadonlySet<EnvironmentId>
      | null
      | ((current: ReadonlySet<EnvironmentId> | null) => ReadonlySet<EnvironmentId> | null),
  ) => void;
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly setHiddenProviders: (
    updater:
      | ReadonlySet<UsageProviderKind>
      | ((current: ReadonlySet<UsageProviderKind>) => ReadonlySet<UsageProviderKind>),
  ) => void;
  readonly showingLimits: boolean;
  readonly metric: UsageChartMetric;
}): {
  readonly filterState: UsageFilterState;
  readonly filterMenu: AppBarMenu;
  readonly openFilterSheet: () => void;
  readonly toggleEnvironment: (environmentId: EnvironmentId | null) => void;
  readonly toggleProvider: (provider: UsageProviderKind | null) => void;
  readonly resetAll: () => void;
} {
  const gt = useGT();
  const [filterOpen, setFilterOpen] = useState(false);
  const presentations = useAtomValueWhileVisible(
    environmentPresentations.presentationsAtom,
    use(NativeWorkspaceTabActivityContext)?.active ?? true,
  );

  const environmentMetaById = useMemo(() => {
    const map = new Map<EnvironmentId, UsageEnvironmentPresentationMeta>();
    for (const [environmentId, presentation] of presentations) {
      map.set(environmentId, {
        serverConfig: presentation.serverConfig ?? null,
        connectionPhase: presentation.connection.phase,
      });
    }
    return map;
  }, [presentations]);

  const environmentSubtitlesById = new Map(
    input.environments.map((environment) => [
      environment.environmentId,
      input.formatEnvironmentStatus(environment),
    ]),
  );

  const unfilteredMerged = useMemo(
    () => mergeUnfilteredProviderUsage(input.environments, input.selectedEnvironmentIds),
    [input.environments, input.selectedEnvironmentIds],
  );

  const filterState = buildUsageFilterState({
    environments: input.environments,
    environmentMetaById,
    environmentSubtitlesById,
    selectedEnvironmentIds: input.selectedEnvironmentIds,
    hiddenProviders: input.hiddenProviders,
    showingLimits: input.showingLimits,
    metric: input.metric,
    unfilteredMerged,
    providerOrder: PROVIDER_ORDER,
    providerLabels: PROVIDER_LABEL,
  });

  const toggleEnvironment = (environmentId: EnvironmentId | null) => {
    input.setSelectedEnvironmentIds((current) =>
      toggleUsageEnvironmentFilter(current, input.environments, environmentId),
    );
  };

  const toggleProvider = (provider: UsageProviderKind | null) => {
    input.setHiddenProviders((current) =>
      toggleUsageProviderFilter(current, provider, PROVIDER_ORDER),
    );
  };

  const resetAll = () => {
    const next = resetUsageFiltersForMode({
      selectedEnvironmentIds: input.selectedEnvironmentIds,
      hiddenProviders: input.hiddenProviders,
      showingLimits: input.showingLimits,
    });
    input.setSelectedEnvironmentIds(next.selectedEnvironmentIds);
    if (next.hiddenProviders !== input.hiddenProviders) {
      input.setHiddenProviders(next.hiddenProviders);
    }
  };

  const title =
    filterState.activeCount > 0
      ? gt`${plural(
          { count: filterState.activeCount },
          {
            one: part`Filters, ${{ count: filterState.activeCount }} active`,
            other: part`Filters, ${{ count: filterState.activeCount }} active`,
          },
        )}`
      : gt`Filter usage`;

  const filterMenu: AppBarMenu = {
    title,
    icon: settingsFilterButtonIcon({
      platform: Platform.OS,
      nativeLiquidGlassSupported: NATIVE_LIQUID_GLASS_SUPPORTED,
      activeCount: filterState.activeCount,
    }),
    badge: filterState.badge,
    testID: "usage-filter-button",
    hidden: !filterState.hasChoices,
    onPress: () => setFilterOpen(true),
    sheet: filterOpen ? (
      <UsageFilterSheet
        state={filterState}
        metric={input.metric}
        onSelectAllEnvironments={() => toggleEnvironment(null)}
        onToggleEnvironment={(environmentId) => toggleEnvironment(environmentId)}
        onSelectAllProviders={() => toggleProvider(null)}
        onToggleProvider={(provider) => toggleProvider(provider)}
        onClose={() => setFilterOpen(false)}
      />
    ) : null,
    items: [],
  };

  return {
    filterState,
    filterMenu,
    openFilterSheet: () => setFilterOpen(true),
    toggleEnvironment,
    toggleProvider,
    resetAll,
  };
}
