import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { focusTerminal, type TerminalFocusOwner } from "./terminalFocus";

export function cycleThreadTerminal(
  threadRef: ScopedThreadRef,
  owner: TerminalFocusOwner,
  direction: "previous" | "next",
): boolean {
  const drawer = useTerminalUiStateStore.getState();
  const panels = useRightPanelStore.getState();
  const drawerState = selectThreadTerminalUiState(drawer.terminalUiStateByThreadKey, threadRef);
  const panelState = selectThreadRightPanelState(panels.byThreadKey, threadRef);
  const activeSurface = panelState.surfaces.find(
    (surface) => surface.id === panelState.activeSurfaceId,
  );
  const terminalOrder = new Map(drawerState.terminalIds.map((id, index) => [id, index]));
  const groupRank = (ids: readonly string[]) =>
    Math.min(...ids.map((id) => terminalOrder.get(id) ?? Number.POSITIVE_INFINITY));
  const offset = direction === "next" ? 1 : -1;
  if (owner === "drawer") {
    const terminalIds = drawerState.terminalGroups
      .toSorted((left, right) => groupRank(left.terminalIds) - groupRank(right.terminalIds))
      .flatMap((group) => group.terminalIds);
    const index = terminalIds.indexOf(drawerState.activeTerminalId);
    if (index === -1 || !drawerState.terminalOpen) return false;
    const terminalId = terminalIds[(index + offset + terminalIds.length) % terminalIds.length];
    if (terminalId === undefined) return false;
    drawer.setActiveTerminal(threadRef, terminalId);
    focusTerminal(threadRef, terminalId);
    return true;
  }

  // bottega: Cycle panel terminals by (surfaceId, terminalId) and focus the terminal's execution owner.
  const panelEntries = panelState.surfaces.flatMap((surface) =>
    surface.kind === "terminal"
      ? surface.terminalIds.map((terminalId) => ({
          surfaceId: surface.id,
          terminalId,
          executionRef: surface.targetThreadRef ?? threadRef,
        }))
      : [],
  );
  const activeEntryIndex =
    activeSurface?.kind === "terminal"
      ? panelEntries.findIndex(
          (entry) =>
            entry.surfaceId === activeSurface.id &&
            entry.terminalId === activeSurface.activeTerminalId,
        )
      : -1;
  if (activeEntryIndex === -1 || !panelState.isOpen) return false;
  const nextEntry =
    panelEntries[(activeEntryIndex + offset + panelEntries.length) % panelEntries.length];
  if (!nextEntry) return false;
  panels.activateTerminal(threadRef, nextEntry.surfaceId, nextEntry.terminalId);
  panels.activateSurface(threadRef, nextEntry.surfaceId);
  focusTerminal(nextEntry.executionRef, nextEntry.terminalId);
  return true;
}
