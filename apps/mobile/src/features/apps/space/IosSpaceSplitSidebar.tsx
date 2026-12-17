/**
 * [INPUT]: Split sidebar column width, root workspace navigation, safe area insets, and workspace tab controls.
 * [OUTPUT]: iPadOS 18-25 JS split Space sidebar hosting SpaceScreen with root navigation and the column WorkspaceTabDock.
 * [POS]: Mounted by AdaptiveWorkspaceLayout on iPadOS before 26 when the Space tab is active in split view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import { View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { WorkspaceSidebarColumn } from "../../layout/workspace/WorkspaceSidebarColumn";
import { WorkspaceTabDock } from "../../layout/workspace/WorkspaceTabDock";
import {
  WorkspaceTabsContext,
  useWorkspaceTabControls,
} from "../../layout/workspace/WorkspaceTabsContext";
import { workspaceDockBottomClearance } from "../../layout/workspace/workspace-tabs-state";
import { SpaceScreen } from "./SpaceScreen";

export function IosSpaceSplitSidebar(props: { readonly width: number }) {
  // Capture root navigation before WorkspaceSidebarColumn enters StandaloneStack so Start from chat
  // and returning from pushed detail routes dispatch on the workspace stack.
  const hostNavigation = useNavigation();
  const controls = useWorkspaceTabControls();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardState((keyboard) => keyboard.height);
  const bottomClearance = workspaceDockBottomClearance({
    bottomInset: insets.bottom,
    keyboardHeight,
  });
  const content = (
    <View className="flex-1">
      <WorkspaceSidebarColumn width={props.width}>
        <SpaceScreen sidebar hostNavigation={hostNavigation} />
      </WorkspaceSidebarColumn>
      <WorkspaceTabDock placement="column" />
    </View>
  );
  return controls ? (
    <WorkspaceTabsContext value={{ ...controls, bottomClearance }}>{content}</WorkspaceTabsContext>
  ) : (
    content
  );
}
