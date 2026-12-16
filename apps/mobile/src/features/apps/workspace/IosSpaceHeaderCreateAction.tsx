/**
 * [INPUT]: iOS system tab bar state and Space's active create-sheet trigger.
 * [OUTPUT]: Trailing navigation bar Create button rendered only when UIKit's system vertical rail replaces the floating dock.
 * [POS]: Preserves a persistent Space Create action on landscape unfolded iOS Duo without adding header chrome to dock-owned layouts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react-native";

import { Toolbar } from "../../../components/ui/Toolbar";
import { useSystemWorkspaceTabBar } from "../../layout/workspace/useSystemWorkspaceTabBar";
import { triggerSpaceCreate } from "../space/spaceCreateTrigger";

export function IosSpaceHeaderCreateAction() {
  const gt = useGT();
  const systemTabBar = useSystemWorkspaceTabBar();
  if (!systemTabBar) return null;
  return (
    <Toolbar placement="right">
      <Toolbar.Button
        identifier="workspace-space-create"
        accessibilityLabel={gt`Create`}
        icon="plus"
        onPress={triggerSpaceCreate}
      />
    </Toolbar>
  );
}
