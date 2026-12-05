/**
 * [INPUT]: The unified thread filter state (environments, scoped projects with thread counts, and callbacks).
 * [OUTPUT]: A native bottom sheet pairing full-bleed Liquid Glass environment pills with a grouped project list.
 * [POS]: Replaces the inline environment strip and project-only sheet from the top-right home filter button.
 * [PROTOCOL]: Update this header when making changes.
 */

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { useGT } from "gt-react-native";
import { Platform, ScrollView, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { RadioIndicator } from "../../../components/ui/RadioIndicator";
import { RowPressable } from "../../../components/ui/RowPressable";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { ThreadEnvironmentFilters } from "../../home/ThreadListFilters";
import type { ThreadFilterState } from "./threadFilterSheet.logic";

function ProjectSelectionAccessory(props: { readonly selected: boolean }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-6 shrink-0 items-center justify-center"
    >
      {Platform.OS === "android" ? (
        <RadioIndicator selected={props.selected} />
      ) : props.selected ? (
        <SymbolView
          name="checkmark"
          size={18}
          tintColorClassName="accent-primary-text"
          type="monochrome"
          weight="semibold"
        />
      ) : null}
    </View>
  );
}

export function ThreadFilterSheet(props: {
  readonly filter: ThreadFilterState;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const { filter } = props;
  const hasMultipleEnvironments = filter.environments.length > 1;
  const selectProject = (projectKey: string | null) => {
    props.onClose();
    filter.onProjectChange(projectKey);
  };

  return (
    <Sheet title={gt`Filter threads`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="pb-6"
      >
        {hasMultipleEnvironments ? (
          <View className="pt-0.5 pb-2.5">
            <ThreadEnvironmentFilters
              environments={filter.environments}
              selectedEnvironmentId={filter.selectedEnvironmentId}
              onEnvironmentChange={filter.onEnvironmentChange}
            />
          </View>
        ) : null}

        <View className={cn("px-4", !hasMultipleEnvironments && "pt-1")}>
          <ListSection>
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
              <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5">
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
                <ProjectSelectionAccessory selected={filter.selectedProjectKey === null} />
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
                  <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5">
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
                    <ProjectSelectionAccessory selected={row.selected} />
                  </View>
                </RowPressable>
              );
            })}
          </ListSection>
        </View>
      </ScrollView>
    </Sheet>
  );
}
