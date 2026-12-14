/**
 * [INPUT]: The active Usage route tab parameter, Usage header mode (Usage vs Limits), localized tab labels, and selection handlers.
 * [OUTPUT]: The useUsageOptionDSelection hook and compact two-segment control sized to sit inside iOS and Android Settings headers.
 * [POS]: Implements Option D header-embedded Usage | Limits navigation so the scroll body has no top tab stack.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState } from "react";
import { Platform, View } from "react-native";

import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import type { UsageChartMetric } from "../../usage/usageChartData";
import { resolveIosAgentHeaderTabsWidth } from "../workspace/iosAgentQuickModels.logic";
import {
  createUsageSelection,
  resolveUsageHeaderState,
  selectUsageHeaderMode,
  selectUsageMetric,
  syncUsageSelectionWithTabParam,
  type UsageHeaderMode,
  type UsageRouteView,
} from "./usageFilterSheet.logic";

/** Owns Option D header mode (Usage | Limits) and remembered in-card chart metric (Cost | Tokens). */
export function useUsageOptionDSelection(tabParam: string | undefined): {
  readonly view: UsageRouteView;
  readonly headerMode: UsageHeaderMode;
  readonly metric: UsageChartMetric;
  readonly setHeaderMode: (mode: UsageHeaderMode) => void;
  readonly setMetric: (metric: UsageChartMetric) => void;
} {
  const [selection, setSelection] = useState(() => createUsageSelection(tabParam));
  if (selection.params !== tabParam) {
    setSelection((current) => syncUsageSelectionWithTabParam(current, tabParam));
  }
  const { mode: headerMode, metric } = resolveUsageHeaderState(selection);
  return {
    view: selection.view,
    headerMode,
    metric,
    setHeaderMode: (mode) => setSelection((current) => selectUsageHeaderMode(current, mode)),
    setMetric: (nextMetric) => setSelection((current) => selectUsageMetric(current, nextMetric)),
  };
}

export function UsageHeaderModeTabs(props: {
  readonly mode: UsageHeaderMode;
  readonly usageLabel: string;
  readonly limitsLabel: string;
  readonly onSelect: (mode: UsageHeaderMode) => void;
}) {
  const width = resolveIosAgentHeaderTabsWidth(props.usageLabel, props.limitsLabel);
  const isIos = Platform.OS === "ios";

  return (
    <View
      testID="usage-header-mode-tabs"
      style={{
        width,
        maxWidth: "100%",
        height: isIos ? 44 : 40,
        justifyContent: "center",
      }}
    >
      <SegmentedControl<UsageHeaderMode>
        variant={isIos ? "system" : "standalone"}
        size={isIos ? "large" : "default"}
        role="tab"
        selected={props.mode}
        onSelect={props.onSelect}
        options={[
          { value: "usage", label: props.usageLabel },
          { value: "limits", label: props.limitsLabel },
        ]}
      />
    </View>
  );
}
