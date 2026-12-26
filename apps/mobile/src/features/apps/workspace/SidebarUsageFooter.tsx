/**
 * [INPUT]: Device usage display choice and provider windows from connected environments.
 * [OUTPUT]: A usage shortcut or account rings at the end of the thread list.
 * [POS]: Shared by the phone home list and split-view sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { ServerProvider } from "@t3tools/contracts/server";
import { collectProviderUsageLimits } from "@t3tools/shared/usageLimits";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { View, Pressable } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { ProviderInstanceIcon } from "../../../components/ProviderIcon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { useNowMinuteMs } from "../../../lib/clock";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { environmentServerConfigsAtom } from "../../../state/server";
import { deriveMobileUsageRing, type MobileUsageRingState } from "./composerUsageRing.logic";

function AgentRing({
  provider,
  state,
}: {
  readonly provider: ServerProvider;
  readonly state: MobileUsageRingState;
}) {
  const { color: track } = useResolveClassNames("text-border");
  const { color: ink } = useResolveClassNames(
    state.tone === "warning"
      ? "text-warning-foreground"
      : state.tone === "error"
        ? "text-danger-foreground"
        : "text-foreground-muted",
  );
  const length = 2 * Math.PI * 11;
  return (
    <View className="size-7 items-center justify-center">
      <Svg width={26} height={26} style={{ position: "absolute" }} viewBox="0 0 26 26">
        <Circle cx={13} cy={13} r={11} stroke={String(track)} strokeWidth={2} fill="none" />
        <Circle
          cx={13}
          cy={13}
          r={11}
          stroke={String(ink)}
          strokeWidth={2}
          fill="none"
          strokeDasharray={[length, length]}
          strokeDashoffset={length * (1 - state.fillPercent / 100)}
          rotation={-90}
          origin="13,13"
        />
      </Svg>
      <ProviderInstanceIcon
        size={13}
        provider={provider.driver}
        displayName={resolveProviderInstanceDisplayName(provider)}
      />
    </View>
  );
}

export function SidebarUsageFooter() {
  const gt = useGT();
  const navigation = useNavigation();
  const button = useAtomValue(
    mobilePreferencesAtom,
    (r) => AsyncResult.isSuccess(r) && r.value.sidebarUsageStyle === "button",
  );
  const configs = useAtomValue(environmentServerConfigsAtom);
  const now = useNowMinuteMs(!button && configs.size > 0);
  if (!configs.size) return null;
  const rings = new Map<string, { provider: ServerProvider; state: MobileUsageRingState }>();
  if (!button)
    for (const config of configs.values()) {
      for (const provider of config.providers) {
        if (!provider.enabled) continue;
        const report = collectProviderUsageLimits(
          provider.instanceId,
          config.providers,
          config.usageLimitSources ?? [],
          now,
        );
        const state = deriveMobileUsageRing({ report, contextWindow: null });
        if (!state) continue;
        const prev = rings.get(provider.driver);
        if (!prev || prev.state.fillPercent < state.fillPercent)
          rings.set(provider.driver, { provider, state });
      }
    }
  return (
    <View className="items-start px-2 py-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Usage`}
        onPress={() => navigation.navigate("SettingsUsage")}
        className="min-h-11 min-w-11 flex-row flex-wrap items-center justify-center gap-1 px-1 active:opacity-60"
      >
        {rings.size ? (
          [...rings.values()].map(({ provider, state }) => (
            <AgentRing key={provider.driver} provider={provider} state={state} />
          ))
        ) : (
          <SymbolView name="chart.bar.xaxis" size={19} tintColorClassName="accent-icon-muted" />
        )}
      </Pressable>
    </View>
  );
}
