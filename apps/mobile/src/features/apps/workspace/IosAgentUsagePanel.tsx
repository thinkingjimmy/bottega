/**
 * [INPUT]: The selected provider's account limits, current conversation context and its breakdown.
 * [OUTPUT]: Scrollable grouped usage cards and the shared account access flow for the iOS sheet.
 * [POS]: Shows the same account rows as Usage settings under the composer's usage tab.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigation } from "@react-navigation/native";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { READABLE_WIDTH_STYLE } from "../../../components/ui/listMetrics";
import { LiquidAccountLimits as AccountLimits } from "../usage/LiquidUsageLimitsSection";
import { UsageAccessDialog } from "./ComposerUsageRing";
import { IosAgentSettingRow } from "./IosAgentSettingRow";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";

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
  const insets = useSafeAreaInsets();
  const surface = useIosAgentSheetSurface();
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
      alwaysBounceVertical
      automaticallyAdjustsScrollIndicatorInsets
      showsVerticalScrollIndicator={false}
      onContentSizeChange={() => {
        if (props.detailsExpanded && !revealedDetails.current)
          scroll.current?.scrollToEnd({ animated: true });
        revealedDetails.current = props.detailsExpanded;
      }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      className="flex-1"
      style={[READABLE_WIDTH_STYLE, { backgroundColor: surface.sheetBg }]}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: insets.bottom + 24,
        gap: 20,
      }}
    >
      {props.contextSection}
      <View className="gap-2">
        <Text
          accessibilityRole="header"
          className="px-3 text-xs font-t3-semibold text-foreground-muted"
        >
          {gt`Account usage`}
        </Text>
        {visibleAccounts.length > 0 || accessPrompt ? (
          <View
            className="overflow-hidden rounded-[22px]"
            style={{
              backgroundColor: surface.cardBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.borderColor,
            }}
          >
            {accessPrompt && props.provider ? (
              <IosAgentSettingRow
                label={gt`Needs permission`}
                value={resolveProviderInstanceDisplayName(props.provider)}
                isLast={visibleAccounts.length === 0}
                surfaceBg={surface.cardBg}
                separatorColor={surface.separatorColor}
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
                className="min-h-[48px] flex-row items-center justify-between px-4 active:opacity-60"
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: surface.separatorColor,
                }}
                onPress={() => {
                  props.onClose();
                  navigation.navigate("SettingsUsage");
                }}
              >
                <Text className="text-base font-t3-medium text-foreground">{gt`Open usage`}</Text>
                <SymbolView
                  name="arrow.up.right"
                  size={14}
                  tintColorClassName="accent-icon-muted"
                  type="monochrome"
                />
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View
            className="rounded-[22px] px-4 py-3.5"
            style={{
              backgroundColor: surface.cardBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: surface.borderColor,
            }}
          >
            <Text className="text-sm text-foreground-muted">{gt`No usage data yet`}</Text>
          </View>
        )}
      </View>
      {props.details}
    </ScrollView>
  );
}
