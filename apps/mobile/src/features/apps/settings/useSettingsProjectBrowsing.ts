/**
 * [INPUT]: Global project filter state, selectable project groups, top scroll inset, and callbacks.
 * [OUTPUT]: Local project list-to-detail state, inset-aware scroll restoration, and removal cleanup.
 * [POS]: Keeps Projects Settings drill-down logic out of the inherited overview route screen.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";
import { useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";

import { resolveEffectiveProjectKey } from "./settingsProjectList.logic";

const LIST_SCROLL_KEY = "__project-list__";

export function useSettingsProjectBrowsing(options: {
  readonly selectedProjectKey: string | null;
  readonly selectableProjectGroups: ReadonlyArray<ProjectGroup>;
  readonly topInset: number;
  readonly onGlobalProjectRemoved: (projectKey: string | null) => void;
}) {
  const [inspectedProjectKey, setInspectedProjectKey] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Store scroll distance from the resting top (>= 0) so iOS negative offsets under topInset restore accurately.
  const listScrollOffsetRef = useRef(0);
  const pendingListRestoreRef = useRef<number | null>(null);

  const selectableKeys = new Set(options.selectableProjectGroups.map((entry) => entry.key));
  const effectiveProjectKey = resolveEffectiveProjectKey({
    globalProjectKey: options.selectedProjectKey,
    inspectedProjectKey,
    availableProjectKeys: selectableKeys,
  });
  const browsingProjectDetail = options.selectedProjectKey === null && effectiveProjectKey !== null;

  const setScrollView = (node: ScrollViewInstance | null) => {
    scrollRef.current = node;
  };

  const openProject = (projectKey: string) => {
    pendingListRestoreRef.current = listScrollOffsetRef.current;
    setInspectedProjectKey(projectKey);
  };

  const exitProjectDetail = () => {
    setInspectedProjectKey(null);
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (effectiveProjectKey !== null) return;
    listScrollOffsetRef.current = Math.max(0, event.nativeEvent.contentOffset.y + options.topInset);
  };

  const handleContentSizeChange = (_width: number, height: number) => {
    if (effectiveProjectKey !== null || height <= 0 || pendingListRestoreRef.current === null) {
      return;
    }
    const targetOffset = pendingListRestoreRef.current;
    pendingListRestoreRef.current = null;
    if (targetOffset <= 0) return;
    scrollRef.current?.scrollTo({ y: targetOffset - options.topInset, animated: false });
  };

  const handleProjectRemoved = (projectKey: string | null) => {
    if (options.selectedProjectKey === null) {
      setInspectedProjectKey((current) => (current === projectKey ? null : current));
      return;
    }
    options.onGlobalProjectRemoved(projectKey);
  };

  return {
    effectiveProjectKey,
    browsingProjectDetail,
    scrollKey: effectiveProjectKey ?? LIST_SCROLL_KEY,
    setScrollView,
    openProject,
    exitProjectDetail,
    handleScroll,
    handleContentSizeChange,
    handleProjectRemoved,
  };
}
