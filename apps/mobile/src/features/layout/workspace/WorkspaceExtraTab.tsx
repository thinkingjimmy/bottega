/**
 * [INPUT]: The Workflows screen and native header options.
 * [OUTPUT]: The Workflows workspace page with search hidden in its header.
 * [POS]: Renders the workspace page for the unlisted Workflows tab.
 * [PROTOCOL]: Update this header when making changes.
 */

import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { WorkflowsScreen } from "../../workflows/WorkflowsScreen";

export function WorkspaceExtraTab() {
  return (
    <>
      <NativeStackScreenOptions options={{ headerSearchBarOptions: undefined }} />
      <WorkflowsScreen />
    </>
  );
}
