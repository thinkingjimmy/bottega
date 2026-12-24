/**
 * [INPUT]: The selected model, its provider's account windows and the active conversation.
 * [OUTPUT]: The composer Agent button and the context and usage tab of its sheet.
 * [POS]: Uses the same limits, context report and compact action as the thread on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig, ServerProvider } from "@t3tools/contracts/server";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { contextBreakdownRows } from "@t3tools/shared/bottega/contextBreakdown";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { collectProviderUsageLimits } from "@t3tools/shared/usageLimits";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { ProviderInstanceIcon } from "../../../components/ProviderIcon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useNowMinuteMs } from "../../../lib/clock";
import type { ModelOption } from "../../../lib/modelOptions";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { useEnvironmentQuery } from "../../../state/query";
import { environmentServerConfigsAtom } from "../../../state/server";
import { useAgentSheetContext, type AgentSheetPresentation } from "./agentSheetSession";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";
import { IosAgentUsagePanel } from "./IosAgentUsagePanel";
import { contextTone, deriveMobileUsageRing } from "./composerUsageRing.logic";

function useUsageReport(config: ServerConfig | null, selection: ModelSelection | null) {
  const now = useNowMinuteMs(config !== null && selection !== null);
  return config && selection
    ? collectProviderUsageLimits(
        selection.instanceId,
        config.providers,
        config.usageLimitSources ?? [],
        now,
        selection.model,
      )
    : null;
}

export function IosAgentButton(props: {
  readonly size?: "regular" | "large";
  readonly selection: ModelSelection;
  readonly option: ModelOption | null;
  readonly provider: ServerProvider | null;
  readonly config: ServerConfig | null;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { scale } = useAndroidControlSizing();
  const large = props.size === "large";
  const ringSize = Math.round((large ? 28 : 24) * scale);
  const ringCenter = ringSize / 2;
  const ringStroke = (large ? 2 : 1.75) * scale;
  const ringRadius = ringCenter - ringStroke;
  const iconSize = Math.round((large ? 15 : 13) * scale);
  const report = useUsageReport(props.config, props.selection);
  const state = deriveMobileUsageRing({ contextWindow: props.contextWindow, report });
  const { color: stroke } = useResolveClassNames(
    state?.tone === "error"
      ? "text-danger-foreground"
      : state?.tone === "warning"
        ? "text-warning-foreground"
        : "text-foreground-muted",
  );
  const { color: track } = useResolveClassNames("text-border");
  const label = props.provider
    ? resolveProviderInstanceDisplayName(props.provider)
    : props.selection.instanceId;
  const ringLength = 2 * Math.PI * ringRadius;
  return (
    <Pressable
      testID="composer-agent-button"
      accessibilityRole="button"
      accessibilityLabel={gt`Models`}
      accessibilityHint={gt`Choose a model or view usage`}
      accessibilityValue={{
        text: [
          label,
          props.option?.label ?? props.selection.model,
          state?.contextPercent != null
            ? gt`${{ percent: Math.round(state.contextPercent) }}% used`
            : null,
          state?.needsUsageAccess ? gt`Needs permission` : null,
        ]
          .filter(Boolean)
          .join(", "),
      }}
      className="size-[44px] shrink-0 items-center justify-center active:opacity-60"
      onPress={props.onPress}
    >
      <View pointerEvents="none" className="absolute">
        <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
          <Circle
            cx={ringCenter}
            cy={ringCenter}
            r={ringRadius}
            fill="none"
            stroke={track}
            strokeWidth={ringStroke}
          />
          {state && state.fillPercent > 0 ? (
            <Circle
              cx={ringCenter}
              cy={ringCenter}
              r={ringRadius}
              fill="none"
              stroke={stroke}
              strokeWidth={ringStroke}
              strokeLinecap="round"
              strokeDasharray={ringLength}
              strokeDashoffset={ringLength * (1 - state.fillPercent / 100)}
              transform={`rotate(-90 ${ringCenter} ${ringCenter})`}
            />
          ) : null}
        </Svg>
      </View>
      <ProviderInstanceIcon
        provider={props.provider?.driver ?? props.option?.providerDriver}
        displayName={label}
        {...props.option?.providerBadge}
        {...(props.option?.providerIconUrl ? { iconUrl: props.option.providerIconUrl } : {})}
        size={iconSize}
      />
    </Pressable>
  );
}

const categoryLabels: Readonly<Record<string, string>> = {
  messages: msg("Messages"),
  mcp_tools: msg("MCP tools"),
  system_tools: msg("System tools"),
  memory_files: msg("Memory files"),
  skills: msg("Skills"),
  system_prompt: msg("System prompt"),
  mcp_instructions: msg("MCP server instructions"),
  custom_agents: msg("Custom agents"),
  since_update: msg("Since last update"),
  autocompact_buffer: msg("Autocompact buffer"),
  compact_buffer: msg("Compaction buffer"),
  free_space: msg("Free space"),
  system_tools_deferred: msg("System tools (deferred)"),
  mcp_tools_deferred: msg("MCP tools (deferred)"),
};

export function IosAgentUsage(props: {
  readonly environmentId: EnvironmentId | null;
  readonly selection: ModelSelection | null;
  readonly presentation: AgentSheetPresentation;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const surface = useIosAgentSheetSurface();
  const configs = useAtomValue(environmentServerConfigsAtom);
  const config = props.environmentId ? (configs.get(props.environmentId) ?? null) : null;
  const provider = config?.providers.find(
    (item) => item.instanceId === props.selection?.instanceId,
  );
  const report = useUsageReport(config, props.selection);
  const conversation = props.presentation.conversation;
  const source = useAgentSheetContext(props.presentation.route);
  const context =
    !conversation || conversation.instanceId === props.selection?.instanceId ? source : null;
  const usage = props.presentation.contextWindow ?? null;
  const compact =
    conversation && provider?.slashCommands.some((command) => command.name === "compact")
      ? context?.onCompact
      : null;
  const [expanded, setExpanded] = useState(false);
  const result = useEnvironmentQuery(
    expanded &&
      usage &&
      conversation?.hasSession &&
      provider?.reportsContextBreakdown &&
      props.environmentId
      ? orchestrationEnvironment.contextBreakdown({
          environmentId: props.environmentId,
          input: {
            threadId: conversation.threadId,
            providerThreadId: conversation.providerThreadId,
            revision: conversation.activeRunId
              ? `running:${conversation.activeRunId}`
              : usage.updatedAt,
          },
        })
      : null,
  );
  const breakdown =
    usage && result.isSuccess && result.data ? contextBreakdownRows(result.data, usage) : null;
  const used = breakdown?.usedTokens ?? usage?.usedTokens;
  const max = breakdown?.maxTokens ?? usage?.maxTokens;
  const percent =
    used !== undefined && max != null && max > 0
      ? Math.min(100, Math.round((100 * used) / max))
      : null;
  const tone = contextTone(percent ?? 0);
  const threshold = breakdown?.autoCompactThreshold ?? usage?.autoCompactThreshold;
  const categories =
    breakdown?.categories.map((row) => ({
      key: row.id ?? row.label,
      label:
        row.id && Object.hasOwn(categoryLabels, row.id) ? m(categoryLabels[row.id]!) : row.label,
      tokens: row.tokens,
    })) ??
    [
      { key: "input", label: gt`Last input`, tokens: usage?.lastInputTokens },
      { key: "output", label: gt`Last output`, tokens: usage?.lastOutputTokens },
    ].filter((row) => row.tokens != null);
  return (
    <IosAgentUsagePanel
      environmentId={props.environmentId}
      environmentLabel={config?.environment.label ?? BOTTEGA_NAME}
      provider={provider}
      report={report}
      onClose={props.onClose}
      detailsExpanded={expanded}
      contextSection={
        <View className="gap-2">
          <Text
            accessibilityRole="header"
            className="px-3 text-xs font-t3-semibold text-foreground-muted"
          >
            {gt`Context window`}
          </Text>
          <View
            className="gap-2.5 rounded-[22px] p-4"
            style={{
              backgroundColor: surface.cardBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.borderColor,
            }}
          >
            <View className="flex-row items-baseline justify-between gap-2">
              <Text className="text-base font-t3-semibold text-foreground">
                {used !== undefined
                  ? max != null
                    ? gt`${{ used: formatTokens(used) }} / ${{ max: formatTokens(max) }} tokens`
                    : gt`${{ tokens: formatTokens(used) }} used`
                  : gt`No context data yet`}
              </Text>
              {percent !== null ? (
                <Text className="text-sm font-t3-semibold tabular-nums text-foreground">
                  {gt`${{ percent }}% used`}
                </Text>
              ) : null}
            </View>
            {percent !== null ? (
              <View
                className="h-1.5 overflow-hidden rounded-full"
                style={{ backgroundColor: surface.progressTrackColor }}
              >
                <View
                  className={
                    tone === "error"
                      ? "h-full rounded-full bg-danger-foreground"
                      : tone === "warning"
                        ? "h-full rounded-full bg-warning-foreground"
                        : "h-full rounded-full bg-foreground"
                  }
                  style={{ width: `${percent}%` }}
                />
              </View>
            ) : null}
            {used !== undefined && threshold != null ? (
              <Text className="text-xs text-foreground-muted">{gt`${{ tokens: formatTokens(Math.max(0, threshold - used)) }} until auto-compact`}</Text>
            ) : null}
          </View>
        </View>
      }
      details={
        usage ? (
          <View
            className="overflow-hidden rounded-[22px]"
            style={{
              backgroundColor: surface.cardBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.borderColor,
            }}
          >
            <Pressable
              className="min-h-[48px] flex-row items-center justify-between px-4 active:opacity-60"
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setExpanded(!expanded)}
            >
              <Text className="text-base font-t3-medium text-foreground">{gt`Context breakdown`}</Text>
              <SymbolView
                name={expanded ? "chevron.down" : "chevron.right"}
                size={13}
                tintColorClassName="accent-chevron"
              />
            </Pressable>
            {expanded ? (
              <View
                className="gap-1 px-4 py-2"
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: surface.separatorColor,
                }}
              >
                {result.isPending ? <AppActivityIndicator size="small" /> : null}
                {categories.map((row) => (
                  <View
                    key={row.key}
                    className="min-h-9 flex-row items-center justify-between gap-3"
                  >
                    <Text className="shrink text-sm text-foreground">{row.label}</Text>
                    <Text className="text-sm tabular-nums text-foreground-muted">
                      {formatTokens(row.tokens!)}
                    </Text>
                  </View>
                ))}
                {!result.isPending && categories.length === 0 ? (
                  <Text className="py-2 text-sm text-foreground-muted">{gt`No breakdown available`}</Text>
                ) : null}
                {context?.isCompacting ? (
                  <Text className="py-3 text-sm text-foreground-muted">{gt`Compacting…`}</Text>
                ) : compact ? (
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-[44px] justify-center active:opacity-60"
                    onPress={compact}
                  >
                    <Text className="text-base font-t3-medium text-primary">{gt`Compact now`}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null
      }
    />
  );
}
