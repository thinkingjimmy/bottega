/**
 * [INPUT]: Active chart metric (Cost or Tokens), selected time window, localized window options, and change callbacks.
 * [OUTPUT]: Option D in-card toolbar pairing a compact Cost | Tokens segmented toggle with a native time-range dropdown pill.
 * [POS]: Replaces the second stacked top segmented bar inside the mobile Usage chart card.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import type { UsageChartMetric } from "../../usage/usageChartData";

export interface UsageWindowOption {
  readonly value: number;
  readonly label: string;
  readonly accessibilityLabel: string;
}

const METRIC_TOGGLE_MIN_WIDTH = 128;
const METRIC_TOGGLE_MAX_WIDTH = 196;

function visualUnits(label: string): number {
  let units = 0;
  for (const char of label.trim()) {
    const code = char.codePointAt(0) ?? 0;
    if (char === " ") units += 0.5;
    else if (code >= 0x2e80) units += 2;
    else units += 1;
  }
  return units;
}

function metricToggleWidth(costLabel: string, tokensLabel: string): number {
  const widest = Math.max(visualUnits(costLabel), visualUnits(tokensLabel));
  const computed = Math.ceil(widest * 7 + 28) * 2;
  return Math.max(METRIC_TOGGLE_MIN_WIDTH, Math.min(METRIC_TOGGLE_MAX_WIDTH, computed));
}

export function UsageCardControls(props: {
  readonly metric: UsageChartMetric;
  readonly onSelectMetric: (metric: UsageChartMetric) => void;
  readonly windowDays: number;
  readonly windowOptions: ReadonlyArray<UsageWindowOption>;
  readonly onSelectWindow: (days: number) => void;
}) {
  const gt = useGT();
  const costLabel = gt({ context: "usage view tab" })`Cost`;
  const tokensLabel = gt({ context: "usage view tab" })`Tokens`;
  const timeRangeTitle = gt({ context: "menu title for usage time window" })`Time range`;
  const activeWindow =
    props.windowOptions.find((option) => option.value === props.windowDays) ??
    props.windowOptions[0];
  const toggleWidth = metricToggleWidth(costLabel, tokensLabel);

  return (
    <View className="flex-row items-center justify-between gap-3">
      <View style={{ width: toggleWidth, maxWidth: "65%" }}>
        <SegmentedControl<UsageChartMetric>
          variant="card"
          size="compact"
          role="tab"
          selected={props.metric}
          onSelect={props.onSelectMetric}
          options={[
            { value: "cost", label: costLabel },
            { value: "tokens", label: tokensLabel },
          ]}
        />
      </View>

      <Menu
        title={timeRangeTitle}
        accessibilityLabel={
          activeWindow
            ? gt`Time range: ${{ range: activeWindow.accessibilityLabel }}`
            : timeRangeTitle
        }
        actions={props.windowOptions.map((option) => ({
          id: String(option.value),
          title: option.accessibilityLabel,
          state: option.value === props.windowDays ? ("on" as const) : ("off" as const),
        }))}
        onPressAction={({ nativeEvent }) => {
          const parsed = Number(nativeEvent.event);
          if (props.windowOptions.some((option) => option.value === parsed)) {
            props.onSelectWindow(parsed);
          }
        }}
      >
        <View
          testID="usage-range-trigger"
          className="min-h-8 flex-row items-center gap-1 rounded-full border border-border-subtle bg-screen px-3 py-1"
        >
          <Text textRole="footnote" className="font-t3-semibold tabular-nums text-foreground">
            {activeWindow?.label ?? `${props.windowDays}d`}
          </Text>
          <SymbolView
            name="chevron.down"
            size={11}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
            weight="semibold"
          />
        </View>
      </Menu>
    </View>
  );
}
