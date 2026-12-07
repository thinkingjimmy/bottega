import { useGT, useMessages } from "gt-react-native";
// bottega: Use the same tabs in the sidebar toolbar and the floating dock.
import {
  IOS_HOME_SELECTED_SYMBOLS,
  iosHomeSelectedSymbol,
  useIosWorkspaceTabBar,
} from "../../apps/workspace/useIosWorkspaceTabBar";
import { Toolbar } from "../../../components/ui/Toolbar";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { NAVIGATION_TAB_ICONS, WORKSPACE_TAB_LABELS } from "./navigation-tabs";
import { useSelectWorkspaceTab } from "./useSelectWorkspaceTab";
import { useCompactWorkspaceTabs, useSidebarWorkspaceTabs } from "./useSystemWorkspaceTabBar";

export function WorkspaceTabToolbarButtons() {
  const gt = useGT();
  const m = useMessages();
  const { primary, selected, selectedColor } = useIosWorkspaceTabBar();
  const selectTab = useSelectWorkspaceTab();
  return (
    <>
      {primary.map((tab) => (
        <Toolbar.Button
          key={tab}
          identifier={`workspace-tab-${tab}`}
          accessibilityLabel={m(WORKSPACE_TAB_LABELS[tab])}
          // bottega: Use the same reversed chat symbol in all native home bars.
          icon={
            selected === tab
              ? (iosHomeSelectedSymbol(tab) ?? NAVIGATION_TAB_ICONS[tab])
              : NAVIGATION_TAB_ICONS[tab]
          }
          tintColor={selected === tab ? selectedColor : undefined}
          onPress={() => selectTab(tab)}
        />
      ))}
      <Toolbar.Button
        identifier="workspace-tab-settings"
        accessibilityLabel={gt`Settings`}
        // bottega: The toolbar uses the same selected gear as the tab bar.
        icon={selected === "settings" ? IOS_HOME_SELECTED_SYMBOLS.settings : "gearshape"}
        tintColor={selected === "settings" ? selectedColor : undefined}
        onPress={() => selectTab("settings")}
      />
    </>
  );
}

export function WorkspaceSectionToolbar({
  onNewTask,
  showCompose = true,
}: {
  readonly onNewTask: () => void;
  readonly showCompose?: boolean;
}) {
  const gt = useGT();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const compactTabs = useCompactWorkspaceTabs();
  const deviceType = useDeviceType();
  return (
    <>
      {showCompose && sidebarTabs !== "picker" && deviceType !== "duo-unfolded" && !compactTabs ? (
        <Toolbar placement="right">
          <Toolbar.Button
            accessibilityLabel={gt`New chat`}
            icon="square.and.pencil"
            onPress={onNewTask}
          />
        </Toolbar>
      ) : null}
      {sidebarTabs === "toolbar" ? (
        <Toolbar placement="bottom">
          <WorkspaceTabToolbarButtons />
        </Toolbar>
      ) : null}
    </>
  );
}
