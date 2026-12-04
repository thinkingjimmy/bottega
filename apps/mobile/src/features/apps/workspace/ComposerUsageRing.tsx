/**
 * [INPUT]: Context window, usage limits report, compact action, and the agent's environment.
 * [OUTPUT]: ComposerUsageRing: the composer ring and its context, usage and access panel.
 * [POS]: Mobile counterpart of the web ring; a sheet on phones, anchored in split view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  UsageLimitsReport,
} from "@t3tools/contracts";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, ScrollView, View, type ViewInstance } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { ProviderIcon } from "../../../components/ProviderIcon";
import { ComposerInlineControl } from "../../../components/ComposerToolbar";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { UsageAccessCard } from "../../usage/UsageAccessCard";
import { AccountLimits } from "../../usage/UsageLimitsSection";
import { type AndroidPickerAnchor, measurePickerAnchor } from "./AndroidPickerOverlay";
import { ComposerPanel } from "./ComposerPanel";
import { deriveMobileUsageRing, type MobileUsageRingState } from "./composerUsageRing.logic";

const RING_RADIUS = 5.5;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const PANEL_HEIGHT = 460;

export interface ComposerUsageAgent {
  readonly instanceId: ProviderInstanceId;
  readonly driver: ProviderDriverKind;
  readonly label: string;
}

export function ComposerUsageRing(props: {
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly report: UsageLimitsReport | null;
  readonly agent: ComposerUsageAgent | null;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  /** Absent when this agent or thread cannot compact right now. */
  readonly onCompact: (() => void) | null;
  readonly isCompacting: boolean;
  readonly size: "regular" | "large";
}) {
  const gt = useGT();
  const trigger = useRef<ViewInstance>(null);
  const [panel, setPanel] = useState<{ readonly anchor?: AndroidPickerAnchor } | null>(null);
  const state = deriveMobileUsageRing({ contextWindow: props.contextWindow, report: props.report });
  if (state === null) return null;

  const label = gt`Context and usage`;
  return (
    <>
      <View ref={trigger} collapsable={false} className="shrink-0">
        <ComposerInlineControl
          size={props.size}
          accessibilityLabel={state.needsUsageAccess ? gt`${{ label }}, needs permission` : label}
          label={label}
          iconOnly
          showChevron={false}
          renderIcon={(iconSize) => (
            <UsageRingIcon state={state} size={iconSize} pending={state.needsUsageAccess} />
          )}
          onPress={() =>
            measurePickerAnchor(trigger.current, (anchor) => setPanel(anchor ? { anchor } : {}))
          }
        />
      </View>
      {panel ? (
        <ComposerPanel
          anchor={panel.anchor}
          height={PANEL_HEIGHT}
          width={360}
          onClose={() => setPanel(null)}
        >
          <UsagePanel {...props} state={state} onClose={() => setPanel(null)} />
        </ComposerPanel>
      ) : null}
    </>
  );
}

function UsageRingIcon(props: {
  readonly state: MobileUsageRingState;
  readonly size: number;
  readonly pending: boolean;
}) {
  const stroke =
    props.state.tone === "error"
      ? "text-danger-foreground"
      : props.state.tone === "warning"
        ? "text-warning-foreground"
        : "text-foreground-muted";
  return (
    <View style={{ width: props.size, height: props.size }}>
      <RingSvg size={props.size} fillPercent={props.state.fillPercent} colorClassName={stroke} />
      {props.pending ? (
        <View
          testID="composer-usage-ring-access"
          className="absolute -right-0.5 -top-0.5 size-[7px] rounded-full border border-composer-surface bg-blue-500"
        />
      ) : null}
    </View>
  );
}

function RingSvg(props: {
  readonly size: number;
  readonly fillPercent: number;
  readonly colorClassName: string;
}) {
  const { color } = useResolveClassNames(props.colorClassName);
  const { color: track } = useResolveClassNames("text-border");
  return (
    <Svg width={props.size} height={props.size} viewBox="0 0 14 14">
      <Circle cx={7} cy={7} r={RING_RADIUS} fill="none" strokeWidth={2} stroke={track} />
      <Circle
        cx={7}
        cy={7}
        r={RING_RADIUS}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        stroke={color}
        strokeDasharray={RING_LENGTH}
        strokeDashoffset={RING_LENGTH * (1 - props.fillPercent / 100)}
        transform="rotate(-90 7 7)"
      />
    </Svg>
  );
}

