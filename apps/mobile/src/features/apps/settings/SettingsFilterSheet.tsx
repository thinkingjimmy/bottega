/**
 * [INPUT]: Active Settings environment and project filter state from SettingsEnvironmentFilterProvider.
 * [OUTPUT]: A cross-platform native bottom sheet matching Home's ThreadFilterSheet, plus the AppBarMenu header trigger.
 * [POS]: Supplies Settings index and subpage headers with a consistent filter icon, active count badge, and grouped filter sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { part, plural, useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResolveClassNames } from "uniwind";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { ProjectFavicon } from "../../../components/ProjectFavicon";
import type { AppBarMenu } from "../../../components/ui/AppBar.types";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { useSettingsEnvironmentFilter } from "../../settings/settings-environment-filter";
import { ThreadFilterCheckmark } from "../workspace/ThreadFilterEnvironmentSection";
import { FILTER_SHEET_INITIAL_DETENT } from "../workspace/threadFilterSheet.logic";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "./iosSettingsStyle";
import { buildSettingsFilterState, settingsFilterButtonIcon } from "./settingsFilterSheet.logic";

export function SettingsFilterSheet(props: { readonly onClose: () => void }) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const {
    availableTargets,
    selectedIds,
    selectAll,
    toggleEnvironment,
    selectableProjectGroups,
    selectedProjectKey,
    selectProject,
  } = useSettingsEnvironmentFilter();

  const state = buildSettingsFilterState({
    availableTargets,
    selectedIds,
    selectableProjectGroups,
    selectedProjectKey,
  });

  const handleSelectProject = (projectKey: string | null) => {
    props.onClose();
    selectProject(projectKey);
  };

  return (
    <Sheet
      title={gt`Filter settings`}
      headerStyle="centered-close"
      initialDetent={FILTER_SHEET_INITIAL_DETENT}
      onClose={props.onClose}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-4 px-4 pt-1"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          {state.showEnvironmentSection ? (
            <ListSection
              title={gt({ context: "filter menu heading" })`Environment`}
              radius={IOS_SETTINGS_GROUP_RADIUS}
            >
              <RowPressable
                testID="settings-filter-env-all"
                accessibilityRole="checkbox"
                accessibilityLabel={gt`All environments`}
                accessibilityState={{ checked: state.allEnvironmentsSelected }}
                android_ripple={{ color: rippleStyle.backgroundColor }}
                unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                className="bg-grouped-card"
                onPress={selectAll}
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
                  <AppText
                    textRole="body"
                    numberOfLines={1}
                    className="min-w-0 flex-1 text-foreground"
                  >
                    {gt`All environments`}
                  </AppText>
                  <ThreadFilterCheckmark selected={state.allEnvironmentsSelected} />
                </View>
              </RowPressable>

              {state.environments.map((environment) => (
                <RowPressable
                  key={environment.environmentId}
                  testID={`settings-filter-env-${environment.environmentId}`}
                  accessibilityRole="checkbox"
                  accessibilityLabel={environment.label}
                  accessibilityState={{ checked: environment.selected }}
                  accessibilityValue={{ text: gt`Online` }}
                  android_ripple={{ color: rippleStyle.backgroundColor }}
                  unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                  className="border-t border-border-subtle bg-grouped-card"
                  onPress={() => toggleEnvironment(environment.environmentId)}
                >
                  <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                    <View className="size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground/[0.08]">
                      <EnvironmentMachineSymbol
                        kind={environment.kind}
                        size={13}
                        tintColorClassName="accent-icon"
                      />
                    </View>
                    <View className="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <AppText
                        textRole="body"
                        numberOfLines={1}
                        className="max-w-full shrink text-foreground"
                      >
                        {environment.label}
                      </AppText>
                      <AppText textRole="footnote" className="max-w-full text-foreground-muted">
                        {gt`Online`}
                      </AppText>
                    </View>
                    <ThreadFilterCheckmark selected={environment.selected} />
                  </View>
                </RowPressable>
              ))}
            </ListSection>
          ) : null}

          {state.projects.length > 0 || state.selectedProjectKey !== null ? (
            <ListSection
              title={
                state.showEnvironmentSection
                  ? gt({ context: "filter menu heading" })`Project`
                  : undefined
              }
              radius={IOS_SETTINGS_GROUP_RADIUS}
            >
              <RowPressable
                testID="settings-filter-project-all"
                accessibilityRole="radio"
                accessibilityLabel={gt`All projects`}
                accessibilityState={{ checked: state.selectedProjectKey === null }}
                android_ripple={{ color: rippleStyle.backgroundColor }}
                unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                className="bg-grouped-card"
                onPress={() => handleSelectProject(null)}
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
                  <AppText
                    textRole="body"
                    numberOfLines={1}
                    className="min-w-0 flex-1 text-foreground"
                  >
                    {gt`All projects`}
                  </AppText>
                  <ThreadFilterCheckmark selected={state.selectedProjectKey === null} />
                </View>
              </RowPressable>

              {state.projects.map((row) => {
                const memberProjects = row.group.members.map((member) => member.project);
                const project = memberProjects[0];
                if (!project) return null;
                return (
                  <RowPressable
                    key={row.key}
                    testID={`settings-filter-project-${row.key}`}
                    accessibilityRole="radio"
                    accessibilityLabel={
                      row.archived ? gt`${{ project: row.title }} · Archived` : row.title
                    }
                    accessibilityState={{ checked: row.selected }}
                    android_ripple={{ color: rippleStyle.backgroundColor }}
                    unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                    className="border-t border-border-subtle bg-grouped-card"
                    onPress={() => handleSelectProject(row.key)}
                  >
                    <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                      <View className="size-6 shrink-0 items-center justify-center">
                        <ProjectFavicon
                          environmentId={project.environmentId}
                          projectTitle={project.title}
                          workspaceRoot={project.workspaceRoot}
                          faviconPath={project.faviconPath}
                          projectIcon={project.projectIcon}
                          fallbackProjects={groupIconFallbacks(memberProjects, project)}
                          size={24}
                        />
                      </View>
                      <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
                        <AppText
                          textRole="body"
                          numberOfLines={1}
                          className="shrink text-foreground"
                        >
                          {row.title}
                        </AppText>
                        {row.archived ? (
                          <AppText textRole="footnote" className="shrink-0 text-foreground-muted">
                            {gt`Archived`}
                          </AppText>
                        ) : null}
                      </View>
                      <ThreadFilterCheckmark selected={row.selected} />
                    </View>
                  </RowPressable>
                );
              })}
            </ListSection>
          ) : null}
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}

/** Returns a Settings header filter control backed by the unified SettingsFilterSheet. */
export function useSettingsFilterMenu(): AppBarMenu {
  const gt = useGT();
  const [filterOpen, setFilterOpen] = useState(false);
  const { availableTargets, selectedIds, selectableProjectGroups, selectedProjectKey } =
    useSettingsEnvironmentFilter();

  const state = buildSettingsFilterState({
    availableTargets,
    selectedIds,
    selectableProjectGroups,
    selectedProjectKey,
  });

  const title =
    state.activeCount > 0
      ? gt`${plural(
          { count: state.activeCount },
          {
            one: part`Filters, ${{ count: state.activeCount }} active`,
            other: part`Filters, ${{ count: state.activeCount }} active`,
          },
        )}`
      : gt`Filter settings`;

  return {
    title,
    icon: settingsFilterButtonIcon({
      platform: Platform.OS,
      nativeLiquidGlassSupported: NATIVE_LIQUID_GLASS_SUPPORTED,
      activeCount: state.activeCount,
    }),
    badge: state.badge,
    testID: "workspace-settings-filter",
    hidden: !state.hasChoices,
    onPress: () => setFilterOpen(true),
    sheet: filterOpen ? <SettingsFilterSheet onClose={() => setFilterOpen(false)} /> : null,
    items: [],
  };
}
