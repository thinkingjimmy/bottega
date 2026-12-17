/**
 * [INPUT]: Workspace split-view, native column mode, device type, and selected tab flags.
 * [OUTPUT]: Pure Space split layout predicates consumed by inherited iOS and Android workspace shells.
 * [POS]: Keeps Space-specific split layout decisions inside features/apps rather than inherited layout files.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { WorkspaceTab } from "../../layout/workspace/workspace-tabs-state";

/** True on iPadOS 18-25 JS split when WorkspaceRootScreen occupies the right detail column for Space. */
export function isIosJsSplitSpaceDetail(input: {
  readonly spaceTab: boolean;
  readonly usesSplitView: boolean;
  readonly nativeWorkspace: boolean;
}): boolean {
  return input.spaceTab && input.usesSplitView && !input.nativeWorkspace;
}

/** True when iPad split Space hosts its dock inside the left sidebar column (native iPadOS 26+ and JS iPadOS 18-25). */
export function isIosSplitSpaceSidebarDock(input: {
  readonly usesSplitView: boolean;
  readonly nativeColumns: boolean;
  readonly settingsOpen: boolean;
  readonly selectedTab: WorkspaceTab;
  readonly deviceType: string;
  readonly workspacePage: boolean;
}): boolean {
  if (input.workspacePage || input.deviceType !== "pad") return false;
  if (input.nativeColumns) return true;
  return input.usesSplitView && !input.settingsOpen && input.selectedTab === "space";
}

/** True when WorkspaceRootScreen's iOS root container should paint the sidebar drawer surface. */
export function isIosSplitRootDrawerSurface(input: {
  readonly sidebarPicker: boolean;
  readonly usesSplitView: boolean;
  readonly selectedTab: WorkspaceTab;
  readonly spaceSplitDetail: boolean;
}): boolean {
  if (input.spaceSplitDetail) return false;
  return (
    input.sidebarPicker ||
    (input.usesSplitView && (input.selectedTab === "threads" || input.selectedTab === "space"))
  );
}
