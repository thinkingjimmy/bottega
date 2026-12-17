/**
 * [INPUT]: Workspace navigation, Android hardware back state, sidebar layout flag, and active Space tab search state.
 * [OUTPUT]: Android Space workspace tab pane combining the frosted home dock, Space AppBar, and Space search Back coordination in compact or split sidebar mode.
 * [POS]: Mounted by WorkspaceRootScreen.android (compact) and AndroidWorkspaceSidebar.android (split) so SpaceScreen stays platform-neutral.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";

import { AppBar } from "../../../components/ui/AppBar";
import { useHardwareBack } from "../../../lib/backHandler";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import { SharedSlotTitle } from "../../layout/workspace/SharedSlotTitle";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { openSettings } from "../../settings/settings-navigation";
import { SpaceScreen } from "../space/SpaceScreen";
import { AndroidHomeDockPane } from "./AndroidHomeDockPane";

export function AndroidSpacePane(props: { readonly sidebar?: boolean } = {}) {
  const isSidebar = props.sidebar === true;
  const navigation = useNavigation();
  const workspace = useWorkspaceTabControls();
  const searchOpen =
    useWorkspaceTabsSelector((state) => state.tabs.space.searchMode !== "resting") === true;

  useHardwareBack(searchOpen, () => {
    workspace?.dispatch({ type: "cancel", tab: "space" });
    return true;
  });

  return (
    <AndroidHomeDockPane selectedTab="space">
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
      <SpaceScreen sidebar={isSidebar} />
    </AndroidHomeDockPane>
  );
}
