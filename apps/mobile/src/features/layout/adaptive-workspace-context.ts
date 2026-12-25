/**
 * [INPUT]: The workspace's actions, window geometry, and pane state.
 * [OUTPUT]: Layout hooks and inspector visibility in columns and sheets.
 * [POS]: Shares the adaptive workspace between routes and pane hosts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { WorkspaceTab } from "./workspace/workspace-tabs-state";
import { createContext, use } from "react";
import type { InspectorContent } from "./inspector-panes";
import type { WorkspaceDetail, WorkspaceDetailSheet } from "./workspace/workspace-detail-selection";
import {
  deriveFileInspectorPaneLayout,
  deriveLayout,
  deriveWorkspacePaneLayout,
  type FileInspectorPaneLayout,
  type Layout,
  type WorkspacePaneLayout,
} from "../../lib/layout";

/** The workspace's actions; their identities never change. */
export interface AdaptiveWorkspaceActions {
  readonly startNewTask: () => void;
  /** Use `useSelectWorkspaceDetail`, which also works outside the layout. */
  readonly selectDetail?: (detail: WorkspaceDetail, sheet?: WorkspaceDetailSheet) => void;
  readonly registerWorkspaceInspector: (
    content: InspectorContent,
    routeKey: string | undefined,
    revealKey?: string,
  ) => () => void;
  readonly setPrimarySidebarSearchQuery: (query: string) => void;
  /** Opens the inspector: its column where the window has one, otherwise a sheet. */
  readonly showInspector: () => void;
  readonly dismissVisibleInspector: () => boolean;
  readonly toggleAuxiliaryPane: () => void;
  readonly togglePrimarySidebar: () => void;
  /** Shows the sidebar, setting aside the keyboard or an inspector that took its room. */
  readonly revealPrimarySidebar: () => void;
  readonly setPrimarySidebarVisible: (visible: boolean) => void;
  /**
   * Opens a workspace tab with its list and, with columns, the page it last showed. `keepPages`
   * keeps listed pages such as the new-chat flow on top, for a split expanding rather than a switch.
   */
  readonly openWorkspaceTab: (
    tab: WorkspaceTab | "settings",
    options?: { readonly columns?: boolean; readonly keepPages?: boolean },
  ) => void;
  // bottega: Allow Android split workspace hosts to update the user-resized sidebar width.
  readonly setPrimarySidebarWidth: (width: number) => void;
  readonly setAuxiliaryPaneWidth: (width: number) => void;
  readonly setNativeInspectorWidth: (width: number) => void;
}

/** Changes only with the window (size, fold, hinge), never with a pane toggle or the keyboard. */
interface AdaptiveWorkspaceLayoutValue extends AdaptiveWorkspaceActions {
  readonly layout: Layout;
  readonly nativeInspectorWidth: number;
  /** Width of a full-width Android workspace page when the window has columns. */
  readonly workspacePageWidth?: number | null;
}

/** Changes as panes toggle and the keyboard comes and goes; read it only where that shows. */
interface WorkspacePaneStateValue {
  readonly panes: WorkspacePaneLayout;
  readonly fileInspector: FileInspectorPaneLayout;
  readonly inspectorVisible: boolean;
  readonly primarySidebarSearchQuery: string;
  /**
   * Whether the content pane offers a sidebar button: false without columns, on a list that keeps
   * its sidebar, and when a full-width workspace page covers the sidebar.
   */
  readonly sidebarToggleable: boolean;
}

const compactLayout = deriveLayout({ width: 0, height: 0 });
const compactPanes = deriveWorkspacePaneLayout({
  layout: compactLayout,
  viewportWidth: 0,
  primarySidebarPreferredVisible: true,
  auxiliaryPanePreferredVisible: true,
});
const compactFileInspector = deriveFileInspectorPaneLayout({
  layout: compactLayout,
  viewportWidth: 0,
});
export const AdaptiveWorkspaceContext = createContext<AdaptiveWorkspaceLayoutValue>({
  layout: compactLayout,
  startNewTask: () => undefined,
  registerWorkspaceInspector: () => () => undefined,
  setPrimarySidebarSearchQuery: () => undefined,
  showInspector: () => undefined,
  dismissVisibleInspector: () => false,
  toggleAuxiliaryPane: () => undefined,
  togglePrimarySidebar: () => undefined,
  revealPrimarySidebar: () => undefined,
  setPrimarySidebarVisible: () => undefined,
  openWorkspaceTab: () => undefined,
  // bottega: Default no-op sidebar resize handler outside AdaptiveWorkspaceLayout.
  setPrimarySidebarWidth: () => undefined,
  setAuxiliaryPaneWidth: () => undefined,
  nativeInspectorWidth: 0,
  setNativeInspectorWidth: () => undefined,
});
export const WorkspacePaneStateContext = createContext<WorkspacePaneStateValue>({
  panes: compactPanes,
  fileInspector: compactFileInspector,
  inspectorVisible: false,
  primarySidebarSearchQuery: "",
  sidebarToggleable: false,
});

/** The window's layout and the workspace's actions. Toggling a pane doesn't re-render readers. */
export function useAdaptiveWorkspaceLayout(): AdaptiveWorkspaceLayoutValue {
  return use(AdaptiveWorkspaceContext);
}

/** Which panes show, and the keyboard's hold on them. Re-renders on every pane toggle. */
export function useWorkspacePaneState(): WorkspacePaneStateValue {
  return use(WorkspacePaneStateContext);
}
