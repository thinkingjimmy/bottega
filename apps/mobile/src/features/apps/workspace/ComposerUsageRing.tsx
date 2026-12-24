/**
 * [INPUT]: Context window, usage limits report, compact action, and the agent's environment.
 * [OUTPUT]: ComposerUsageRing: the composer ring and its context, usage and access sections.
 * [POS]: Mobile counterpart of the web ring; a sheet on phones, anchored in split view.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { UsageAccessPrompt } from "@t3tools/client-runtime/state/usage-access";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { paceOf, remainingPercent, resetCountdown } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { msg, useGT, useMessages } from "gt-react-native";
import { type ReactNode, useRef, useState } from "react";
import { Pressable, ScrollView, View, type ViewInstance } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { ComposerInlineControl } from "../../../components/ComposerToolbar";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { UsageAccessCard } from "../../usage/UsageAccessCard";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { type AndroidPickerAnchor, measurePickerAnchor } from "./AndroidPickerOverlay";
import { ComposerPanel } from "./ComposerPanel";
import { deriveMobileUsageRing, type MobileUsageRingState } from "./composerUsageRing.logic";

const RING_RADIUS = 5.5;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const PANEL_HEIGHT = 460;
const ACCESS_DIALOG_HEIGHT = 520;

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
  const [panel, setPanel] = useState<{
    readonly anchor?: AndroidPickerAnchor;
    readonly access?: boolean;
  } | null>(null);
  const { layout } = useAdaptiveWorkspaceLayout();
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
      {/* One Modal for both, so asking for access swaps its content instead of presenting another. */}
      {panel ? (
        <ComposerPanel
          anchor={panel.access ? undefined : panel.anchor}
          dialog={panel.access === true}
          height={panel.access ? ACCESS_DIALOG_HEIGHT : PANEL_HEIGHT}
          width={panel.access ? 400 : 360}
          onClose={() => setPanel(null)}
        >
          {panel.access && props.agent ? (
            <UsageAccessDialog
              prompt={{
                environmentId: props.environmentId,
                environmentLabel: props.environmentLabel,
                instanceId: props.agent.instanceId,
                driver: props.agent.driver,
              }}
              onClose={() => setPanel(null)}
            />
          ) : (
            <UsagePanel
              {...props}
              state={state}
              sheet={!(layout.usesSplitView && panel.anchor)}
              onAskAccess={() => setPanel({ access: true })}
              onClose={() => setPanel(null)}
            />
          )}
        </ComposerPanel>
      ) : null}
    </>
  );
}

