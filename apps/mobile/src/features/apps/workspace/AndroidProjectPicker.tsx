/**
 * [INPUT]: Project list scopes, empty/scratch state, search state, and selection callbacks.
 * [OUTPUT]: Full-bleed iOS-aligned Android Choose project screen without the 28dp ScreenContent frame.
 * [POS]: Extracted Android presentation for NewTaskRouteScreen, matching Bottega's SettingsAppBar and grouped card style.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { StackActions, useNavigation } from "@react-navigation/native";
import { part, plural, T, useGT } from "gt-react-native";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ScreenScrollView as ScrollView } from "../../../components/ui/ScreenScrollView";
import { cn } from "../../../lib/cn";
import type { HomeProjectScope } from "../../home/homeThreadList";
import { getProjectScopeSelectionTarget } from "../../threads/new-task-project-selection";
import { IOS_SETTINGS_GROUP_RADIUS } from "../settings/iosSettingsStyle";
import { SettingsAppBar } from "../settings/SettingsAppBar";

export function isAndroidProjectPickerEnabled(): boolean {
  return Platform.OS === "android";
}

export interface AndroidProjectPickerProps {
  readonly title: string;
  readonly subtitle: string | null;
  readonly canAddProject: boolean;
  readonly searchText: string;
  readonly onSearchTextChange: (text: string) => void;
  readonly showScratchRow: boolean;
  readonly canStartScratch: boolean;
  readonly onStartScratch: () => void;
  readonly listScopes: ReadonlyArray<HomeProjectScope>;
  readonly visibleScopes: ReadonlyArray<HomeProjectScope>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly selectionDisabled: boolean;
  readonly emptyState: {
    readonly title: string;
    readonly detail: string;
    readonly loading: boolean;
  };
  readonly onChooseProject: (project: EnvironmentProject) => void;
}

export function AndroidProjectPicker(props: AndroidProjectPickerProps) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.getParent()?.goBack();
  };
  const scratchTitle = gt`No project`;
  const scratchSubtitle = gt`Start a task without a project`;

  return (
    <View collapsable={false} className="flex-1 bg-screen">
      <SettingsAppBar
        title={props.title}
        subtitle={props.subtitle ?? undefined}
        hideBottomBorder
        matchSearchSurface
        onBack={goBack}
        actions={
          props.canAddProject
            ? [
                {
                  accessibilityLabel: gt`Add project`,
                  icon: "plus",
                  onPress: () => navigation.dispatch(StackActions.push("AddProject")),
                },
              ]
            : []
        }
        search={{
          value: props.searchText,
          onChangeText: props.onSearchTextChange,
          placeholder: gt`Search projects`,
        }}
      />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1"
        contentContainerStyle={{
          gap: 12,
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 16,
          paddingTop: 12,
        }}
      >
        {props.showScratchRow ? (
          <View
            collapsable={false}
            className="overflow-hidden bg-grouped-card"
            style={{ borderRadius: IOS_SETTINGS_GROUP_RADIUS }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[scratchTitle, scratchSubtitle].join(", ")}
              disabled={!props.canStartScratch}
              onPress={props.onStartScratch}
              className={cn(
                "flex-row items-center gap-3 bg-grouped-card px-4 py-3.5",
                !props.canStartScratch && "opacity-45",
              )}
            >
              <View className="h-7 w-7 items-center justify-center">
                <SymbolView
                  name="text.bubble"
                  size={18}
                  tintColorClassName="accent-icon-muted"
                  type="monochrome"
                />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-base font-t3-bold leading-snug">{scratchTitle}</Text>
                <Text className="text-xs leading-snug text-foreground-muted" numberOfLines={1}>
                  {scratchSubtitle}
                </Text>
              </View>
              <SymbolView
                name="chevron.right"
                size={14}
                tintColorClassName="accent-chevron"
                type="monochrome"
              />
            </Pressable>
          </View>
        ) : null}

        {props.listScopes.length === 0 ? (
          <View
            collapsable={false}
            className="items-center gap-3 bg-grouped-card px-6 py-8"
            style={{ borderRadius: IOS_SETTINGS_GROUP_RADIUS }}
          >
            {props.emptyState.loading ? (
              <AppActivityIndicator colorClassName="accent-icon-muted" />
            ) : null}
            <Text className="text-center text-lg font-t3-bold text-foreground">
              {props.emptyState.title}
            </Text>
            <Text className="text-center text-sm leading-normal text-foreground-muted">
              {props.emptyState.detail}
            </Text>
            {!props.canAddProject ? (
              <View className="mt-1">
                <Button
                  label={gt`Add environment`}
                  tone="primary"
                  onPress={() => navigation.navigate("ConnectionsNew")}
                />
              </View>
            ) : (
              <>
                <View className="mt-1">
                  <Button
                    label={gt`Add new project`}
                    tone="primary"
                    onPress={() => navigation.dispatch(StackActions.push("AddProject"))}
                  />
                </View>
                {props.canStartScratch ? (
                  <View>
                    <Button
                      label={gt`Start without a project`}
                      tone="secondary"
                      onPress={props.onStartScratch}
                    />
                  </View>
                ) : null}
              </>
            )}
          </View>
        ) : props.visibleScopes.length === 0 ? (
          <View className="items-center gap-2 px-6 py-8">
            <Text className="text-center text-lg font-t3-bold text-foreground">
              <T>No matching projects</T>
            </Text>
            <Text className="text-center text-sm leading-normal text-foreground-muted">
              <T>Try a different project name or workspace path.</T>
            </Text>
          </View>
        ) : (
          <View
            collapsable={false}
            className="overflow-hidden bg-grouped-card"
            style={{ borderRadius: IOS_SETTINGS_GROUP_RADIUS }}
          >
            {props.visibleScopes.map((scope, scopeIndex) => {
              const hasMultipleProjects = scope.projects.length > 1;
              const selectionTarget = getProjectScopeSelectionTarget(
                scope,
                props.selectedEnvironmentId,
                props.connectedEnvironmentIds,
              );
              const rowSubtitle = hasMultipleProjects
                ? gt`${plural({ count: scope.projects.length }, { other: part`${{ count: scope.projects.length }} workspaces` })}`
                : selectionTarget.workspaceRoot;
              return (
                <View
                  key={scope.key}
                  className={cn(scopeIndex > 0 && "border-t border-border-subtle")}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={[scope.title, rowSubtitle].filter(Boolean).join(", ")}
                    disabled={props.selectionDisabled}
                    onPress={() => props.onChooseProject(selectionTarget)}
                    className="flex-row items-center gap-3 bg-grouped-card px-4 py-3.5"
                  >
                    <View className="h-7 w-7 items-center justify-center">
                      <ProjectFavicon
                        environmentId={scope.representative.environmentId}
                        faviconPath={scope.representative.faviconPath}
                        projectIcon={scope.representative.projectIcon}
                        size={20}
                        projectTitle={scope.representative.title}
                        workspaceRoot={scope.representative.workspaceRoot}
                        fallbackProjects={groupIconFallbacks(scope.projects, scope.representative)}
                      />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="text-base font-t3-bold leading-snug">{scope.title}</Text>
                      <Text
                        className="text-xs leading-snug text-foreground-muted"
                        ellipsizeMode="middle"
                        numberOfLines={1}
                      >
                        {rowSubtitle}
                      </Text>
                    </View>
                    <SymbolView
                      name="chevron.right"
                      size={14}
                      tintColorClassName="accent-chevron"
                      type="monochrome"
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
