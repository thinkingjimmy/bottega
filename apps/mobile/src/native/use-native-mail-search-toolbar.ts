// bottega: Read deviceType so iPad sheets keep search and filter menus in the header.
import { useDeviceType, useNativeLayoutMetrics } from "./native-layout-metrics";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "./native-glass";
// bottega: Delegate bottom mail search toolbar eligibility so iPad stays out of the bottom bar.
import { shouldUseNativeMailSearchToolbar } from "../features/apps/workspace/nativeMailSearchToolbar.logic";

export function useNativeMailSearchToolbar() {
  // bottega: Keep iPad sheets out of the bottom mail search toolbar so filter menus stay in the header.
  const deviceType = useDeviceType();
  const metrics = useNativeLayoutMetrics();
  return shouldUseNativeMailSearchToolbar({
    liquidGlassSupported: NATIVE_LIQUID_GLASS_SUPPORTED,
    deviceType,
    metrics,
  });
}
