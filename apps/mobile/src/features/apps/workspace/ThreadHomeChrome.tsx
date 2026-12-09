/**
 * [INPUT]: The desktop wordmark, workspace scope, navigation actions, and mobile theme.
 * [OUTPUT]: The workspace wordmark, Android list header with badged filter trigger, and floating actions.
 * [POS]: Draws the thread workspace chrome in compact and expanded windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { part, plural, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Image, Platform, Pressable, View, type ViewStyle } from "react-native";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { cn } from "../../../lib/cn";
import {
  THREAD_SIDEBAR_INSET,
  ANDROID_WORKSPACE_HEADER_ICON_SIZE,
  WORKSPACE_PANEL_GUTTER,
} from "../../../lib/designTokens";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
  useEnabledNavigationTabs,
} from "../../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { useWorkspaceProjectCatalog } from "../WorkspaceProjects";
import { ThreadFilterSheet } from "./ThreadFilterSheet";
import { threadFilterBadgeValue, type ThreadFilterState } from "./threadFilterSheet.logic";
import { ANDROID_HOME_DOCK_CLEARANCE } from "./androidHomeDock.logic";
import { AndroidHomeDock } from "./AndroidHomeDock";

const wordmark = require("../../../../../web/src/bottega/sidebar/wordmark.png");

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

function ThreadWorkspaceWordmark(props: {
  readonly accessibilityRole: "button" | "header";
  readonly maxWidth?: number;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();

  return (
    <View
      accessible
      accessibilityRole={props.accessibilityRole}
      accessibilityLabel={gt`Bottega, Threads`}
      className="min-h-11 justify-center"
    >
      <Image
        source={wordmark}
        resizeMode="contain"
        style={{
          width: Math.min(83, props.maxWidth ?? 83),
          height: 31,
          tintColor: colors["--color-drawer-foreground"],
        }}
      />
    </View>
  );
}

export function ThreadWorkspaceBrand(props: {
  readonly onOpenEnvironments: () => void;
  readonly onOpenProjects?: (() => void) | undefined;
  readonly maxWidth?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const tabs = useEnabledNavigationTabs();
  const selectTab = useSelectWorkspaceTab();
  const openCatalog = useWorkspaceProjectCatalog();
  const openProjects = props.onOpenProjects ?? openCatalog;
  // bottega: Keep extra workspace sections outside the four-tab home dock reachable from the iOS brand menu.
  const workspaceSections = [
    ...(openProjects
      ? [
          {
            id: "projects",
            title: gt`Projects and Apps`,
            image: "square.grid.2x2",
            select: openProjects,
          },
        ]
      : []),
    ...tabs
      .filter((tab) => tab !== "threads" && tab !== "pullRequests" && tab !== "issues")
      .map((tab) => ({
        id: tab,
        title: m(WORKSPACE_TAB_LABELS[tab]),
        image: NAVIGATION_TAB_ICONS[tab],
        select: () => selectTab(tab),
      })),
    {
      id: "connections",
      title: gt`Connections`,
      image: "desktopcomputer",
      select: props.onOpenEnvironments,
    },
  ];

  return (
    <Menu
      title={gt`Bottega, Threads`}
      actions={workspaceSections.map(({ id, title, image }) => ({ id, title, image }))}
      onPressAction={({ nativeEvent }) =>
        workspaceSections.find(({ id }) => id === nativeEvent.event)?.select()
      }
    >
      <ThreadWorkspaceWordmark accessibilityRole="button" maxWidth={props.maxWidth} />
    </Menu>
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
          <ThreadWorkspaceWordmark accessibilityRole="header" />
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
