/**
 * [INPUT]: Android toolbar top inset and the active split Space selection state.
 * [OUTPUT]: Framed right-column Space detail pane for Android split-view foldables and tablets.
 * [POS]: Mounted by WorkspaceRootScreen.android in split view so Android layout and chrome wiring stay outside inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */

import { View } from "react-native";

import { useToolbarLayout } from "../../../components/ui/useToolbarLayout";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { SpaceSplitPreviewPane } from "../space/SpaceSplitPreviewPane";
import { WorkspaceDetailPanel } from "./WorkspaceDetailPanel";

export function AndroidSpaceDetailPane() {
  const { paddingTop } = useToolbarLayout();
  return (
    <View className="flex-1 bg-drawer">
      <NativeStackScreenOptions options={{ headerShown: false }} />
      <WorkspaceDetailPanel topInset={paddingTop} consumeSafeArea>
        <SpaceSplitPreviewPane />
      </WorkspaceDetailPanel>
    </View>
  );
}
