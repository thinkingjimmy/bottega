/**
 * [INPUT]: Connected host App catalogs, feature flags, and workspace tab navigation.
 * [OUTPUT]: Mobile Apps Directory screen with featured Space card (replacing Base), real published project Apps, and Dev tools.
 * [POS]: Full-screen Apps directory reached from Home Dock long-press menus and workspace navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { PullRequestGlyph } from "../../pull-requests/pullRequestGlyphs";
import { SettingsAppBar } from "../settings/SettingsAppBar";
import { resolveInstalledAppDatasetRoute } from "./mobileAppData.logic";
import {
  collectPublishedDirectoryApps,
  resolveVisibleDeveloperApps,
} from "./mobileAppsDirectory.logic";
import { spaceBaseCatalogAtom, spaceInstalledAppsCatalogAtom } from "./spaceAdapter";
import { SpaceBrandIcon } from "./SpaceArtwork";

export function MobileAppsDirectoryScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const top = useBarOverlap();
  const { colorScheme } = useControlTheme();
  const selectWorkspaceTab = useSelectWorkspaceTab();
  const catalogState = useAtomValue(spaceBaseCatalogAtom);
  const installedAppsState = useAtomValue(spaceInstalledAppsCatalogAtom);
  const isDark = colorScheme === "dark";

  const publishedApps = collectPublishedDirectoryApps(catalogState.catalogs);
  const installedApps = installedAppsState.items;
  const developerApps = resolveVisibleDeveloperApps(isHidden);

  const spaceCoverBg = isDark ? "rgba(45, 85, 178, 0.14)" : "rgba(45, 85, 178, 0.06)";
  const spaceCoverBorder = isDark ? "rgba(84, 132, 238, 0.30)" : "rgba(45, 85, 178, 0.18)";

  const openDeveloperTab = (tab: "pullRequests" | "issues") => {
    selectWorkspaceTab(tab);
  };

  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: top }}>
      <SettingsAppBar title={gt`Apps`} onBack={() => navigation.goBack()} />

      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-4 pt-2"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 28, 40) }}
      >
        {/* Workspace Section: Space replaces Base (no Pin button, no fictional sample apps) */}
        <View className="gap-2">
          <AppText className="px-1 text-xs font-t3-semibold text-foreground-muted">
            {gt`Workspace`}
          </AppText>

          <View
            style={{
              borderRadius: 20,
              borderWidth: 1,
              borderColor: spaceCoverBorder,
              backgroundColor: spaceCoverBg,
              padding: 16,
              gap: 14,
            }}
          >
            <Pressable
              testID="mobile-apps-space-detail-entry"
              accessibilityRole="button"
              accessibilityLabel={gt`Space`}
              onPress={() => navigation.navigate("BottegaSpaceDetail")}
              className="flex-row items-center gap-3 active:opacity-75"
            >
              <SpaceBrandIcon size="md" />
              <View className="min-w-0 flex-1 gap-0.5">
                <AppText className="text-[17px] font-t3-semibold text-foreground">
                  {gt`Space`}
                </AppText>
                <AppText className="text-xs text-foreground-muted" numberOfLines={2}>
                  {gt`Create and manage Base tables and local artifacts`}
                </AppText>
              </View>
              <SymbolView
                name="chevron.right"
                size={13}
                tintColorClassName="accent-foreground-muted"
              />
            </Pressable>

            <Pressable
              testID="mobile-apps-open-space-button"
              accessibilityRole="button"
              accessibilityLabel={gt`Open Space`}
              onPress={() => selectWorkspaceTab("space")}
              style={{
                minHeight: 44,
                borderRadius: 11,
                backgroundColor: "#2d55b2",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                paddingHorizontal: 16,
              }}
              className="active:opacity-85"
            >
              <AppText className="text-sm font-t3-semibold text-white">{gt`Open Space`}</AppText>
              <SymbolView name="arrow.right" size={14} tintColor="#ffffff" type="monochrome" />
            </Pressable>
          </View>

          {publishedApps.length > 0 ? (
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {publishedApps.map((app, index) => (
                <Pressable
                  key={app.key}
                  testID={`mobile-apps-published-${app.projectId}-${app.appId}`}
                  accessibilityRole="button"
                  accessibilityLabel={app.name}
                  onPress={() =>
                    navigation.navigate("BottegaApp", {
                      environmentId: app.environmentId,
                      projectId: app.projectId,
                      appId: app.appId,
                      projectName: app.projectName,
                      appName: app.name,
                    })
                  }
                  className={
                    index > 0
                      ? "min-h-[58px] flex-row items-center gap-3 border-t border-border px-3.5 py-3 active:bg-subtle"
                      : "min-h-[58px] flex-row items-center gap-3 px-3.5 py-3 active:bg-subtle"
                  }
                >
                  <View className="size-[34px] shrink-0 items-center justify-center rounded-[9px] bg-subtle">
                    <SymbolView
                      name="macwindow"
                      size={17}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <AppText numberOfLines={1} className="text-sm font-t3-semibold text-foreground">
                      {app.name}
                    </AppText>
                    <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                      {app.description
                        ? `${app.projectName} · ${app.description}`
                        : app.projectName}
                    </AppText>
                  </View>
                  <SymbolView
                    name="chevron.right"
                    size={13}
                    tintColorClassName="accent-foreground-muted"
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        {/* Installed Apps Section: opens saved data in Bottega's native Space viewer without running external scripts */}
        {installedApps.length > 0 ? (
          <View className="gap-2">
            <AppText className="px-1 text-xs font-t3-semibold text-foreground-muted">
              {gt`Installed`}
            </AppText>
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {installedApps.map((entry, index) => (
                <Pressable
                  key={entry.key}
                  testID={`mobile-apps-installed-${entry.app.installationId}`}
                  accessibilityRole="button"
                  accessibilityLabel={entry.app.name}
                  onPress={() =>
                    navigation.navigate("BottegaAppData", resolveInstalledAppDatasetRoute(entry))
                  }
                  className={
                    index > 0
                      ? "min-h-[58px] flex-row items-center gap-3 border-t border-border px-3.5 py-3 active:bg-subtle"
                      : "min-h-[58px] flex-row items-center gap-3 px-3.5 py-3 active:bg-subtle"
                  }
                >
                  <View className="size-[34px] shrink-0 items-center justify-center rounded-[9px] bg-subtle">
                    <SymbolView
                      name={entry.app.icon === "globe" ? "globe" : "macwindow"}
                      size={17}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <View className="flex-row items-center gap-1.5">
                      <AppText
                        numberOfLines={1}
                        className="text-sm font-t3-semibold text-foreground"
                      >
                        {entry.app.name}
                      </AppText>
                      <AppText className="text-[11px] text-foreground-muted">
                        {`v${entry.app.version}`}
                      </AppText>
                    </View>
                    <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                      {entry.app.dataUnavailable
                        ? gt`Dataset unavailable`
                        : gt`View saved data · ${entry.app.repo}`}
                    </AppText>
                  </View>
                  <SymbolView
                    name="chevron.right"
                    size={13}
                    tintColorClassName="accent-foreground-muted"
                  />
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* Dev Section: Pull Requests & Issues */}
        {developerApps.length > 0 ? (
          <View className="gap-2">
            <AppText className="px-1 text-xs font-t3-semibold text-foreground-muted">
              {gt`Dev`}
            </AppText>
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {developerApps.map((entry, index) => {
                const isPr = entry === "pullRequests";
                const title = isPr
                  ? gt`Pull Requests`
                  : gt({ context: "screen title, list of issues" })`Issues`;
                const subtitle = isPr
                  ? gt`Review pull requests across your projects`
                  : gt`Find and track issues across your projects`;
                const badgeBg = isPr ? "#5241b6" : "#126f62";
                const icon = isPr ? PullRequestGlyph.pullRequest : "git.issue";

                return (
                  <Pressable
                    key={entry}
                    testID={`mobile-apps-dev-${entry}`}
                    accessibilityRole="button"
                    accessibilityLabel={title}
                    onPress={() => openDeveloperTab(entry)}
                    className={
                      index > 0
                        ? "min-h-[58px] flex-row items-center gap-3 border-t border-border px-3.5 py-3 active:bg-subtle"
                        : "min-h-[58px] flex-row items-center gap-3 px-3.5 py-3 active:bg-subtle"
                    }
                  >
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 9,
                        backgroundColor: badgeBg,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <SymbolView name={icon} size={16} tintColor="#ffffff" type="monochrome" />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <AppText className="text-sm font-t3-semibold text-foreground">
                        {title}
                      </AppText>
                      <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                        {subtitle}
                      </AppText>
                    </View>
                    <SymbolView
                      name="chevron.right"
                      size={13}
                      tintColorClassName="accent-foreground-muted"
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </ScreenScrollView>
    </View>
  );
}
