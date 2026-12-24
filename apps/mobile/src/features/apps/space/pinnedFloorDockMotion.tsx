/**
 * [INPUT]: Workspace root shell, dock height, and iOS Threads pull-down Pinned curtain progress.
 * [OUTPUT]: Shared UI-thread Reanimated progress provider and dock slide-out animated style for all iOS WorkspaceTabDock placements.
 * [POS]: Coordinates compact phone, native split column, and fallback window iOS docks with the Pinned second floor without duplicating logic in inherited files.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, type ReactNode } from "react";
import { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";
import { resolveIosPinnedDockStyle } from "./pinnedFloor.logic";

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

export function useIosPinnedDockAnimatedStyle(dockHeight: number) {
  const pinnedDockProgress = useIosPinnedDockProgress();
  return useAnimatedStyle(() =>
    resolveIosPinnedDockStyle(pinnedDockProgress?.value ?? 0, dockHeight),
  );
}
