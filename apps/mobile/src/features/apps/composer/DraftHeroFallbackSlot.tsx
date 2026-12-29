/**
 * [INPUT]: Inline draft pickers, group/share notices, and the height-tracking callback from DraftHeroFallbackHeightContext.
 * [OUTPUT]: Context provider and compact fallback container rendered above the composer when the draft hero collapses, reporting its height and resetting to 0 only on unmount.
 * [POS]: Keeps conditional compact-fallback layout and height reporting outside inherited NewTaskDraftScreen and ThreadDetailScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createContext, use, useLayoutEffect, type ReactNode } from "react";
import { View } from "react-native";

import { useStableCallback } from "../../../lib/useStableCallback";

export const DraftHeroFallbackHeightContext = createContext<((height: number) => void) | null>(
  null,
);

export function DraftHeroFallbackSlot(props: {
  readonly contextControls: ReactNode;
  readonly groupNote: ReactNode;
  readonly shareUnavailableNotice: ReactNode;
}) {
  const onHeightChange = use(DraftHeroFallbackHeightContext);
  const resetHeight = useStableCallback(() => onHeightChange?.(0));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the measured fallback height only when the hero restores and unmounts this slot
  useLayoutEffect(() => () => resetHeight(), [resetHeight]);

  return (
    <View
      onLayout={(event) => {
        onHeightChange?.(Math.round(event.nativeEvent.layout.height));
      }}
    >
      {props.contextControls}
      <View className="items-center gap-1 px-4">
        {props.groupNote}
        {props.shareUnavailableNotice}
      </View>
    </View>
  );
}
