/**
 * [INPUT]: Selectable project groups, selected environment targets, and row press callback.
 * [OUTPUT]: PC-aligned loaded projects list rendered inside mobile Settings -> Projects.
 * [POS]: Replaces the dead empty prompt when no global project filter is active in Settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";
import { useGT } from "gt-react-native";
import { Platform, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { RowPressable } from "../../../components/ui/RowPressable";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { ListRowSeparator } from "./ListRowSeparator";
import {
  formatProjectListSubtitle,
  type ProjectListTargetSummary,
} from "./settingsProjectList.logic";

export function SettingsProjectListSection(props: {
  readonly groups: ReadonlyArray<ProjectGroup>;
  readonly targets: ReadonlyArray<ProjectListTargetSummary>;
  readonly onSelect: (projectKey: string) => void;
}) {
  const gt = useGT();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");

  if (props.groups.length === 0) {
    return (
      <Text textRole="body" className="px-2 text-foreground-muted">
        {gt`No projects found in the selected connected environments.`}
      </Text>
    );
  }

  return (
    <View className="gap-3">
      <Text textRole="footnote" className="px-2 text-foreground-muted">
        {gt`Select a project to manage its name, pin, checkouts, and repositories.`}
      </Text>
      <SettingsSection title={gt`All projects`}>
        {props.groups.map((group, index) => {
          const representative = group.members[0]?.project;
          if (!representative) return null;
          const subtitle = formatProjectListSubtitle({
            group,
            selectedTargets: props.targets,
          });
          return (
            <View key={group.key}>
              {index > 0 ? <ListRowSeparator inset="icon" /> : null}
              <RowPressable
                accessibilityRole="button"
                accessibilityLabel={[group.label, subtitle].filter(Boolean).join(", ")}
                onPress={() => props.onSelect(group.key)}
                android_ripple={{ color: rippleStyle.backgroundColor }}
                unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                className="bg-grouped-card"
              >
                <View className="min-h-15 flex-row items-center gap-3 px-4 py-3">
                  <ProjectFavicon
                    environmentId={representative.environmentId}
                    projectTitle={representative.title}
                    workspaceRoot={representative.workspaceRoot}
                    faviconPath={representative.faviconPath}
                    projectIcon={representative.projectIcon}
                    size={30}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      textRole="body"
                      numberOfLines={1}
                      className="font-t3-medium text-foreground"
                    >
                      {group.label}
                    </Text>
                    {subtitle ? (
                      <Text
                        textRole="footnote"
                        numberOfLines={1}
                        ellipsizeMode="middle"
                        className="text-foreground-muted"
                      >
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                  <SymbolView
                    name="chevron.right"
                    size={16}
                    tintColorClassName="accent-chevron"
                    type="monochrome"
                    weight="semibold"
                  />
                </View>
              </RowPressable>
            </View>
          );
        })}
      </SettingsSection>
    </View>
  );
}
