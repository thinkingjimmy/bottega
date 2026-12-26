import { useAtomValue } from "@effect/atom-react";
import { toggleThreadGroupCollapse } from "@t3tools/client-runtime/state/thread-groups";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMemo } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import type { ThreadListGroupHeading } from "./threadList";
// bottega: Respect fields selected explicitly even on single-computer setups and derive Route C multi-line hairline eligibility.
import { readSidebarRows } from "@t3tools/client-runtime/bottega/sidebar-templates";
import { hasMobileSidebarTemplate, mobileSidebarInput } from "../apps/settings/sidebarPreferences";
import { isMultiLineSidebarLayout } from "../apps/workspace/mobileThreadListLayout.logic";

export function useThreadListShelfPreferences() {
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const loaded = AsyncResult.isSuccess(preferencesResult);
  const snoozedShelfExpanded =
    loaded && preferencesResult.value.threadListSnoozedShelfExpanded === true;
  const settledShelfExpanded =
    loaded && preferencesResult.value.threadListSettledShelfExpanded === true;
  // bottega: Group working threads only in the grouped inbox.
  const workingShelfEnabled =
    loaded &&
    !preferencesResult.value.boringSidebarEnabled &&
    preferencesResult.value.workingShelfEnabled !== false;
  const workingShelfExpanded =
    loaded && preferencesResult.value.threadListWorkingShelfExpanded === true;
  // bottega: Collapsible Pinned section defaults expanded until explicitly collapsed.
  const pinnedShelfExpanded =
    !loaded || preferencesResult.value.threadListPinnedShelfExpanded !== false;
  const multiLineTemplate = isMultiLineSidebarLayout(
    readSidebarRows(mobileSidebarInput(loaded ? preferencesResult.value : {})),
  );
  const toggledGroups = loaded ? preferencesResult.value.threadListToggledGroups : null;
  const toggledGroupKeys = useMemo(() => new Set(toggledGroups ?? []), [toggledGroups]);

  // Transforms read optimistic state so same-frame presses toggle twice.
  const toggleSnoozedShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListSnoozedShelfExpanded: current.threadListSnoozedShelfExpanded !== true,
      }),
    });
  };
  const toggleSettledShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListSettledShelfExpanded: current.threadListSettledShelfExpanded !== true,
      }),
    });
  };
  const toggleWorkingShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListWorkingShelfExpanded: current.threadListWorkingShelfExpanded !== true,
      }),
    });
  };
  // bottega: Toggle the collapsible Pinned section header.
  const togglePinnedShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListPinnedShelfExpanded: current.threadListPinnedShelfExpanded === false,
      }),
    });
  };

  const toggleThreadGroup = ({ section, group }: ThreadListGroupHeading) => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListToggledGroups: toggleThreadGroupCollapse(
          current.threadListToggledGroups ?? [],
          section,
          group.id,
        ),
      }),
    });
  };

  return {
    // bottega: Both list surfaces share the layout and folder disclosure state.
    projectFoldersEnabled: loaded && preferencesResult.value.boringSidebarEnabled === true,
    hasTemplate: loaded && hasMobileSidebarTemplate(preferencesResult.value),
    multiLineTemplate,
    pinnedShelfExpanded,
    togglePinnedShelf,
    collapsedProjectGroups: loaded ? preferencesResult.value.collapsedProjectGroups : undefined,
    loaded,
    settledShelfExpanded,
    snoozedShelfExpanded,
    workingShelfEnabled,
    workingShelfExpanded,
    toggledGroupKeys,
    toggleThreadGroup,
    toggleSettledShelf,
    toggleSnoozedShelf,
    toggleWorkingShelf,
  } as const;
}
