/**
 * [INPUT]: Narrow-pane browser state (pane geometry, active tab, history back, tabs, PiP) and callbacks.
 * [OUTPUT]: Pane layout handler, inline-Back visibility, live selection reporting, and menu actions for BrowserTabMenu.
 * [POS]: Keeps narrow-pane browser bar layout and live tab tracking out of inherited BrowserPreviewRouteScreen and BrowserTabMenu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { MenuAction } from "@react-native-menu/menu";
import { useGT } from "gt-react-native";
import { useState } from "react";
import type { LayoutChangeEvent } from "react-native";

import { useReportInspectorSelection } from "./inspectorLiveSelection";
import { shouldFoldBrowserPaneBackControl } from "./threadInspectorOverview.logic";

export interface BrowserPaneTabOption {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly selected: boolean;
}

export function useBrowserPaneMenu(input: {
  readonly enabled: boolean;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly activeTabId: string | null;
  readonly canGoBack: boolean;
  readonly onBack: () => void;
  readonly tabs: ReadonlyArray<BrowserPaneTabOption>;
  readonly onSelectTab: (tabId: string) => void;
  readonly pictureInPicture?:
    | {
        readonly active: boolean;
        readonly onToggle: () => void;
      }
    | undefined;
}) {
  const gt = useGT();
  const [paneWidth, setPaneWidth] = useState<number | null>(null);

  useReportInspectorSelection(
    input.enabled
      ? {
          kind: "browser",
          environmentId: input.environmentId,
          threadId: input.threadId,
          value: input.activeTabId,
        }
      : null,
  );

  if (!input.enabled) {
    return {
      onLayout: undefined,
      showInlineBack: input.canGoBack,
      extraActions: undefined,
      onExtraAction: undefined,
    };
  }

  const foldBackIntoMenu = shouldFoldBrowserPaneBackControl({
    inPane: true,
    paneWidth,
  });

  const onLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth !== paneWidth) setPaneWidth(nextWidth);
  };

  const extraActions: MenuAction[] = [
    ...(foldBackIntoMenu && input.canGoBack
      ? [
          {
            id: "pane:back",
            title: gt({ context: "browser history" })`Back`,
            image: "chevron.left",
          },
        ]
      : []),
    ...(input.pictureInPicture
      ? [
          {
            id: "pane:pip",
            title: input.pictureInPicture.active
              ? gt`Exit picture in picture`
              : gt`Picture in picture`,
            image: input.pictureInPicture.active ? "pip.exit" : "pip.enter",
          },
        ]
      : []),
    ...(input.tabs.length > 1
      ? [
          {
            id: "pane:tabs",
            title: gt({ context: "browser tabs menu" })`Tabs`,
            image: "square.on.square",
            subactions: input.tabs.map((entry) => ({
              id: `pane:tab:${entry.id}`,
              title: entry.title,
              subtitle: entry.subtitle,
              state: entry.selected ? ("on" as const) : ("off" as const),
            })),
          },
        ]
      : []),
  ];

  const onExtraAction = (id: string): boolean => {
    if (id === "pane:back") {
      input.onBack();
      return true;
    }
    if (id === "pane:pip") {
      input.pictureInPicture?.onToggle();
      return true;
    }
    if (id.startsWith("pane:tab:")) {
      input.onSelectTab(id.slice("pane:tab:".length));
      return true;
    }
    return false;
  };

  return {
    onLayout,
    showInlineBack: input.canGoBack && !foldBackIntoMenu,
    extraActions,
    onExtraAction,
  };
}