export function UsageAccessDialog(props: {
  readonly prompt: UsageAccessPrompt;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  return (
    <View>
      <ScrollView
        testID="composer-usage-access-dialog"
        style={{ maxHeight: ACCESS_DIALOG_HEIGHT }}
        contentContainerClassName="px-5 pb-5 pt-3"
      >
        <UsageAccessCard prompts={[props.prompt]} onAnswered={props.onClose} />
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Close`}
        hitSlop={8}
        className="absolute right-3 top-3 size-8 items-center justify-center rounded-full bg-subtle active:opacity-70"
        onPress={props.onClose}
      >
        <SymbolView
          name="xmark"
          size={12}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      </Pressable>
    </View>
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

const PACE_LABEL = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
} as const;

/** A section under a hairline, titled on the left with its action on the right. */
function Section(props: {
  readonly title: string;
  readonly trailing?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View className="border-t border-border-subtle px-[18px] py-3.5">
      <View className="min-h-[22px] flex-row items-center justify-between gap-2 pb-2">
        <Text
          className="min-w-0 shrink text-[13px] font-t3-medium text-foreground-muted"
          numberOfLines={1}
        >
          {props.title}
        </Text>
        {props.trailing}
      </View>
      {props.children}
    </View>
  );
}

function Track(props: { readonly percent: number; readonly className: string }) {
  return (
    <View className="h-1 overflow-hidden rounded-full bg-subtle-strong">
      <View
        className={cn("h-full rounded-full", props.className)}
        style={{ width: `${Math.max(0, Math.min(100, props.percent))}%` }}
      />
    </View>
  );
}

function UsagePanel(
  props: Parameters<typeof ComposerUsageRing>[0] & {
    readonly state: MobileUsageRingState;
    readonly sheet: boolean;
    readonly onAskAccess: () => void;
    readonly onClose: () => void;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const { state } = props;
  const verdict = useVerdict(state, props.contextWindow);
  const now = props.report ? Date.parse(props.report.createdAt) : 0;
  const plans = [...new Set(state.accounts.flatMap((account) => account.plan ?? []))];
  const title = gt`Context and usage`;

  const header = props.sheet ? (
    <View className="h-12 flex-row items-center px-3 pt-1.5">
      <View className="size-8" />
      <Text className="flex-1 text-center text-[17px] font-t3-semibold text-foreground">
        {title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Close`}
        hitSlop={8}
        className="size-8 items-center justify-center rounded-full bg-subtle active:opacity-70"
        onPress={props.onClose}
      >
        <SymbolView
          name="xmark"
          size={12}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      </Pressable>
    </View>
  ) : null;

  const openUsage = (
    <Pressable
      accessibilityRole="link"
      hitSlop={10}
      className="flex-row items-center gap-1 active:opacity-60"
      onPress={() => {
        props.onClose();
        navigation.navigate("SettingsUsage");
      }}
    >
      <Text className="text-[13px] font-t3-medium text-foreground-muted">{gt`Open usage`}</Text>
      <SymbolView
        name="arrow.up.right"
        size={12}
        tintColorClassName="accent-icon-muted"
        type="monochrome"
      />
    </Pressable>
  );

  return (
    <>
      {header}
      <ScrollView testID="composer-usage-panel" contentContainerClassName="pb-8">
        <View className="gap-1 px-[18px] pb-3.5 pt-4">
          <View className="flex-row items-center gap-2">
            <View className={cn("size-2 rounded-full", verdict.dot)} />
            <Text className="text-base font-t3-semibold text-foreground">{verdict.title}</Text>
          </View>
          <Text className="text-[13px] leading-[19px] text-foreground-muted">
            {verdict.subtitle}
          </Text>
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
          <Section
            title={gt`Usage`}
            trailing={
              <Pressable
                testID="composer-usage-ask-access"
                accessibilityRole="button"
                hitSlop={10}
                className="flex-row items-center gap-1.5 active:opacity-60"
                onPress={props.onAskAccess}
              >
                <View className="size-1.5 rounded-full bg-blue-500" />
                <Text className="text-[13px] font-t3-medium text-blue-600">
                  {gt`Needs permission`}
                </Text>
                <SymbolView
                  name="arrow.up.right"
                  size={11}
                  tintColorClassName="accent-blue-600"
                  type="monochrome"
                />
              </Pressable>
            }
          >
            <View className="gap-[13px]" aria-hidden>
              {[62, 38].map((width) => (
                <View key={width} className="gap-[7px]">
                  <View className="flex-row items-center justify-between">
                    <View className="h-2.5 w-28 rounded bg-subtle-strong" />
                    <View className="h-2.5 w-20 rounded bg-subtle-strong" />
                  </View>
                  <View className="h-1 overflow-hidden rounded-full bg-subtle-strong">
                    <View
                      className="h-full rounded-full bg-subtle"
                      style={{ width: `${width}%` }}
                    />
                  </View>
                </View>
              ))}
            </View>
          </Section>
        ) : null}

        {state.accounts.length > 0 ? (
          <Section
            title={plans.length === 1 ? gt`Usage · ${{ plan: plans[0] }}` : gt`Usage`}
            trailing={openUsage}
          >
            <View className="gap-[13px]">
              {state.accounts.flatMap((account) =>
                account.limits.windows.map((window) => {
                  const left = remainingPercent(window);
                  const countdown = resetCountdown(window, now);
                  const pace = paceOf(window, now);
                  const label =
                    state.accounts.length > 1 ? `${account.label} ${window.label}` : window.label;
                  return (
                    <View key={`${account.id}:${window.id}`} className="gap-[7px]">
                      <View className="flex-row items-baseline justify-between gap-2">
                        <Text
                          className="min-w-0 shrink text-[15px] font-t3-medium tabular-nums text-foreground"
                          numberOfLines={1}
                        >
                          {gt`${{ label }} · ${{ left }}% left`}
                        </Text>
                        {countdown?.kind === "in" ? (
                          <Text className="shrink-0 text-[13px] text-foreground-muted">
                            {gt`Resets in ${{ duration: formatDuration(countdown.ms, m) }}`}
                          </Text>
                        ) : null}
                      </View>
                      <Track
                        percent={left}
                        className={
                          left <= 10
                            ? "bg-danger-foreground"
                            : left <= 20
                              ? "bg-warning-foreground"
                              : "bg-foreground/80"
                        }
                      />
                      {pace ? (
                        <Text className="text-xs text-foreground-muted">{m(PACE_LABEL[pace])}</Text>
                      ) : null}
                    </View>
                  );
                }),
              )}
            </View>
          </Section>
        ) : null}
      </ScrollView>
    </>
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
    <Section
      title={gt`Context`}
      trailing={
        <Text className="text-[13px] tabular-nums text-foreground-muted">
          {max != null ? `${formatTokens(used)} / ${formatTokens(max)}` : formatTokens(used)}
        </Text>
      }
    >
      <View className="gap-[7px]">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <Text className="text-[15px] font-t3-medium tabular-nums text-foreground">
            {percent !== null
              ? gt`${{ percent }}% used`
              : gt`${{ tokens: formatTokens(used) }} used`}
          </Text>
          <View className="flex-row items-center gap-1.5">
            {untilCompact !== null ? (
              <Text className="text-[13px] text-foreground-muted">
                {gt`${{ tokens: formatTokens(untilCompact) }} until auto-compact`}
              </Text>
            ) : null}
            {props.isCompacting ? (
              <View className="flex-row items-center gap-1">
                <AppActivityIndicator size="small" />
                <Text className="text-[13px] text-foreground-muted">{gt`Compacting…`}</Text>
              </View>
            ) : compact ? (
              <>
                {untilCompact !== null ? (
                  <Text className="text-[13px] text-foreground-subtle">·</Text>
                ) : null}
                <Pressable
                  testID="composer-usage-compact"
                  accessibilityRole="button"
                  hitSlop={12}
                  className="active:opacity-60"
                  onPress={() => {
                    setUsedBefore(used);
                    compact();
                  }}
                >
                  <Text className="text-[13px] font-t3-medium text-foreground">
                    {gt`Compact now`}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
        <Track percent={percent ?? 0} className="bg-foreground/50" />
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
    </Section>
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
