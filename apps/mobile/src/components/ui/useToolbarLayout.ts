import { createContext, use } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useScaledTextRole } from "../../features/settings/appearance/useScaledTextRole";
import { useAndroidControlSizing } from "./useAndroidControlSizing";

// bottega: The header wrapper and its native bar must reserve the same height.
export const CompactToolbarContext = createContext(false);

/** Shared Android header geometry; class-based spacing uses the app's 14dp rem. */
export function useToolbarLayout(embedded = false) {
  const compact = use(CompactToolbarContext);
  const insets = useSafeAreaInsets();
  const title = useScaledTextRole("title");
  const subtitle = useScaledTextRole("label");
  const { buttonSize, scale } = useAndroidControlSizing();
  const { fontScale } = useWindowDimensions();
  // bottega: The framed thread title needs room for one line and a full button.
  if (compact) {
    return {
      height: Math.max(buttonSize, Math.ceil(title.lineHeight * fontScale + 1)),
      paddingTop: 0,
      paddingBottom: 0,
    };
  }
  return {
    height: Math.ceil(
      Math.max(48, 56 * scale, (title.lineHeight + subtitle.lineHeight) * fontScale + 1),
    ),
    paddingTop: embedded ? 8 * scale : Math.max(insets.top, 12 * scale),
    paddingBottom: 7 * scale,
  };
}
