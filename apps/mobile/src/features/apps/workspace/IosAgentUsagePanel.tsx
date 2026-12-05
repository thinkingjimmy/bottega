/**
 * [INPUT]: The selected provider's account limits, current conversation context and its breakdown.
 * [OUTPUT]: Scrollable usage sections and the shared account access flow for the iOS sheet.
 * [POS]: Shows the same account rows as Usage settings under the composer's usage tab.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigation } from "@react-navigation/native";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId, ServerProvider, UsageLimitsReport } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View, type ScrollViewInstance } from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AccountLimits } from "../../usage/UsageLimitsSection";
import { UsageAccessDialog } from "./ComposerUsageRing";
import { IosAgentSettingRow } from "./IosAgentSettingRow";

export function IosAgentUsagePanel(props: {
  readonly environmentId: EnvironmentId | null;
  readonly environmentLabel: string;
  readonly provider: ServerProvider | undefined;
  readonly report: UsageLimitsReport | null;
  readonly contextSection: ReactNode;
  readonly details: ReactNode;
  readonly detailsExpanded: boolean;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const [asking, setAsking] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const revealedDetails = useRef(false);
  const accounts = props.report?.accounts ?? [];
  const visibleAccounts = accounts.filter((account) => !account.limits.needsUsageAccess);
  const accessPrompt =
    props.provider &&
    props.environmentId &&
    accounts.some((account) => account.limits.needsUsageAccess)
      ? {
          environmentId: props.environmentId,
          environmentLabel: props.environmentLabel,
          instanceId: props.provider.instanceId,
          driver: props.provider.driver,
        }
      : null;
  const now = props.report ? Date.parse(props.report.createdAt) : 0;

  if (asking && accessPrompt) {
    return <UsageAccessDialog prompt={accessPrompt} onClose={() => setAsking(false)} />;
  }

  return (
    <ScrollView
      ref={scroll}
      testID="composer-usage-panel"
      onContentSizeChange={() => {
        if (props.detailsExpanded && !revealedDetails.current)
          scroll.current?.scrollToEnd({ animated: true });
        revealedDetails.current = props.detailsExpanded;
      }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 pb-6 pt-5"
    >
      {props.contextSection}
      <View className="gap-1.5">
        <Text
          accessibilityRole="header"
          className="px-5 text-sm font-t3-medium text-foreground-muted"
        >
          {gt`Account usage`}
        </Text>
        <View className="mx-4 overflow-hidden rounded-2xl bg-grouped-card">
          {accessPrompt && props.provider ? (
            <IosAgentSettingRow
              label={gt`Needs permission`}
              value={resolveProviderInstanceDisplayName(props.provider)}
              isLast={visibleAccounts.length === 0}
              onPress={() => setAsking(true)}
            />
          ) : null}
          {visibleAccounts.map((account, index) => (
            <AccountLimits
              key={account.id}
              dense
              first={index === 0}
              driver={account.driver}
              accentColor={account.accentColor}
              label={account.displayName?.trim() || account.label}
              instanceLabel={account.displayName?.trim() || account.label}
              detail={account.plan}
              limits={account.limits}
              now={now}
            />
          ))}
          {visibleAccounts.length > 0 ? (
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
          ) : null}
        </View>
        {visibleAccounts.length === 0 && !accessPrompt ? (
          <Text className="px-5 text-base text-foreground-muted">{gt`No usage data yet`}</Text>
        ) : null}
      </View>
      {props.details}
    </ScrollView>
  );
}
