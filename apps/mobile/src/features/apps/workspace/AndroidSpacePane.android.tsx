/**
 * [INPUT]: Workspace navigation, Android hardware back state, sidebar layout flag, active Space drill-down state, and Space search state.
 * [OUTPUT]: Android Space workspace tab pane combining the frosted home dock, Space AppBar / drill-down AppBar, and Space search/folder Back coordination.
 * [POS]: Mounted by WorkspaceRootScreen.android (compact) and AndroidWorkspaceSidebar.android (split) so SpaceScreen stays platform-neutral.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { useGT } from "gt-react-native";

import { AppBar } from "../../../components/ui/AppBar";
import { useHardwareBack } from "../../../lib/backHandler";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import { SharedSlotTitle } from "../../layout/workspace/SharedSlotTitle";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { openSettings } from "../../settings/settings-navigation";
import { spaceDrilldownHeaderAtom } from "../space/spaceFoldersState";
import { SpaceScreen } from "../space/SpaceScreen";
import { AndroidHomeDockPane } from "./AndroidHomeDockPane";

export function AndroidSpacePane(props: { readonly sidebar?: boolean } = {}) {
  const isSidebar = props.sidebar === true;
  const gt = useGT();
  const navigation = useNavigation();
  const workspace = useWorkspaceTabControls();
  const drilldown = useAtomValue(spaceDrilldownHeaderAtom);
  const searchOpen =
    useWorkspaceTabsSelector((state) => state.tabs.space.searchMode !== "resting") === true;

  useHardwareBack(searchOpen || drilldown !== null, () => {
    if (searchOpen) {
      workspace?.dispatch({ type: "cancel", tab: "space" });
      return true;
    }
    if (drilldown !== null) {
      drilldown.onBack();
      return true;
    }
    return false;
  });

  return (
    <AndroidHomeDockPane selectedTab="space">
      {drilldown ? (
        <AppBar
          title={drilldown.backLabel}
          onBack={drilldown.onBack}
          menus={
            drilldown.folderMenuItems && drilldown.folderMenuItems.length > 0
              ? [
                  {
                    title: drilldown.folderMenuTitle ?? gt`Folder actions`,
                    icon: "ellipsis",
                    items: drilldown.folderMenuItems,
                  },
                ]
              : undefined
          }
        />
      ) : (
        <AppBar
          title={BOTTEGA_NAME}
          titleContent={
            <WorkspaceConnectionTitle
              grow
              onPress={() => openSettings(navigation, "SettingsEnvironments")}
              brand={<SharedSlotTitle tab="space" />}
            />
          }
        />
      )}
      <SpaceScreen sidebar={isSidebar} nativeDrilldownHeader />
    </AndroidHomeDockPane>
  );
}
