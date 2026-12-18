/**
 * [INPUT]: Workspace root shell and iOS Threads pull-down Pinned curtain progress.
 * [OUTPUT]: Shared UI-thread Reanimated progress provider and dock slide-out animated style for all iOS WorkspaceTabDock placements.
 * [POS]: Coordinates compact phone, native split column, and fallback window iOS docks with the Pinned second floor without duplicating logic in inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, type ReactNode } from "react";
import { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";

const IosPinnedDockProgressContext = createContext<SharedValue<number> | null>(null);

export function IosPinnedDockProgressProvider(props: { readonly children: ReactNode }) {
  const progress = useSharedValue(0);
  return (
    <IosPinnedDockProgressContext value={progress}>{props.children}</IosPinnedDockProgressContext>
  );
}

export function useIosPinnedDockProgress(): SharedValue<number> | null {
  return use(IosPinnedDockProgressContext);
}

export function useIosPinnedDockAnimatedStyle() {
  const pinnedDockProgress = useIosPinnedDockProgress();
  return useAnimatedStyle(() => {
    const p = pinnedDockProgress ? Math.max(0, Math.min(1, pinnedDockProgress.value)) : 0;
    return {
      opacity: Math.max(0, 1 - p / 0.35),
      transform: [{ translateY: p * 116 }],
    };
  });
}
