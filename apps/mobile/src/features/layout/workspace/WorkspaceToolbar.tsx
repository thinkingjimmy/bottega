/**
 * [INPUT]: The active workspace list, project choices, native bars, and Settings environment menu.
 * [OUTPUT]: Workspace search, filter, and navigation controls.
 * [POS]: Connects the workspace lists to the iOS toolbar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg, part, plural, useGT, useMessages } from "gt-react-native";
import { Toolbar } from "../../../components/ui/Toolbar";
import { useActiveNewTask } from "../../../state/active-new-task";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useFocusEffect, useIsFocused, useNavigationState } from "@react-navigation/native";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { isDuoDevice } from "../../../lib/device-type";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { createNativeHeaderMenu } from "../../../components/ui/nativeHeaderMenu.ios";
// bottega: Open the unified environment and project filter sheet from the header button.
import { ThreadFilterSheet } from "../../apps/workspace/ThreadFilterSheet";
import { threadFilterBadgeValue } from "../../apps/workspace/threadFilterSheet.logic";
// bottega: Share iOS dock compose ownership with the workspace dock and AppBar.
import { useIosDockOwnsCompose } from "../../apps/workspace/useIosWorkspaceTabBar";
import type { ThreadProjectFilter } from "../../home/HomeRouteScreen";
import { useSettingsEnvironmentMenu } from "../../settings/components/SettingsEnvironmentFilterHeader";
import type { SearchBarCommands } from "react-native-screens";

import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import {
  NativePrimaryColumnContext,
  NativeWorkspaceTabActivityContext,
} from "../../../native/v5-workspace-context";
import { useHardwareKeyboardCommand } from "../../keyboard/hardwareKeyboardCommands";
import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "../AdaptiveWorkspaceLayout";
import { useWorkspaceTabs } from "./WorkspaceTabsContext";
import { shouldRestoreNativeSearch } from "./workspace-tabs-state";
import { useSidebarWorkspaceTabs } from "./useSystemWorkspaceTabBar";
import { WorkspaceTabToolbarButtons } from "./WorkspaceSectionToolbar";
import { useWorkspaceCompose } from "./useWorkspaceCompose";
import { workspaceListFilterIcon } from "./WorkspaceListHeader.types";

const SEARCH_LABELS = {
  threads: msg("Search threads"),
  pullRequests: msg("Search pull requests"),
  issues: msg("Search issues"),
  settings: msg("Search settings"),
} as const;

export function WorkspaceToolbar(props: {
  readonly sidebar?: boolean;
  readonly threadProjectFilter?: ThreadProjectFilter | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { colors } = useControlTheme();
  const workspace = useWorkspaceTabs()!;
  const deviceType = useDeviceType();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const duoSearch = NATIVE_LIQUID_GLASS_SUPPORTED && isDuoDevice(deviceType);
  const bottomSearch = duoSearch && sidebarTabs !== "picker";
  const foldedSearch = deviceType === "duo-folded";
  // bottega: Omit toolbar compose whenever the workspace dock owns New chat.
  const compactDock = useIosDockOwnsCompose();
  const compose = useWorkspaceCompose();
  const activeNewTask = useActiveNewTask();
  const nativeToolbarCompose = foldedSearch && compose !== null && activeNewTask === null;
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const focused = useIsFocused();
  const { layout, togglePrimarySidebar } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const searchRef = useRef<SearchBarCommands>(null);
  const settingsMenu = useSettingsEnvironmentMenu();
  const [projectFilterOpen, setProjectFilterOpen] = useState(false);
  // The Settings list takes the selected tab's place, so search follows it.
  const selectedTab = workspace.settingsOpen ? "settings" : workspace.state.selectedTab;
  const tab = workspace.state.tabs[selectedTab];
  const searchLabel = m(SEARCH_LABELS[selectedTab === "workflows" ? "threads" : selectedTab]);
  const { isTabActive: isListTabActive } = workspace;
  // A retained tab slot stays mounted while another is shown.
  const isTabActive = (tab: typeof selectedTab) =>
    tab === "settings" ? tabActive : isListTabActive(tab);
  const primaryColumn = use(NativePrimaryColumnContext);
  // UIKit hosts integrated search outside the sidebar's sliding content.
  // Mount it after native appearance so it cannot precede the pane's reveal.
  const searchVisible = foldedSearch
    ? tab.searchMode !== "resting"
    : deviceType !== "duo-unfolded" || primaryColumn?.presented !== false;
  const enterSearch = useCallback(() => {
    workspace.dispatch({
      type: "scroll",
      tab: selectedTab,
      offset: workspace.getScrollOffset(selectedTab),
    });
    workspace.dispatch({ type: "search", tab: selectedTab });
    if (props.sidebar && !panes.primarySidebarVisible) togglePrimarySidebar();
  }, [workspace, selectedTab, props.sidebar, panes.primarySidebarVisible, togglePrimarySidebar]);
  const focusSearch = () => {
    if (!isTabActive(selectedTab)) return false;
    if (duoSearch || !NATIVE_LIQUID_GLASS_SUPPORTED) enterSearch();
    searchRef.current?.focus();
    return true;
  };
  const cancelSearch = () => workspace.cancelSearch(selectedTab);
  const searchFocused = () =>
    tab.searchMode === "resting"
      ? enterSearch()
      : workspace.dispatch({ type: "search", tab: selectedTab });
  useHardwareKeyboardCommand("focusSearch", focusSearch);
  // Home draws the Settings list under the `Settings` route, which holds navigation focus.
  const settingsListOnTop = useNavigationState(
    (state) => state.routes[state.index]?.name === "Settings",
  );
  // The sidebar remains visible while its detail owns navigation focus.
  const searchHostVisible = focused || settingsListOnTop || primaryColumn?.presented === true;
  const restoreSearch = () => {
    // A search cancelled while its screen was covered leaves its text in the native field.
    if (tab.searchMode === "resting") searchRef.current?.setText("");
    if (
      searchHostVisible &&
      searchVisible &&
      isTabActive(selectedTab) &&
      shouldRestoreNativeSearch(tab, duoSearch)
    ) {
      searchRef.current?.setText(tab.query);
      // Integrated search collapses to its button when its screen reappears,
      // which would hide the query that still filters the list.
      if (NATIVE_LIQUID_GLASS_SUPPORTED) {
        searchRef.current?.setActive(true);
        if (tab.searchMode === "active") searchRef.current?.focus();
      }
    }
  };
  useFocusEffect(
    useCallback(() => {
      const frame = requestAnimationFrame(restoreSearch);
      return () => cancelAnimationFrame(frame);
    }, [restoreSearch]),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- schedules a frame to restore the native search bar's text and focus when its tab becomes active
  useEffect(() => {
    if (!tabActive) return;
    const frame = requestAnimationFrame(restoreSearch);
    return () => cancelAnimationFrame(frame);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Moving the search bar to the bottom toolbar restores its focus and query.
  }, [restoreSearch, tabActive, bottomSearch]);
  const searchButton = foldedSearch ? (
    <Toolbar.Button
      identifier="workspace-search"
      accessibilityLabel={searchVisible ? gt`Close search` : searchLabel}
      icon={searchVisible ? "xmark" : "magnifyingglass"}
      onPress={searchVisible ? () => searchRef.current?.cancelSearch() : focusSearch}
      separateBackground
    />
  ) : null;
  // bottega: Show the active filter count badge and open the unified environment + project sheet.
  const projectFilter = props.threadProjectFilter;
  const filterBadge = projectFilter ? threadFilterBadgeValue(projectFilter.activeCount) : undefined;
  const filterLabel =
    projectFilter && projectFilter.activeCount > 0
      ? gt`${plural(
          { count: projectFilter.activeCount },
          {
            one: part`Filters, ${{ count: projectFilter.activeCount }} active`,
            other: part`Filters, ${{ count: projectFilter.activeCount }} active`,
          },
        )}`
      : gt`Filter threads`;
  const filterIcon = NATIVE_LIQUID_GLASS_SUPPORTED
    ? "line.3.horizontal.decrease"
    : workspaceListFilterIcon((projectFilter?.activeCount ?? 0) > 0);
  const projectFilterButton = projectFilter?.hasChoices ? (
    <Toolbar.Button
      identifier="workspace-thread-filter"
      accessibilityLabel={filterLabel}
      icon={filterIcon}
      badge={
        NATIVE_LIQUID_GLASS_SUPPORTED && filterBadge
          ? {
              value: filterBadge,
              style: {
                backgroundColor: colors["--color-primary"],
                color: colors["--color-primary-foreground"],
              },
            }
          : undefined
      }
      onPress={() => setProjectFilterOpen(true)}
      separateBackground
    />
  ) : null;
  return (
    <>
      <NativeStackScreenOptions
        optionsVersion={[selectedTab, tab.searchMode]}
        listeners={{ transitionEnd: restoreSearch }}
        options={{
          // Without Liquid Glass, Settings keeps its search field out instead of a search button,
          // which would take the header's trailing items from the scope filter.
          headerSearchBarOptions:
            (NATIVE_LIQUID_GLASS_SUPPORTED ||
              tab.searchMode !== "resting" ||
              workspace.settingsOpen) &&
            searchVisible
              ? {
                  ref: searchRef,
                  autoFocus: tab.searchMode === "active",
                  autoCapitalize: "none",
                  hideNavigationBar: false,
                  hideWhenScrolling: false,
                  obscureBackground: false,
                  placement: NATIVE_LIQUID_GLASS_SUPPORTED
                    ? bottomSearch
                      ? "integrated"
                      : "integratedButton"
                    : "stacked",
                  allowToolbarIntegration:
                    NATIVE_LIQUID_GLASS_SUPPORTED &&
                    deviceType !== "phone" &&
                    sidebarTabs !== "picker",
                  placeholder: searchLabel,
                  cancelButtonHidden: foldedSearch,
                  onFocus: searchFocused,
                  onBlur: () => workspace.dispatch({ type: "expand", tab: selectedTab }),
                  onSearchButtonPress: () => searchRef.current?.blur(),
                  onChangeText: ({ nativeEvent }) =>
                    workspace.dispatch({
                      type: "query",
                      query: nativeEvent.text,
                      tab: selectedTab,
                    }),
                  onCancelButtonPress: cancelSearch,
                }
              : undefined,
        }}
      />
      {/* UIKit lays trailing items out from the edge inward. */}
      <Toolbar placement="right">
        {searchButton}
        {nativeToolbarCompose ? <Toolbar.Spacer width={8} /> : null}
        {nativeToolbarCompose ? (
          <Toolbar.Button
            identifier="workspace-compose"
            accessibilityLabel={gt`New chat`}
            icon="square.and.pencil"
            onPress={compose}
            separateBackground
          />
        ) : null}
        {compose === null ||
        isDuoDevice(deviceType) ||
        (deviceType === "pad" && layout.usesSplitView) ||
        sidebarTabs === "picker" ||
        compactDock ? null : (
          <Toolbar.Button
            accessibilityLabel={gt`New chat`}
            icon="square.and.pencil"
            onPress={compose}
          />
        )}
        {workspace.settingsOpen || NATIVE_LIQUID_GLASS_SUPPORTED ? null : (
          <Toolbar.Button
            accessibilityLabel={searchLabel}
            icon="magnifyingglass"
            onPress={focusSearch}
          />
        )}
        {workspace.settingsOpen ? createNativeHeaderMenu(settingsMenu) : projectFilterButton}
      </Toolbar>
      <Toolbar placement="bottom">
        {sidebarTabs === "toolbar" ? <WorkspaceTabToolbarButtons /> : null}
        {bottomSearch && searchVisible ? <Toolbar.SearchBarSlot /> : null}
      </Toolbar>
      {projectFilterOpen && projectFilter ? (
        <ThreadFilterSheet filter={projectFilter} onClose={() => setProjectFilterOpen(false)} />
      ) : null}
    </>
  );
}
