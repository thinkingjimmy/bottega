/**
 * [INPUT]: Mobile Space pin preference, navigation stack, and theme context.
 * [OUTPUT]: Mobile Space App Detail screen mirroring PR Detail anatomy (header, Open/Pin actions, preview card, requirements).
 * [POS]: Opened from the Space card on the mobile Apps directory page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { SettingsAppBar } from "../settings/SettingsAppBar";
import { SpaceBrandIcon, SpaceCreationTileArtwork } from "./SpaceArtwork";
import { spaceTilePalette } from "./spaceScreen.logic";

const PREVIEW_KINDS = ["base", "docs", "slides", "design"] as const;

export function SpaceAppDetailScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const selectWorkspaceTab = useSelectWorkspaceTab();
  const insets = useSafeAreaInsets();
  const top = useBarOverlap();
  const { colorScheme } = useControlTheme();
  const isDark = colorScheme === "dark";

  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const preferencesReady = AsyncResult.isSuccess(preferencesResult) && !preferencesResult.waiting;
  const pinned = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.spacePinned === true
    : false;

  const frameBg = isDark ? "#1d2842" : "#e7eefc";
  const frameFg = isDark ? "#eef4ff" : "#1b2c4e";
  const basePalette = spaceTilePalette("base", isDark);
  const designPalette = spaceTilePalette("design", isDark);

  const togglePin = () => {
    void savePreferences({ spacePinned: !pinned });
  };

  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: top }}>
      <SettingsAppBar title={gt`App details`} onBack={() => navigation.goBack()} />

      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 px-4 pt-3"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 28, 40) }}
      >
        {/* Header: Mirrors PR AppListingHeader */}
        <View className="gap-3.5">
          <View className="flex-row items-center gap-3.5">
            <SpaceBrandIcon size="lg" />
            <View className="min-w-0 flex-1 gap-1">
              <AppText className="text-[22px] font-t3-bold text-foreground">{gt`Space`}</AppText>
              <AppText className="text-[13px] leading-[19px] text-foreground-muted">
                {gt`Create and manage Base tables and local artifacts across projects.`}
              </AppText>
            </View>
          </View>

          <View className="flex-row items-center gap-2.5">
            <Pressable
              testID="space-detail-open-button"
              accessibilityRole="button"
              accessibilityLabel={gt`Open`}
              onPress={() => selectWorkspaceTab("space")}
              style={{
                flex: 1,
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
              <AppText className="text-sm font-t3-semibold text-white">{gt`Open`}</AppText>
              <SymbolView name="arrow.right" size={14} tintColor="#ffffff" type="monochrome" />
            </Pressable>

            <Pressable
              testID="space-detail-pin-toggle"
              accessibilityRole="button"
              accessibilityLabel={pinned ? gt`Remove pin` : gt`Add to sidebar`}
              accessibilityState={{ selected: pinned, disabled: !preferencesReady }}
              disabled={!preferencesReady}
              onPress={togglePin}
              className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-[11px] border border-border bg-surface px-3.5 active:opacity-75"
            >
              <SymbolView
                name={pinned ? "pin.slash" : "pin"}
                size={14}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
              <AppText className="text-[13px] font-t3-medium text-foreground">
                {pinned ? gt`Remove pin` : gt`Add to sidebar`}
              </AppText>
            </Pressable>
          </View>
        </View>

        {/* Preview Section with Sample Data */}
        <View className="gap-2.5">
          <View className="flex-row items-baseline justify-between">
            <AppText className="text-base font-t3-semibold text-foreground">{gt`Preview`}</AppText>
            <AppText className="text-[11px] text-foreground-muted">{gt`Sample data`}</AppText>
          </View>

          <View
            style={{
              borderRadius: 16,
              padding: 14,
              backgroundColor: frameBg,
              gap: 10,
            }}
          >
            <View className="gap-0.5">
              <AppText style={{ color: frameFg }} className="text-sm font-t3-semibold">
                {gt`Unified creation across projects`}
              </AppText>
              <AppText style={{ color: frameFg, opacity: 0.82 }} className="text-xs">
                {gt`Manage Base and 8 artifact types in one place with filters and trash.`}
              </AppText>
            </View>

            <View className="gap-2 rounded-[11px] border border-border bg-surface p-2.5">
              <View className="flex-row gap-1.5">
                {PREVIEW_KINDS.map((kind) => (
                  <View key={kind} className="flex-1">
                    <SpaceCreationTileArtwork
                      kind={kind}
                      isDark={isDark}
                      iconSize={17}
                      radius={7}
                    />
                  </View>
                ))}
              </View>

              <View className="flex-row items-center justify-between rounded-[7px] border border-border bg-subtle px-2.5 py-2">
                <AppText className="text-xs font-t3-medium text-foreground">
                  {gt`Release roadmap`}
                </AppText>
                <AppText
                  style={{ color: basePalette.ink }}
                  className="text-[10px] font-t3-semibold"
                >
                  {gt`Base`}
                </AppText>
              </View>

              <View className="flex-row items-center justify-between rounded-[7px] border border-border bg-subtle px-2.5 py-2">
                <AppText className="text-xs font-t3-medium text-foreground">
                  {gt`Product prototype`}
                </AppText>
                <AppText
                  style={{ color: designPalette.ink }}
                  className="text-[10px] font-t3-semibold"
                >
                  {gt`Design`}
                </AppText>
              </View>
            </View>
          </View>
        </View>

        {/* Requirements Section */}
        <View className="gap-1.5 border-t border-border pt-4">
          <AppText className="text-[15px] font-t3-semibold text-foreground">
            {gt`Requirements`}
          </AppText>
          <AppText className="text-[13px] leading-5 text-foreground-muted">
            {gt`Works with any connected Bottega host. Base tables are stored in local project SQLite databases and Open Artifact works are stored locally; deleted items move to trash with undo support.`}
          </AppText>
        </View>
      </ScreenScrollView>
    </View>
  );
}
