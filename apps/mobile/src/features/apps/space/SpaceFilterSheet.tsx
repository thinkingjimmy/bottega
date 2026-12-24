/**
 * [INPUT]: Current SpaceFilterState, available projects, and filter change callbacks.
 * [OUTPUT]: Unified Sort & Filter bottom sheet with consistent rounded chips across Sort, Project, Type, Opened time, and Pinned only.
 * [POS]: Triggered from the Sort & Filter button on the SpaceScreen "All creations" row.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceProject } from "@t3tools/client-runtime/bottega/space-projects";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useSpaceLabels } from "./SpaceLabels";
import { ALL_PROJECTS_KEY, clearSpaceFilters, countActiveSpaceFilters } from "./spaceScreen.logic";
import {
  SPACE_ALL_CREATION_KINDS,
  type SpaceFilterState,
  type SpaceOpenedWindow,
  type SpaceSortId,
  type SpaceTypeFilter,
} from "./spaceTypes";

const SORT_IDS: readonly SpaceSortId[] = ["opened", "updated", "created", "name"];
const OPENED_WINDOWS: readonly SpaceOpenedWindow[] = ["all", "today", "week", "month"];
const TYPE_OPTIONS: readonly SpaceTypeFilter[] = ["all", ...SPACE_ALL_CREATION_KINDS];

function FilterChip(props: {
  readonly testID?: string;
  readonly label: string;
  readonly active: boolean;
  readonly isDark: boolean;
  readonly borderColor: string;
  readonly subtleBg: string;
  readonly fullWidth?: boolean;
  readonly onPress: () => void;
}) {
  const activeBg = props.isDark ? "#1f2e4f" : "#edf3ff";
  const activeFg = props.isDark ? "#a9c7ff" : "#1d4298";

  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityState={{ selected: props.active }}
      onPress={props.onPress}
      style={{
        minHeight: 36,
        paddingHorizontal: 12,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: props.active ? "#345fbc" : props.borderColor,
        backgroundColor: props.active ? activeBg : props.subtleBg,
        justifyContent: "center",
        ...(props.fullWidth ? { flex: 1 } : {}),
      }}
      className="active:opacity-75"
    >
      <AppText
        numberOfLines={1}
        style={props.active ? { color: activeFg } : undefined}
        className={
          props.active
            ? "text-[13px] font-t3-semibold"
            : "text-[13px] font-t3-normal text-foreground-muted"
        }
      >
        {props.label}
      </AppText>
    </Pressable>
  );
}

export function SpaceFilterSheet(props: {
  readonly open: boolean;
  readonly filter: SpaceFilterState;
  readonly projects: readonly SpaceProject[];
  readonly hideProjectFilter?: boolean;
  readonly onChange: (next: SpaceFilterState) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel, openedWindowLabel, sortLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  if (!props.open) return null;

  const { filter } = props;
  const activeCount = countActiveSpaceFilters(
    props.hideProjectFilter ? { ...filter, projectKey: ALL_PROJECTS_KEY } : filter,
  );
  const borderColor = colors["--color-border"];
  const subtleBg = colors["--color-subtle"];

  return (
    <Sheet
      title={gt`Sort & filter`}
      headerStyle="centered-close"
      initialDetent={0.72}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-4 px-4 pt-2 pb-8"
      >
        {/* Sort by */}
        <View className="gap-2">
          <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Sort by`}</AppText>
          <View className="gap-2">
            <View className="flex-row gap-2">
              {SORT_IDS.slice(0, 2).map((sortId) => (
                <FilterChip
                  key={sortId}
                  testID={`space-filter-sort-${sortId}`}
                  label={sortLabel(sortId)}
                  active={filter.sortId === sortId}
                  isDark={isDark}
                  borderColor={borderColor}
                  subtleBg={subtleBg}
                  fullWidth
                  onPress={() => props.onChange({ ...filter, sortId })}
                />
              ))}
            </View>
            <View className="flex-row gap-2">
              {SORT_IDS.slice(2, 4).map((sortId) => (
                <FilterChip
                  key={sortId}
                  testID={`space-filter-sort-${sortId}`}
                  label={sortLabel(sortId)}
                  active={filter.sortId === sortId}
                  isDark={isDark}
                  borderColor={borderColor}
                  subtleBg={subtleBg}
                  fullWidth
                  onPress={() => props.onChange({ ...filter, sortId })}
                />
              ))}
            </View>
          </View>
        </View>

        {/* Project */}
        {!props.hideProjectFilter ? (
          <View className="gap-2">
            <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Project`}</AppText>
            <View className="flex-row flex-wrap gap-1.5">
              <FilterChip
                testID="space-filter-project-all"
                label={gt`All projects`}
                active={filter.projectKey === ALL_PROJECTS_KEY}
                isDark={isDark}
                borderColor={borderColor}
                subtleBg={subtleBg}
                onPress={() => props.onChange({ ...filter, projectKey: ALL_PROJECTS_KEY })}
              />
              {props.projects.map((project) => (
                <FilterChip
                  key={project.key}
                  testID={`space-filter-project-${project.projectId}`}
                  label={project.title ?? gt`Uncategorized`}
                  active={filter.projectKey === project.key}
                  isDark={isDark}
                  borderColor={borderColor}
                  subtleBg={subtleBg}
                  onPress={() => props.onChange({ ...filter, projectKey: project.key })}
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* Type */}
        <View className="gap-2">
          <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Type`}</AppText>
          <View className="flex-row flex-wrap gap-1.5">
            {TYPE_OPTIONS.map((typeOption) => (
              <FilterChip
                key={typeOption}
                testID={`space-filter-type-${typeOption}`}
                label={typeOption === "all" ? gt`All` : kindLabel(typeOption)}
                active={filter.typeFilter === typeOption}
                isDark={isDark}
                borderColor={borderColor}
                subtleBg={subtleBg}
                onPress={() => props.onChange({ ...filter, typeFilter: typeOption })}
              />
            ))}
          </View>
        </View>

        {/* Opened time */}
        <View className="gap-2">
          <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Opened`}</AppText>
          <View className="flex-row flex-wrap gap-1.5">
            {OPENED_WINDOWS.map((windowOption) => (
              <FilterChip
                key={windowOption}
                testID={`space-filter-opened-${windowOption}`}
                label={openedWindowLabel(windowOption)}
                active={filter.openedWindow === windowOption}
                isDark={isDark}
                borderColor={borderColor}
                subtleBg={subtleBg}
                onPress={() => props.onChange({ ...filter, openedWindow: windowOption })}
              />
            ))}
          </View>
        </View>

        {/* Pinned only & Clear filters */}
        <View className="flex-row items-center justify-between gap-2 border-t border-border pt-3.5">
          <FilterChip
            testID="space-filter-pinned-only"
            label={gt`Pinned only`}
            active={filter.pinnedOnly}
            isDark={isDark}
            borderColor={borderColor}
            subtleBg={subtleBg}
            onPress={() => props.onChange({ ...filter, pinnedOnly: !filter.pinnedOnly })}
          />

          <View className="flex-row items-center gap-2">
            {activeCount > 0 ? (
              <Pressable
                testID="space-filter-clear"
                accessibilityRole="button"
                onPress={() => props.onChange(clearSpaceFilters(filter))}
                className="min-h-[36px] justify-center rounded-[9px] px-2.5 active:opacity-70"
              >
                <AppText className="text-[13px] text-foreground-muted">{gt`Clear filters`}</AppText>
              </Pressable>
            ) : null}

            <Pressable
              testID="space-filter-done"
              accessibilityRole="button"
              onPress={props.onClose}
              style={{
                minHeight: 36,
                paddingHorizontal: 14,
                borderRadius: 999,
                backgroundColor: isDark ? "#fafafa" : "#171717",
                justifyContent: "center",
              }}
              className="active:opacity-80"
            >
              <AppText
                style={{ color: isDark ? "#111113" : "#fafafa" }}
                className="text-[13px] font-t3-semibold"
              >
                {gt`Done`}
              </AppText>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </Sheet>
  );
}
