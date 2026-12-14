/**
 * [INPUT]: Merged usage totals and the active chart metric (Cost or Tokens).
 * [OUTPUT]: Provider rows with icons, legend dots, shares, and totals embedded directly below the Usage chart.
 * [POS]: Combines the chart legend and provider breakdown into one card section on mobile Usage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { formatCount, formatPercent, formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { part, plural, useGT } from "gt-react-native";
import { View } from "react-native";

import { ProviderIcon } from "../../../components/ProviderIcon";
import { AppText as Text } from "../../../components/ui/AppText";
import { useFormattingLocale } from "../../../i18n/formattingLocale";
import type { UsageChartMetric } from "../../usage/usageChartData";
import { PROVIDER_LABEL, useProviderColors } from "../../usage/usageProviders";
import { usageProviderDriverKind } from "./usageFilterSheet.logic";

export function UsageMergedProviders(props: {
  readonly merged: MergedUsage;
  readonly metric: UsageChartMetric;
}) {
  const { merged, metric } = props;
  const colors = useProviderColors();
  const gt = useGT();
  const locale = useFormattingLocale();

  if (merged.providers.length === 0) return null;

  // Hermes lacks toSorted.
  const ordered = [...merged.providers].sort((left, right) =>
    metric === "cost"
      ? right.costUsd - left.costUsd || right.totalTokens - left.totalTokens
      : right.totalTokens - left.totalTokens || right.costUsd - left.costUsd,
  );

  return (
    <View className="gap-3.5 border-t border-border-subtle pt-3.5">
      {ordered.map((provider) => {
        const share = metric === "cost" ? provider.costShare : provider.tokenShare;
        const primary =
          metric === "cost"
            ? formatUsd(provider.costUsd, locale)
            : formatTokens(provider.totalTokens, locale);
        const secondary =
          metric === "cost"
            ? gt`${{ tokens: formatTokens(provider.totalTokens, locale) }} ${plural(
                { n: Math.round(provider.totalTokens) },
                { one: "token", other: "tokens" },
              )}`
            : formatUsd(provider.costUsd, locale);
        const meta = gt`${{ share: formatPercent(share, undefined, locale) }} · ${plural(
          { count: provider.sessions },
          {
            one: part`${{ sessions: formatCount(provider.sessions, locale) }} session`,
            other: part`${{ sessions: formatCount(provider.sessions, locale) }} sessions`,
          },
        )}`;

        return (
          <View key={provider.provider} className="flex-row items-center gap-3">
            <View className="size-6 shrink-0 items-center justify-center">
              <ProviderIcon provider={usageProviderDriverKind(provider.provider)} size={20} />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text textRole="body" numberOfLines={1} className="font-t3-medium text-foreground">
                {PROVIDER_LABEL[provider.provider]}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <View
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: colors[provider.provider] }}
                />
                <Text
                  textRole="footnote"
                  numberOfLines={1}
                  className="shrink tabular-nums text-foreground-muted"
                >
                  {meta}
                </Text>
              </View>
            </View>
            <View className="shrink-0 items-end gap-0.5">
              <Text textRole="body" className="font-t3-semibold tabular-nums text-foreground">
                {primary}
              </Text>
              <Text textRole="footnote" className="tabular-nums text-foreground-muted">
                {secondary}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
