/**
 * [INPUT]: WorkspaceWordmark, pinned header anchor registry, thread filter state, navigation actions, and mobile theme.
 * [OUTPUT]: The static workspace wordmark (with iOS header anchor registration), Android list header with badged filter trigger, and floating actions.
 * [POS]: Draws the thread workspace chrome in compact and expanded windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { part, plural, useGT } from "gt-react-native";
import { useCallback, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, View, type ViewStyle } from "react-native";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { cn } from "../../../lib/cn";
import {
  THREAD_SIDEBAR_INSET,
  ANDROID_WORKSPACE_HEADER_ICON_SIZE,
  WORKSPACE_PANEL_GUTTER,
} from "../../../lib/designTokens";
import { registerIosThreadsHeaderBrand } from "../space/pinnedHeaderAnchor";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { ThreadFilterSheet } from "./ThreadFilterSheet";
import { threadFilterBadgeValue, type ThreadFilterState } from "./threadFilterSheet.logic";
import { ANDROID_HOME_DOCK_CLEARANCE } from "./androidHomeDock.logic";
import { AndroidHomeDock } from "./AndroidHomeDock";
import { WorkspaceWordmark } from "./WorkspaceWordmark";

function HeaderButton(props: {
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly badge?: string | undefined;
  readonly testID?: string;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="relative size-12 items-center justify-center rounded-lg active:bg-subtle"
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={ANDROID_WORKSPACE_HEADER_ICON_SIZE}
        tintColorClassName="accent-icon"
      />
      {props.badge ? (
        <View
          pointerEvents="none"
          className="absolute top-1.5 right-1.5 h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-drawer bg-primary px-1"
        >
          <AppText
            allowFontScaling={false}
            className="text-[10px] leading-3 font-t3-bold tabular-nums text-primary-foreground"
          >
            {props.badge}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

export function ThreadWorkspaceBrand(props: {
  readonly maxWidth?: number;
  readonly registerPinnedHeaderAnchor?: boolean;
}) {
  const gt = useGT();
  const cleanupRef = useRef<(() => void) | null>(null);
  const shouldRegister = Platform.OS === "ios" && props.registerPinnedHeaderAnchor !== false;
  const bindAnchor = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      cleanupRef.current?.();
      cleanupRef.current = shouldRegister ? registerIosThreadsHeaderBrand(node) : null;
    },
    [shouldRegister],
  );

  return (
    <View
      ref={shouldRegister ? bindAnchor : undefined}
      collapsable={shouldRegister ? false : undefined}
      accessible
      accessibilityRole="header"
      accessibilityLabel={gt`Bottega, Threads`}
      className="min-h-11 justify-center"
    >
      <WorkspaceWordmark maxWidth={props.maxWidth} />
    </View>
  );
}

export function AndroidThreadHomeHeader(props: {
  readonly filter: ThreadFilterState;
  readonly onSearch: () => void;
  readonly onOpenEnvironments: () => void;
}) {
  const gt = useGT();
  const { layout } = useAdaptiveWorkspaceLayout();
  const { height: toolbarHeight, paddingTop } = useToolbarLayout();
  const [filterOpen, setFilterOpen] = useState(false);
  const badge = threadFilterBadgeValue(props.filter.activeCount);
  const filterLabel =
    props.filter.activeCount > 0
      ? gt`${plural(
          { count: props.filter.activeCount },
          {
            one: part`Filters, ${{ count: props.filter.activeCount }} active`,
            other: part`Filters, ${{ count: props.filter.activeCount }} active`,
          },
        )}`
      : gt`Filter threads`;

  return (
    <View
      className="bg-drawer"
      style={{
        paddingTop: paddingTop + (layout.usesSplitView ? WORKSPACE_PANEL_GUTTER : 0),
      }}
    >
      <View
        className="min-h-12 flex-row items-center pe-2"
        style={{
          paddingStart: THREAD_SIDEBAR_INSET,
          height: layout.usesSplitView ? toolbarHeight : undefined,
        }}
      >
        <View className="min-w-0 flex-1">
          <ThreadWorkspaceBrand />
        </View>
        {props.filter.hasChoices ? (
          <HeaderButton
            testID="workspace-thread-filter"
            label={filterLabel}
            icon="line.3.horizontal.decrease"
            badge={badge}
            onPress={() => setFilterOpen(true)}
          />
        ) : null}
        <HeaderButton label={gt`Search threads`} icon="magnifyingglass" onPress={props.onSearch} />
      </View>
      {filterOpen ? (
        <ThreadFilterSheet filter={props.filter} onClose={() => setFilterOpen(false)} />
      ) : null}
    </View>
  );
}

const FLOATING_CONTROL_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 2, blurRadius: 5, color: "rgba(0, 0, 0, 0.05)" },
    { offsetX: 0, offsetY: 5, blurRadius: 16, color: "rgba(0, 0, 0, 0.09)" },
  ],
} satisfies ViewStyle;

export const THREAD_FLOATING_CONTROLS_INSET = 12;
export const THREAD_HOME_ACTIONS_HEIGHT = ANDROID_HOME_DOCK_CLEARANCE;

export function useThreadFloatingControls() {
  const { colorScheme } = useControlTheme();
  // Android 9 added outset box shadows. Use an outline when the shadow would be missing.
  const raised =
    colorScheme === "light" && (Platform.OS === "ios" || Number(Platform.Version) >= 28);
  return {
    controlSurface: cn("rounded-full bg-card-alt", !raised && "border border-border"),
    controlShadow: raised ? FLOATING_CONTROL_SHADOW : undefined,
  };
}

export function ThreadHomeActions(props: {
  readonly bottom: number;
  readonly onNewThread: () => void;
  readonly onSettings: () => void;
  readonly canCompose: boolean;
}) {
  const selectTab = useSelectWorkspaceTab();
  return (
    <AndroidHomeDock
      selectedTab="threads"
      bottom={props.bottom}
      canCompose={props.canCompose}
      onSelectTab={(tab) => {
        if (tab === "settings") props.onSettings();
        else selectTab(tab);
      }}
      onNewThread={props.onNewThread}
    />
  );
}
