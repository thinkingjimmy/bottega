/**
 * [INPUT]: Liquid Glass capability, current iOS device type, and native layout metrics.
 * [OUTPUT]: Pure predicate deciding whether a screen should mount UIKit's bottom mail search toolbar.
 * [POS]: Keeps iPad header-search sheets from placing filter menus in an orphaned bottom toolbar.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceType } from "../../../lib/device-type";
import type { NativeLayoutMetrics } from "../../../lib/reserved-regions";

export function shouldUseNativeMailSearchToolbar(input: {
  readonly liquidGlassSupported: boolean;
  readonly deviceType: DeviceType;
  readonly metrics: Pick<NativeLayoutMetrics, "horizontalSizeClass" | "verticalBarEdge"> | null;
}): boolean {
  return (
    input.liquidGlassSupported &&
    input.deviceType !== "pad" &&
    (input.metrics === null ||
      input.metrics.horizontalSizeClass === "compact" ||
      input.metrics.verticalBarEdge === "none")
  );
}