function UsagePanel(
  props: Parameters<typeof ComposerUsageRing>[0] & {
    readonly state: MobileUsageRingState;
    readonly onClose: () => void;
  },
) {
  const gt = useGT();
  const navigation = useNavigation();
  const [asking, setAsking] = useState(false);
  const { state } = props;
  const askingAccess = asking && state.needsUsageAccess && props.agent !== null;
  const verdict = useVerdict(state, props.contextWindow);
  const now = props.report ? Date.parse(props.report.createdAt) : 0;

  if (askingAccess && props.agent) {
    return (
      <ScrollView contentContainerClassName="px-4 pb-6 pt-5">
        <UsageAccessCard
          prompts={[
            {
              environmentId: props.environmentId,
              environmentLabel: props.environmentLabel,
              instanceId: props.agent.instanceId,
              driver: props.agent.driver,
            },
          ]}
          onAnswered={() => setAsking(false)}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView testID="composer-usage-panel" contentContainerClassName="gap-4 pb-6 pt-5">
      <View className="flex-row items-start gap-2.5 px-5">
        <View className={cn("mt-1.5 size-2 rounded-full", verdict.dot)} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-t3-semibold text-foreground">{verdict.title}</Text>
          <Text className="text-sm text-foreground-muted">{verdict.subtitle}</Text>
        </View>
      </View>

      {props.contextWindow ? (
        <ContextSection
          contextWindow={props.contextWindow}
          percent={state.contextPercent}
          onCompact={props.onCompact}
          isCompacting={props.isCompacting}
        />
      ) : null}

      {state.needsUsageAccess && props.agent ? (
        <View className="gap-1.5">
          <View className="flex-row items-baseline justify-between px-5">
            <Text className="text-sm font-t3-medium text-foreground-muted">{gt`Usage`}</Text>
            <Text className="text-xs font-t3-medium text-blue-600">{gt`Needs permission`}</Text>
          </View>
          <View className="mx-4 gap-3 rounded-2xl bg-subtle p-4">
            <View className="flex-row items-center gap-2">
              <ProviderIcon provider={props.agent.driver} size={16} />
              <View className="h-2.5 w-24 rounded bg-subtle-strong" />
            </View>
            <View className="h-1 rounded-full bg-subtle-strong" />
            <Text className="text-sm text-foreground-muted">
              {gt`Allow Bottega to read ${{ agent: props.agent.label }}'s limits on this device.`}
            </Text>
            <Button
              label={gt({ context: "open the usage access request" })`Allow…`}
              tone="primary"
              size="compact"
              onPress={() => setAsking(true)}
            />
          </View>
        </View>
      ) : null}

      {state.accounts.length > 0 ? (
        <View className="gap-1.5">
          <Text className="px-5 text-sm font-t3-medium text-foreground-muted">{gt`Usage`}</Text>
          <View className="mx-4 overflow-hidden rounded-2xl bg-subtle">
            {state.accounts.map((account, index) => (
              <AccountLimits
                key={account.id}
                dense
                first={index === 0}
                driver={account.driver}
                accentColor={account.accentColor}
                label={account.label}
                instanceLabel={account.displayName?.trim() || account.label}
                detail={account.plan}
                limits={account.limits}
                now={now}
              />
            ))}
            <Pressable
              accessibilityRole="link"
              className="min-h-[48px] flex-row items-center justify-between border-t border-border-subtle px-4 active:opacity-60"
              onPress={() => {
                props.onClose();
                navigation.navigate("SettingsUsage");
              }}
            >
              <Text className="text-base text-foreground">{gt`Open usage`}</Text>
              <SymbolView
                name="arrow.up.right"
                size={14}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            </Pressable>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

/** Compacting runs in place: the link turns into progress, then reports the space it freed. */
function ContextSection(props: {
  readonly contextWindow: ContextWindowSnapshot;
  readonly percent: number | null;
  readonly onCompact: (() => void) | null;
  readonly isCompacting: boolean;
}) {
  const gt = useGT();
  const used = props.contextWindow.usedTokens;
  const max = props.contextWindow.maxTokens;
  const [usedBefore, setUsedBefore] = useState<number | null>(null);
  const freed =
    usedBefore !== null && !props.isCompacting && used < usedBefore ? usedBefore - used : null;
  const untilCompact =
    props.contextWindow.autoCompactThreshold != null
      ? Math.max(0, props.contextWindow.autoCompactThreshold - used)
      : null;
  const percent = props.percent === null ? null : Math.round(props.percent);
  const compact = props.onCompact;
  return (
    <View className="gap-1.5">
      <View className="flex-row items-baseline justify-between px-5">
        <Text className="text-sm font-t3-medium text-foreground-muted">{gt`Context`}</Text>
        <Text className="text-xs tabular-nums text-foreground-muted">
          {max != null ? `${formatTokens(used)} / ${formatTokens(max)}` : formatTokens(used)}
        </Text>
      </View>
      <View className="mx-4 gap-2 rounded-2xl bg-subtle p-4">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <Text className="text-base font-t3-medium text-foreground">
            {percent !== null
              ? gt`${{ percent }}% used`
              : gt`${{ tokens: formatTokens(used) }} used`}
          </Text>
          <View className="flex-row items-center gap-1.5">
            {untilCompact !== null ? (
              <Text className="text-sm text-foreground-muted">
                {gt`${{ tokens: formatTokens(untilCompact) }} until auto-compact`}
              </Text>
            ) : null}
            {props.isCompacting ? (
              <View className="flex-row items-center gap-1">
                <AppActivityIndicator size="small" />
                <Text className="text-sm text-foreground-muted">{gt`Compacting…`}</Text>
              </View>
            ) : compact ? (
              <>
                {untilCompact !== null ? (
                  <Text className="text-sm text-foreground-muted">·</Text>
                ) : null}
                <Pressable
                  testID="composer-usage-compact"
                  accessibilityRole="button"
                  hitSlop={8}
                  className="active:opacity-60"
                  onPress={() => {
                    setUsedBefore(used);
                    compact();
                  }}
                >
                  <Text className="text-sm font-t3-medium text-foreground underline">
                    {gt`Compact now`}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
        <View className="h-1 overflow-hidden rounded-full bg-subtle-strong">
          <View
            className="h-full rounded-full bg-foreground/60"
            style={{ width: `${percent ?? 0}%` }}
          />
        </View>
        {props.isCompacting ? (
          <Text className="text-xs text-foreground-muted">
            {gt`Summarizing earlier messages to free up space…`}
          </Text>
        ) : freed !== null ? (
          <Text className="text-xs text-emerald-600">
            {gt`Compacted. Freed ${{ tokens: formatTokens(freed) }}.`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function useVerdict(state: MobileUsageRingState, contextWindow: ContextWindowSnapshot | null) {
  const gt = useGT();
  switch (state.verdict) {
    case "error-context":
      return {
        dot: "bg-danger-foreground",
        title: gt`Context nearly full`,
        subtitle: gt`Auto-compact will trigger soon. Compact now or start a new thread.`,
      };
    case "error-usage":
      return {
        dot: "bg-danger-foreground",
        title: gt`Usage almost exhausted`,
        subtitle: gt`The most constrained window is nearly empty until it resets.`,
      };
    case "warning-context":
      return {
        dot: "bg-warning-foreground",
        title: gt`Context is running high`,
        subtitle: gt`Consider compacting before long tasks.`,
      };
    case "warning-usage":
      return {
        dot: "bg-warning-foreground",
        title: gt`Usage is running low`,
        subtitle: gt`At the current pace, the window may not last until it resets.`,
      };
    case "usage-access":
      return {
        dot: "bg-blue-500",
        title: gt`Usage needs your permission`,
        subtitle: contextWindow
          ? gt`Context window is in a healthy range.`
          : gt`Allow usage access to show this agent's limits.`,
      };
    case "healthy":
      return {
        dot: "bg-emerald-500",
        title: gt`Looking good`,
        subtitle:
          contextWindow && state.accounts.length > 0
            ? gt`Context and usage are both in a healthy range.`
            : contextWindow
              ? gt`Context window is in a healthy range.`
              : gt`Usage limits are in a healthy range.`,
      };
  }
}
