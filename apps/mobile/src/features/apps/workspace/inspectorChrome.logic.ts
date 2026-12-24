/**
 * [INPUT]: Workspace panel flags, inspector host state, and browser bar callbacks/labels.
 * [OUTPUT]: Native pane lifetime, layout, close routing and browser control order for mobile split columns.
 * [POS]: Centralizes Bottega's iOS/Android third-column flush joining and header control rules.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { InspectorContent } from "../../layout/inspector-panes";

// React Native Screens caches the last scroll view registered with a screen. If Fabric recycles that
// view into another column, each controller can end up calculating the other's insets.
export function iosInspectorContent(content: InspectorContent | undefined, visible: boolean) {
  if (!content || visible) return content;
  const panes = content.panes.filter((pane) => !pane.unmountOnHide);
  return panes.length === content.panes.length ? content : { ...content, panes };
}

export interface BrowserBarSlotButton {
  readonly key: "close" | "maximize" | "back";
  readonly icon: "xmark" | "arrow.up.left.and.arrow.down.right" | "chevron.left";
  readonly label: string;
  readonly onPress: () => void;
}

export interface BrowserBarSlots {
  readonly leading: ReadonlyArray<BrowserBarSlotButton>;
  readonly trailing: ReadonlyArray<BrowserBarSlotButton>;
}

/**
 * Joins an iOS middle detail column flush against an open inspector column on its trailing edge,
 * matching desktop and Android split workspaces while leaving Settings cards rounded on all sides.
 */
export function resolveIosWorkspacePanelJoinedEdge(input: {
  readonly workspacePanel: boolean;
  readonly isSettings: boolean;
  readonly inspectorJoined: boolean;
}): "end" | undefined {
  return input.workspacePanel && !input.isSettings && input.inspectorJoined ? "end" : undefined;
}

/**
 * Hides the middle column's third-column toggle while the inline inspector column is open,
 * since the third column owns its own close button on the trailing edge.
 */
export function shouldShowMiddleColumnInspectorToggle(auxiliaryPaneVisible: boolean): boolean {
  return !auxiliaryPaneVisible;
}

/**
 * Orders browser controls so an inline third-column browser places maximize on the far left and
 * close on the far right, while compact sheets and full-screen routes keep close on the leading edge.
 */
export function resolveBrowserBarSlots(input: {
  readonly inInlineInspector: boolean;
  readonly canGoBack: boolean;
  readonly onClose: () => void;
  readonly onBack: () => void;
  readonly onMaximize: (() => void) | undefined;
  readonly labels: {
    readonly close: string;
    readonly back: string;
    readonly maximize: string;
  };
}): BrowserBarSlots {
  const closeButton: BrowserBarSlotButton = {
    key: "close",
    icon: "xmark",
    label: input.labels.close,
    onPress: input.onClose,
  };
  const backButton: BrowserBarSlotButton = {
    key: "back",
    icon: "chevron.left",
    label: input.labels.back,
    onPress: input.onBack,
  };
  const maximizeButton: BrowserBarSlotButton | null = input.onMaximize
    ? {
        key: "maximize",
        icon: "arrow.up.left.and.arrow.down.right",
        label: input.labels.maximize,
        onPress: input.onMaximize,
      }
    : null;

  if (input.inInlineInspector) {
    return {
      leading: [
        ...(maximizeButton ? [maximizeButton] : []),
        ...(input.canGoBack ? [backButton] : []),
      ],
      trailing: [closeButton],
    };
  }

  return {
    leading: [closeButton, ...(input.canGoBack ? [backButton] : [])],
    trailing: maximizeButton ? [maximizeButton] : [],
  };
}

/**
 * Routes a browser's close button directly to the inline third column's close handler while
 * preserving fallback close behavior in compact inspector sheets and full-screen routes.
 */
export function resolveInlineInspectorClose(input: {
  readonly closeInspector: (() => void) | null;
  readonly inSheet: boolean;
  readonly fallbackClose: () => void;
}): () => void {
  return input.closeInspector !== null && !input.inSheet
    ? input.closeInspector
    : input.fallbackClose;
}
