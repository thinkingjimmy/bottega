/**
 * [INPUT]: The thread surface source, close callback, and surface selection handler.
 * [OUTPUT]: A cross-platform native sheet launching dedicated full-screen surfaces and thread resources on portrait phones.
 * [POS]: Uses shared Sheet chrome on iOS (matching ThreadFilterSheet) and preserves fit-to-contents 28dp rounded FormSheet on Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useFocusEffect } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useCallback, useState } from "react";
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet } from "react-native-screens";
import { useResolveClassNames } from "uniwind";

import { SymbolView } from "../../../../components/ui/AppSymbol";
import { AppText } from "../../../../components/ui/AppText";
import { BottomSheetContext } from "../../../../components/ui/BottomSheetContext";
import { ListSection } from "../../../../components/ui/ListSection";
import { RoutedFormSheetContext } from "../../../../components/ui/RoutedFormSheetContext";
import { RowPressable } from "../../../../components/ui/RowPressable";
import { Sheet } from "../../../../components/ui/Sheet";
import { cn } from "../../../../lib/cn";
import { NativeScrollView } from "../../../../native/NativeScrollViewMarker";
import {
  IOS_SETTINGS_GROUP_RADIUS,
  IosSettingsStyleContext,
} from "../../settings/iosSettingsStyle";
import { AndroidCenteredSheetHeader } from "../AndroidCenteredSheetHeader";
import { createSheetDismissCoordinator } from "../thread-details/threadDetailsSheet.logic";
import {
  filterLauncherMoreItems,
  supportsMobileBaseTableList,
  type ThreadInspectorOverviewItem,
  type ThreadInspectorSurface,
} from "./threadInspectorOverview.logic";
import { CompactLauncherResourceSections } from "./ThreadInspectorResourceSections";
import {
  useThreadInspectorOverviewItems,
  type ThreadInspectorOverviewSource,
} from "./useThreadInspectorOverviewItems";
import { useThreadInspectorResources } from "./useThreadInspectorResources";

const ICON_TILE_SIZE = 17;
/** Aligns row hairlines with text after px-4 (16px) + size-8 tile (32px) + gap-3 (12px). */
const LAUNCHER_ROW_SEPARATOR_INSET = 60;

function DisclosureChevron() {
  return (
    <SymbolView
      name="chevron.right"
      size={14}
      type="monochrome"
      weight="semibold"
      tintColorClassName="accent-chevron"
    />
  );
}

function LauncherSheetRow(props: {
  readonly item: ThreadInspectorOverviewItem;
  readonly separated: boolean;
  readonly rippleColor: string | undefined;
  readonly onPress: () => void;
}) {
  const { item } = props;
  return (
    <>
      {props.separated ? (
        <View
          pointerEvents="none"
          className="bg-foreground/10"
          style={{
            height: StyleSheet.hairlineWidth,
            marginStart: LAUNCHER_ROW_SEPARATOR_INSET,
          }}
        />
      ) : null}
      <RowPressable
        testID={`thread-inspector-launcher-${item.key}`}
        accessibilityRole="button"
        accessibilityLabel={[item.label, item.detail].filter(Boolean).join(", ")}
        android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
        onPress={props.onPress}
      >
        <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5">
          <View
            className="size-8 shrink-0 items-center justify-center rounded-[9px] bg-foreground/[0.08]"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <SymbolView
              name={item.icon}
              size={ICON_TILE_SIZE}
              type="monochrome"
              weight="medium"
              tintColorClassName="accent-icon"
            />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText textRole="body" className="font-t3-medium text-foreground" numberOfLines={1}>
              {item.label}
            </AppText>
            {item.detail ? (
              <AppText
                textRole="footnote"
                className={cn(
                  item.detailTone === "live"
                    ? "font-t3-medium text-adaptive-emerald-700-300"
                    : "text-foreground-muted",
                )}
                numberOfLines={1}
              >
                {item.detail}
              </AppText>
            ) : null}
          </View>
          <DisclosureChevron />
        </View>
      </RowPressable>
    </>
  );
}

