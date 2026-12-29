/**
 * [INPUT]: The current thread, its project, and its visible turn items.
 * [OUTPUT]: useOpenPanelApp: opens an App in the right panel, and Base at the table its last tool call used.
 * [POS]: Shared by both App pickers of the right panel. Base tool cards open the same tab.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useTimelineVisibleTurnItems } from "../../state/entities";
import { baseRouteForTool } from "@t3tools/client-runtime/work-log/tool-presentation";
import { useRightPanelStore } from "../../rightPanelStore";
import type { AppPanelTarget } from "../apps/appNavigation";

export function useOpenPanelApp({ threadRef, projectId }: AppPanelTarget) {
  const items = useTimelineVisibleTurnItems(threadRef);
  return (app: Pick<AppSummary, "projectId" | "appId" | "name">) => {
    const panels = useRightPanelStore.getState();
    if (app.appId !== BOTTEGA_BASE_APP_ID) return panels.openApp(threadRef, app);
    const tabs = panels.byThreadKey[scopedThreadKey(threadRef)]?.surfaces;
    const isOpen = tabs?.some(
      (tab) => tab.kind === "app" && tab.projectId === projectId && tab.appId === app.appId,
    );
    const recent = !isOpen
      ? items.findLast(({ item }) => Boolean(baseRouteForTool(item, false)))
      : undefined;
    const route = baseRouteForTool(recent?.item, false);
    panels.openApp(threadRef, route ? { ...app, route } : app);
  };
}
