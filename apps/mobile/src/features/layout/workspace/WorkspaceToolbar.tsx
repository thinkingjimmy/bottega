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
import { useIsFocused, useNavigationState } from "@react-navigation/native";
import { use, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { isDuoDevice } from "../../../lib/device-type";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { createNativeHeaderMenu } from "../../../components/ui/nativeHeaderMenu.ios";
// bottega: Open the unified environment and project filter sheet from the header button.
import { ThreadFilterSheet } from "../../apps/workspace/ThreadFilterSheet";
import { threadFilterBadgeValue } from "../../apps/workspace/threadFilterSheet.logic";
// bottega: Keep Settings filter toolbar button rendering outside inherited WorkspaceToolbar.
import { createSettingsFilterToolbarButton } from "../../apps/settings/settingsFilterToolbarButton";
// bottega: Share iOS dock compose ownership with the workspace dock and AppBar.
import { useIosDockOwnsCompose } from "../../apps/workspace/useIosWorkspaceTabBar";
// bottega: Exit search when iOS 27's integrated close button dismisses UISearchController without firing cancel/text callbacks.
import { NativeSearchDismissObserver } from "../../apps/workspace/NativeSearchDismissObserver";
import { resolveWorkspaceSearchDismissAction } from "../../apps/workspace/iosSearchDismiss.logic";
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
import { useOpenPullRequestReference } from "../../pull-requests/useOpenPullRequestReference";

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
  // bottega: Track the native search field's last known text so programmatic query updates sync without echoing user typing or reopening search.
  const nativeSearchTextRef = useRef("");
  const openPullRequestReference = useOpenPullRequestReference();
  const settingsMenu = useSettingsEnvironmentMenu();
  const [projectFilterOpen, setProjectFilterOpen] = useState(false);
  // The Settings list takes the selected tab's place, so search follows it.
  const selectedTab = workspace.settingsOpen ? "settings" : workspace.state.selectedTab;
  const tab = workspace.state.tabs[selectedTab];
  // bottega: Align iOS Home and Settings search with the shared full-screen ThreadSearchModal.
  const usesThreadSearchModal = selectedTab === "threads" || selectedTab === "settings";
  // bottega: Space manages its own inline search field, so fall back to the default toolbar label.
  const searchLabel = m(
    SEARCH_LABELS[selectedTab === "workflows" || selectedTab === "space" ? "threads" : selectedTab],
  );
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
    // bottega: Open ThreadSearchModal directly on the threads tab instead of focusing UIKit's search bar.
    if (usesThreadSearchModal) {
      enterSearch();
      return true;
    }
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
  // bottega: Exit workspace search when UIKit dismisses the integrated search controller on this visible screen.
  const handleNativeSearchDismiss = ({ text }: { readonly text: string }) => {
    const action = resolveWorkspaceSearchDismissAction({
      hostVisible: searchHostVisible && searchVisible && isTabActive(selectedTab),
      searchMode: tab.searchMode,
      query: tab.query,
      dismissedText: text,
    });
    if (action === "ignore") return;
    if (action === "clear-and-cancel") {
      nativeSearchTextRef.current = "";
      searchRef.current?.setText("");
    }
    cancelSearch();
  };
  const restoreSearch = () => {
    // bottega: Threads use the full-screen ThreadSearchModal instead of UIKit's native SearchBar.
    if (usesThreadSearchModal) return;
    // A search cancelled while its screen was covered leaves its text in the native field.
    if (tab.searchMode === "resting") {
      nativeSearchTextRef.current = "";
      searchRef.current?.setText("");
    }
    if (
      searchHostVisible &&
      searchVisible &&
      isTabActive(selectedTab) &&
      shouldRestoreNativeSearch(tab, duoSearch)
    ) {
      nativeSearchTextRef.current = tab.query;
      searchRef.current?.setText(tab.query);
      // Integrated search collapses to its button when its screen reappears,
      // which would hide the query that still filters the list.
      if (NATIVE_LIQUID_GLASS_SUPPORTED) {
        searchRef.current?.setActive(true);
        if (tab.searchMode === "active") searchRef.current?.focus();
      }
    }
  };
  // bottega: Sync programmatic query updates (such as saved views or PR filters) into the native field without activating or focusing it.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes externally updated workspace queries into the uncontrolled UIKit search bar
  useEffect(() => {
    if (usesThreadSearchModal) return;
    const nextText = tab.searchMode === "resting" ? "" : tab.query;
    if (nextText === nativeSearchTextRef.current) return;
    nativeSearchTextRef.current = nextText;
    searchRef.current?.setText(nextText);
  }, [usesThreadSearchModal, tab.searchMode, tab.query]);
  // bottega: Restore native search only on screen return, tab switch, visibility reveal, or bar move so blur-before-dismiss cannot reopen search.
  const restoreSearchOnReturn = useEffectEvent(restoreSearch);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- schedules a frame to restore native search when screen focus, active tab, visibility, or bar placement changes
  useEffect(() => {
    if (!searchHostVisible || !tabActive) return;
    const frame = requestAnimationFrame(() => restoreSearchOnReturn());
    return () => cancelAnimationFrame(frame);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- selectedTab, bottomSearch, and searchVisible are restore triggers read inside restoreSearchOnReturn.
  }, [searchHostVisible, tabActive, selectedTab, bottomSearch, searchVisible]);
  const searchButton =
    !usesThreadSearchModal && foldedSearch ? (
      <Toolbar.Button
        identifier="workspace-search"
        accessibilityLabel={searchVisible ? gt`Close search` : searchLabel}
        icon={searchVisible ? "xmark" : "magnifyingglass"}
        onPress={searchVisible ? () => searchRef.current?.cancelSearch() : focusSearch}
        separateBackground
      />
    ) : null;
  // bottega: Expose a native header search trigger beside the filter button for ThreadSearchModal.
  const threadSearchButton = usesThreadSearchModal ? (
    <Toolbar.Button
      identifier={
        selectedTab === "settings" ? "workspace-settings-search" : "workspace-thread-search"
      }
      accessibilityLabel={searchLabel}
      icon="magnifyingglass"
      onPress={enterSearch}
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
      // bottega: Share the top-right Liquid Glass pill with the adjacent thread search button.
      separateBackground={!usesThreadSearchModal}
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
          // bottega: Omit UIKit's inline search bar on Threads so ThreadSearchModal owns thread search.
          headerSearchBarOptions:
            !usesThreadSearchModal &&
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
                  onSearchButtonPress: ({ nativeEvent }) => {
                    // bottega: Read the current native search text so immediate submit after paste does not read a lagging tab.query.
                    const query = nativeEvent?.text ?? nativeSearchTextRef.current;
                    if (selectedTab === "pullRequests" && openPullRequestReference(query)) {
                      nativeSearchTextRef.current = "";
                      workspace.dispatch({ type: "query", query: "", tab: selectedTab });
                      searchRef.current?.setText("");
                    }
                    searchRef.current?.blur();
                  },
                  onChangeText: ({ nativeEvent }) => {
                    nativeSearchTextRef.current = nativeEvent.text;
                    workspace.dispatch({
                      type: "query",
                      query: nativeEvent.text,
                      tab: selectedTab,
                    });
                  },
                  onCancelButtonPress: cancelSearch,
                }
              : undefined,
        }}
      />
      {/* UIKit lays trailing items out from the edge inward. */}
      <Toolbar placement="right">
        {searchButton}
        {threadSearchButton}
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
        {usesThreadSearchModal || workspace.settingsOpen || NATIVE_LIQUID_GLASS_SUPPORTED ? null : (
          <Toolbar.Button
            accessibilityLabel={searchLabel}
            icon="magnifyingglass"
            onPress={focusSearch}
          />
        )}
        {/* bottega: Match Home's filter button, badge, and bottom sheet on iOS Settings. */}
        {workspace.settingsOpen
          ? settingsMenu.onPress
            ? createSettingsFilterToolbarButton(settingsMenu, {
                colors,
                defaultIdentifier: "workspace-settings-filter",
                separateBackground: !usesThreadSearchModal,
              })
            : createNativeHeaderMenu(settingsMenu)
          : projectFilterButton}
      </Toolbar>
      <Toolbar placement="bottom">
        {sidebarTabs === "toolbar" ? <WorkspaceTabToolbarButtons /> : null}
        {!usesThreadSearchModal && bottomSearch && searchVisible ? <Toolbar.SearchBarSlot /> : null}
      </Toolbar>
      {projectFilterOpen && projectFilter ? (
        <ThreadFilterSheet filter={projectFilter} onClose={() => setProjectFilterOpen(false)} />
      ) : null}
      {workspace.settingsOpen ? settingsMenu.sheet : null}
      {/* bottega: Track native UISearchController dismissal on iOS 27 where integrated close skips UISearchBarDelegate. */}
      {!usesThreadSearchModal && NATIVE_LIQUID_GLASS_SUPPORTED && searchVisible ? (
        <NativeSearchDismissObserver
          syncKey={`${selectedTab}:${tab.searchMode}:${tab.query}`}
          onDismiss={handleNativeSearchDismiss}
        />
      ) : null}
    </>
  );
}
