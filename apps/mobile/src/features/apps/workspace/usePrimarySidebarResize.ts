/**
 * [INPUT]: Workspace layout geometry, inspector visibility, and Android panel flags.
 * [OUTPUT]: Memoized pane layout plus sidebar resize state, setter, host props, and divider props.
 * [POS]: Isolates Bottega's Android split-sidebar resize state outside inherited workspace layouts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useMemo, useRef, useState } from "react";
import { I18nManager, Platform } from "react-native";

import { WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";
import { deriveWorkspacePaneLayout, type Layout } from "../../../lib/layout";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../../layout/adaptive-workspace-context";
import {
  constrainPrimarySidebarWidth,
  primarySidebarResizeBounds,
} from "./primarySidebarResize.logic";
import type {
  WorkspaceSidebarDividerProps,
  WorkspaceSidebarResizeHostProps,
} from "./WorkspaceSidebarDivider";

type ResizeHostBinding = Omit<WorkspaceSidebarResizeHostProps, "children">;

export function usePrimarySidebarResize(input: {
  readonly layout: Layout;
  readonly viewportWidth: number;
  readonly leadingWidth: number;
  readonly horizontalSafeArea: number;
  readonly nativeWorkspace: boolean;
  readonly primarySidebarFloats: boolean;
  readonly primarySidebarPreferredVisible: boolean;
  readonly auxiliaryPanePreferredVisible: boolean;
  readonly auxiliaryPanePreferredWidth: number | undefined;
  readonly nativeInspectorWidth: number;
}) {
  const [preferredWidth, setPreferredWidth] = useState<number | null>(null);
  const [resizingPrimarySidebar, setResizingPrimarySidebar] = useState(false);
  const resizeStartWidth = useRef(0);
  const enabled = Platform.OS === "android";
  const trailingGutter = enabled ? WORKSPACE_PANEL_GUTTER : 0;

  const panes = useMemo(
    () =>
      deriveWorkspacePaneLayout({
        layout: input.layout,
        viewportWidth: input.viewportWidth,
        horizontalSafeArea: input.horizontalSafeArea,
        nativeWorkspace: input.nativeWorkspace,
        primarySidebarFloats: input.primarySidebarFloats,
        primarySidebarPreferredVisible: input.primarySidebarPreferredVisible,
        primarySidebarPreferredWidth: enabled ? (preferredWidth ?? undefined) : undefined,
        primarySidebarResizeEnabled: enabled,
        primarySidebarReservedWidth: trailingGutter,
        auxiliaryPanePreferredVisible: input.auxiliaryPanePreferredVisible,
        auxiliaryPanePreferredWidth: input.auxiliaryPanePreferredWidth,
        nativeInspectorWidth: input.nativeInspectorWidth,
      }),
    [
      enabled,
      input.auxiliaryPanePreferredVisible,
      input.auxiliaryPanePreferredWidth,
      input.horizontalSafeArea,
      input.layout,
      input.nativeInspectorWidth,
      input.nativeWorkspace,
      input.primarySidebarFloats,
      input.primarySidebarPreferredVisible,
      input.viewportWidth,
      preferredWidth,
      trailingGutter,
    ],
  );

  if (resizingPrimarySidebar && !panes.primarySidebarResizable) {
    setResizingPrimarySidebar(false);
  }

  const setPrimarySidebarWidth = (nextPreferredWidth: number) => {
    if (!enabled || input.layout.listPaneGap !== undefined) return;
    const reservedWidth = panes.auxiliaryPaneVisible
      ? (panes.auxiliaryPaneWidth ?? 0)
      : trailingGutter;
    setPreferredWidth(
      constrainPrimarySidebarWidth({
        preferredWidth: nextPreferredWidth,
        viewportWidth: input.viewportWidth,
        reservedWidth,
      }),
    );
  };

  const canResize = panes.primarySidebarResizable && panes.primarySidebarWidth !== null;
  const onResizeStart = () => {
    resizeStartWidth.current = panes.primarySidebarWidth ?? 0;
    setResizingPrimarySidebar(true);
  };
  const onResizeBy = (delta: number) => {
    setPrimarySidebarWidth(resizeStartWidth.current + delta);
  };
  const onResizeEnd = () => {
    setResizingPrimarySidebar(false);
  };

  const seamFromStart = input.leadingWidth + (panes.primarySidebarWidth ?? 0);
  const fullWindowWidth = input.leadingWidth + input.viewportWidth;
  const primarySidebarResizeHostProps: ResizeHostBinding = {
    enabled: canResize,
    dividerX: I18nManager.isRTL ? fullWindowWidth - seamFromStart : seamFromStart,
    onResizeStart,
    onResizeBy,
    onResizeEnd,
  };
  const primarySidebarDividerProps: WorkspaceSidebarDividerProps | null = canResize
    ? {
        currentWidth: panes.primarySidebarWidth,
        onResizeStart,
        onResizeBy,
        onResizeEnd,
      }
    : null;

  return {
    panes,
    resizingPrimarySidebar,
    setPrimarySidebarWidth,
    primarySidebarResizeHostProps,
    primarySidebarDividerProps,
  };
}

/** Shared sidebar width, gesture host, and divider wiring for Android's split Settings workspace. */
export function useSettingsSidebarResize(split: boolean) {
  const { layout, setPrimarySidebarWidth, workspacePageWidth } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const resizeStartWidth = useRef(0);
  const sidebarWidth = panes.primarySidebarWidth ?? layout.listPaneWidth ?? 0;
  const pageWidth = workspacePageWidth ?? 0;
  const resizeBounds = primarySidebarResizeBounds({
    viewportWidth: pageWidth,
    reservedWidth: WORKSPACE_PANEL_GUTTER,
  });
  const canResize =
    split && layout.listPaneGap === undefined && resizeBounds.maxWidth > resizeBounds.minWidth;
  const onResizeStart = () => {
    resizeStartWidth.current = sidebarWidth;
  };
  const onResizeBy = (delta: number) => {
    setPrimarySidebarWidth(resizeStartWidth.current + delta);
  };

  const hostProps: ResizeHostBinding = {
    enabled: canResize,
    dividerX: I18nManager.isRTL ? pageWidth - sidebarWidth : sidebarWidth,
    onResizeStart,
    onResizeBy,
  };
  const dividerProps: WorkspaceSidebarDividerProps | null = canResize
    ? {
        currentWidth: sidebarWidth,
        onResizeStart,
        onResizeBy,
      }
    : null;

  return { sidebarWidth, hostProps, dividerProps };
}
