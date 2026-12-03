/**
 * [INPUT]: The desktop wordmark, workspace scope, navigation actions, and mobile theme.
 * [OUTPUT]: The workspace wordmark, project filter sheet, and floating actions, plus the Android list header.
 * [POS]: Draws the thread workspace chrome in compact and expanded windows.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Image, Platform, Pressable, ScrollView, View, type ViewStyle } from "react-native";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { Sheet } from "../../../components/ui/Sheet";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../../components/ui/menuActionItems";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { cn } from "../../../lib/cn";
import {
  THREAD_SIDEBAR_INSET,
  ANDROID_WORKSPACE_HEADER_ICON_SIZE,
  WORKSPACE_PANEL_GUTTER,
} from "../../../lib/designTokens";
import { ThreadEnvironmentFilters } from "../../home/ThreadListFilters";
import type { HomeProjectFilterChoice } from "../../home/home-list-filter-menu";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
  useEnabledNavigationTabs,
} from "../../layout/workspace/navigation-tabs";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { workspaceListFilterIcon } from "../../layout/workspace/WorkspaceListHeader.types";
import { useWorkspaceProjectCatalog } from "../WorkspaceProjects";

const wordmark = require("../../../../../web/src/bottega/sidebar/wordmark.png");

function HeaderButton(props: {
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="size-12 items-center justify-center rounded-lg active:bg-subtle"
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={ANDROID_WORKSPACE_HEADER_ICON_SIZE}
        tintColorClassName="accent-icon"
      />
    </Pressable>
  );
}

export function ThreadWorkspaceBrand(props: {
  readonly onOpenEnvironments: () => void;
  readonly onOpenProjects?: (() => void) | undefined;
  readonly maxWidth?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const { colors } = useControlTheme();
  const tabs = useEnabledNavigationTabs();
  const selectTab = useSelectWorkspaceTab();
  const openCatalog = useWorkspaceProjectCatalog();
  const openProjects = props.onOpenProjects ?? openCatalog;
  // bottega: The brand menu keeps the other workspace sections reachable from the two-action home.
  const workspaceSections = [
    ...(openProjects
      ? [
          {
            id: "projects",
            title: gt("Projects and Apps"),
            image: "square.grid.2x2",
            select: openProjects,
          },
        ]
      : []),
    ...tabs
      .filter((tab) => tab !== "threads")
      .map((tab) => ({
        id: tab,
        title: m(WORKSPACE_TAB_LABELS[tab]),
        image: NAVIGATION_TAB_ICONS[tab],
        select: () => selectTab(tab),
      })),
    {
      id: "connections",
      title: gt("Connections"),
      image: "desktopcomputer",
      select: props.onOpenEnvironments,
    },
  ];

  return (
    <Menu
      title={gt("Bottega, Threads")}
      actions={workspaceSections.map(({ id, title, image }) => ({ id, title, image }))}
      onPressAction={({ nativeEvent }) =>
        workspaceSections.find(({ id }) => id === nativeEvent.event)?.select()
      }
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={gt("Bottega, Threads")}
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
    </Menu>
  );
}

export function AndroidThreadHomeHeader(props: {
  readonly environments: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly kind: EnvironmentMachineKind | undefined;
  }>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly projectOptions: ReadonlyArray<HomeProjectFilterChoice>;
  readonly projectFiltered: boolean;
  readonly onSearch: () => void;
  readonly onOpenEnvironments: () => void;
}) {
  const gt = useGT();
  const { layout } = useAdaptiveWorkspaceLayout();
  const { height: toolbarHeight, paddingTop } = useToolbarLayout();
  const [filterOpen, setFilterOpen] = useState(false);
  const filterLabel = gt("Filter threads");
  const filterIcon = workspaceListFilterIcon(props.projectFiltered);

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
          <ThreadWorkspaceBrand onOpenEnvironments={props.onOpenEnvironments} />
        </View>
        {props.projectOptions.length > 0 ? (
          layout.usesSplitView ? (
            <Menu
              isAnchoredToRight
              title={filterLabel}
              actions={menuActionsFromAppBarItems(props.projectOptions)}
              onPressAction={({ nativeEvent }) =>
                findAppBarMenuItem(props.projectOptions, nativeEvent.event)?.onPress()
              }
            >
              <HeaderButton label={filterLabel} icon={filterIcon} />
            </Menu>
          ) : (
            <HeaderButton
              label={filterLabel}
              icon={filterIcon}
              onPress={() => setFilterOpen(true)}
            />
          )
        ) : null}
        <HeaderButton
          label={gt("Search threads")}
          icon="magnifyingglass"
          onPress={props.onSearch}
        />
      </View>
      <ThreadEnvironmentFilters
        environments={props.environments}
        selectedEnvironmentId={props.selectedEnvironmentId}
        onEnvironmentChange={props.onEnvironmentChange}
      />
      {filterOpen ? (
        <ThreadProjectFilterSheet
          choices={props.projectOptions}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}
    </View>
  );
}

export function ThreadProjectFilterSheet(props: {
  readonly choices: ReadonlyArray<HomeProjectFilterChoice>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  return (
    <Sheet title={gt("Filter threads")} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-1 px-3 pb-6"
        keyboardShouldPersistTaps="handled"
      >
        {props.choices.map((project) => (
          <Pressable
            key={project.id}
            accessibilityRole="button"
            accessibilityState={{ selected: project.selected === true }}
            className={cn(
              "min-h-12 flex-row items-center justify-between gap-3 rounded-xl px-3",
              project.selected && "bg-subtle",
            )}
            onPress={() => {
              props.onClose();
              project.onPress();
            }}
          >
            <AppText className="flex-1 text-sm text-foreground">{project.title}</AppText>
            {project.selected ? (
              <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
            ) : null}
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const FLOATING_CONTROL_SHADOW = {
  boxShadow: [
    { offsetX: 0, offsetY: 2, blurRadius: 5, color: "rgba(0, 0, 0, 0.05)" },
    { offsetX: 0, offsetY: 5, blurRadius: 16, color: "rgba(0, 0, 0, 0.09)" },
  ],
} satisfies ViewStyle;

export const THREAD_FLOATING_CONTROLS_INSET = 12;
export const THREAD_HOME_ACTIONS_HEIGHT = 48 + THREAD_FLOATING_CONTROLS_INSET + 8;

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
  const gt = useGT();
  const { controlSurface, controlShadow } = useThreadFloatingControls();
  const newThreadLabel = gt("New thread");
  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 z-10 flex-row items-center justify-between gap-2 px-3"
      style={{ bottom: props.bottom + THREAD_FLOATING_CONTROLS_INSET }}
    >
      <Pressable
        testID="thread-home-new-thread"
        accessibilityRole="button"
        accessibilityLabel={newThreadLabel}
        accessibilityState={{ disabled: !props.canCompose }}
        disabled={!props.canCompose}
        className={cn(
          "min-h-[48px] shrink flex-row items-center gap-2 rounded-full bg-primary px-4 active:opacity-75",
          !props.canCompose && "opacity-45",
        )}
        style={controlShadow}
        onPress={props.onNewThread}
      >
        <SymbolView
          name="square.and.pencil"
          size={17}
          tintColorClassName="accent-primary-foreground"
        />
        <AppText className="shrink font-t3-semibold text-primary-foreground" numberOfLines={1}>
          {newThreadLabel}
        </AppText>
      </Pressable>
      <Pressable
        testID="android-home-settings"
        accessibilityRole="button"
        accessibilityLabel={gt("Settings")}
        className={cn("size-[48px] items-center justify-center active:bg-subtle", controlSurface)}
        style={controlShadow}
        onPress={props.onSettings}
      >
        <SymbolView name="gearshape" size={18} tintColorClassName="accent-icon" />
      </Pressable>
    </View>
  );
}
