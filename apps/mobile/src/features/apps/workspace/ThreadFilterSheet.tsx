/**
 * [INPUT]: The unified thread filter state (environments, scoped projects with thread counts, and callbacks).
 * [OUTPUT]: A cross-platform native bottom sheet with matching grouped Environment and Project sections.
 * [POS]: Renders the home thread filter sheet opened from the header filter button across iOS and Android layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { useGT } from "gt-react-native";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResolveClassNames } from "uniwind";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { ThreadEnvironmentFilters } from "../../home/ThreadListFilters";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "../settings/iosSettingsStyle";
import { ThreadFilterCheckmark } from "./ThreadFilterEnvironmentSection";
import { FILTER_SHEET_INITIAL_DETENT, type ThreadFilterState } from "./threadFilterSheet.logic";

export function ThreadFilterSheet(props: {
  readonly filter: ThreadFilterState;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const { filter } = props;
  const hasMultipleEnvironments = filter.environments.length > 1;
  const selectProject = (projectKey: string | null) => {
    props.onClose();
    filter.onProjectChange(projectKey);
  };

  return (
    <Sheet
      title={gt`Filter threads`}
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
          <ThreadEnvironmentFilters
            environments={filter.environments}
            selectedEnvironmentId={filter.selectedEnvironmentId}
            onEnvironmentChange={filter.onEnvironmentChange}
          />

          <ListSection
            title={
              hasMultipleEnvironments ? gt({ context: "filter menu heading" })`Project` : undefined
            }
            radius={IOS_SETTINGS_GROUP_RADIUS}
          >
            <RowPressable
              testID="thread-filter-project-all"
              accessibilityRole="radio"
              accessibilityLabel={gt`All projects`}
              accessibilityState={{ checked: filter.selectedProjectKey === null }}
              accessibilityValue={{ text: String(filter.allProjectsCount) }}
              android_ripple={{ color: rippleStyle.backgroundColor }}
              unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
              className="bg-grouped-card"
              onPress={() => selectProject(null)}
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
                <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
                  <AppText textRole="body" numberOfLines={1} className="shrink text-foreground">
                    {gt`All projects`}
                  </AppText>
                  <AppText
                    textRole="footnote"
                    className="shrink-0 tabular-nums text-foreground-muted"
                  >
                    {filter.allProjectsCount}
                  </AppText>
                </View>
                <ThreadFilterCheckmark selected={filter.selectedProjectKey === null} />
              </View>
            </RowPressable>

            {filter.projects.map((row) => {
              const project = row.scope.representative;
              return (
                <RowPressable
                  key={row.key}
                  testID={`thread-filter-project-${row.key}`}
                  accessibilityRole="radio"
                  accessibilityLabel={row.title}
                  accessibilityState={{ checked: row.selected }}
                  accessibilityValue={{ text: String(row.count) }}
                  android_ripple={{ color: rippleStyle.backgroundColor }}
                  unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                  className="border-t border-border-subtle bg-grouped-card"
                  onPress={() => selectProject(row.key)}
                >
                  <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                    <View className="size-6 shrink-0 items-center justify-center">
                      <ProjectFavicon
                        environmentId={project.environmentId}
                        projectTitle={project.title}
                        workspaceRoot={project.workspaceRoot}
                        faviconPath={project.faviconPath}
                        projectIcon={project.projectIcon}
                        fallbackProjects={groupIconFallbacks(row.scope.projects, project)}
                        size={24}
                      />
                    </View>
                    <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
                      <AppText textRole="body" numberOfLines={1} className="shrink text-foreground">
                        {row.title}
                      </AppText>
                      <AppText
                        textRole="footnote"
                        className="shrink-0 tabular-nums text-foreground-muted"
                      >
                        {row.count}
                      </AppText>
                    </View>
                    <ThreadFilterCheckmark selected={row.selected} />
                  </View>
                </RowPressable>
              );
            })}
          </ListSection>
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}