export function ThreadInspectorLauncherSheet(
  props: ThreadInspectorOverviewSource & {
    readonly onOpen: (surface: ThreadInspectorSurface) => void;
    readonly onClose: () => void;
  },
) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const android = Platform.OS === "android";
  const containerStyle = useResolveClassNames("bg-sheet-solid");
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const rippleColor =
    typeof rippleStyle.backgroundColor === "string" ? rippleStyle.backgroundColor : undefined;
  const { onClose, onOpen } = props;

  const [sheetOpen, setSheetOpen] = useState(true);
  const [coordinator] = useState(createSheetDismissCoordinator);
  const dismiss = () => setSheetOpen(false);
  const scheduleAction = (action: () => void) => {
    coordinator.schedule(action, () => setSheetOpen(false));
  };
  const select = (surface: ThreadInspectorSurface) => {
    scheduleAction(() => onOpen(surface));
  };
  const handleClosed = () => {
    coordinator.settle(onClose);
  };

  useFocusEffect(useCallback(() => onClose, [onClose]));

  const items = useThreadInspectorOverviewItems(props);
  const resources = useThreadInspectorResources(props, {
    supportsInspectorColumn: false,
    onOpenSurface: select,
    scheduleAction,
  });
  const remainingItems = resources.hasAny
    ? filterLauncherMoreItems(items, {
        hasExpandedAgents: resources.subagentRows.length > 0,
        hasExpandedDevices: resources.devices.length > 0,
      })
    : items;
  const [iosInitialDetent] = useState(() =>
    resources.hasAny ? 0.72 : remainingItems.length <= 2 ? 0.34 : 0.44,
  );
  const title = gt`Open a surface`;
  const contentContainerClassName = resources.hasAny ? "gap-4.5 pt-1" : "px-4 pt-1";
  const body = (
    <>
      {resources.hasAny ? (
        <CompactLauncherResourceSections
          environmentId={props.environmentId}
          resources={resources}
          showAllBase={supportsMobileBaseTableList(width)}
          rippleColor={rippleColor}
          onOpenAllSubagents={() => select("agents")}
        />
      ) : null}
      {remainingItems.length > 0 ? (
        <View className={resources.hasAny ? "gap-2 px-4" : undefined}>
          {resources.hasAny ? (
            <AppText className="px-1.5 text-xs font-t3-medium text-foreground-muted">
              {gt`More surfaces`}
            </AppText>
          ) : null}
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {remainingItems.map((item, index) => (
              <LauncherSheetRow
                key={item.key}
                item={item}
                separated={index > 0}
                rippleColor={rippleColor}
                onPress={() => select(item.key)}
              />
            ))}
          </ListSection>
        </View>
      ) : null}
    </>
  );

  if (android) {
    return (
      <FormSheet
        isOpen={sheetOpen}
        detents="fitToContents"
        prefersGrabberVisible={false}
        prefersHorizontalBars
        preferredCornerRadius={28}
        nativeContainerStyle={containerStyle}
        onDismiss={handleClosed}
        onNativeDismiss={handleClosed}
      >
        <BottomSheetContext value>
          <RoutedFormSheetContext value={false}>
            <View collapsable={false} className="bg-sheet-solid">
              <AndroidCenteredSheetHeader title={title} onClose={dismiss} />
              <IosSettingsStyleContext value>
                <ScrollView
                  testID="thread-inspector-launcher-sheet"
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  className="grow-0 shrink"
                  style={{ maxHeight: height * (resources.hasAny ? 0.84 : 0.78) }}
                  contentContainerClassName={contentContainerClassName}
                  contentContainerStyle={{ paddingBottom: 16 }}
                >
                  {body}
                </ScrollView>
              </IosSettingsStyleContext>
            </View>
          </RoutedFormSheetContext>
        </BottomSheetContext>
      </FormSheet>
    );
  }

  return (
    <Sheet
      title={title}
      headerStyle="centered-close"
      open={sheetOpen}
      initialDetent={iosInitialDetent}
      onClose={handleClosed}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          testID="thread-inspector-launcher-sheet"
          className="flex-1"
          nestedScrollEnabled
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName={contentContainerClassName}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          {body}
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}
