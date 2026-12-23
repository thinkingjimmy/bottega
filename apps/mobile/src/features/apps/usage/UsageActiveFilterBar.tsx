/**
 * [INPUT]: Active environment and provider filter chips, single-chip remove callbacks, and a reset-all callback.
 * [OUTPUT]: A compact wrap row of removable filter pills with a trailing Reset action.
 * [POS]: Surfaces active Usage filter scope and quick-clear controls directly above the chart card.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { useProviderColors } from "../../usage/usageProviders";
import type { UsageActiveFilterChip } from "./usageFilterSheet.logic";

export function UsageActiveFilterBar(props: {
  readonly chips: ReadonlyArray<UsageActiveFilterChip>;
  readonly onRemoveEnvironment: (environmentId: EnvironmentId) => void;
  readonly onRemoveProvider: (provider: UsageProviderKind) => void;
  readonly onResetAll: () => void;
}) {
  const gt = useGT();
  const providerColors = useProviderColors();

  if (props.chips.length === 0) return null;

  return (
    <View testID="usage-active-filter-bar" className="flex-row items-center justify-between gap-2">
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
        {props.chips.map((chip) => (
          <Pressable
            key={chip.key}
            testID={`usage-filter-chip-${chip.key}`}
            accessibilityRole="button"
            accessibilityLabel={gt`Remove ${{ filter: chip.label }} filter`}
            hitSlop={7}
            onPress={() =>
              chip.kind === "environment"
                ? props.onRemoveEnvironment(chip.environmentId)
                : props.onRemoveProvider(chip.provider)
            }
            className="min-h-[30px] flex-row items-center gap-1.5 rounded-full border border-border-subtle bg-grouped-card px-2.5 py-1 active:opacity-70"
          >
            {chip.kind === "environment" ? (
              <EnvironmentMachineSymbol
                kind={chip.machineKind}
                size={12}
                tintColorClassName="accent-icon-muted"
              />
            ) : (
              <View
                className="size-2 rounded-full"
                style={{ backgroundColor: providerColors[chip.provider] }}
              />
            )}
            <Text
              textRole="footnote"
              numberOfLines={1}
              className="max-w-[160px] font-t3-medium text-foreground"
            >
              {chip.label}
            </Text>
            <SymbolView
              name="xmark"
              size={10}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
              weight="bold"
            />
          </Pressable>
        ))}
      </View>

      <Pressable
        testID="usage-active-filter-reset"
        accessibilityRole="button"
        accessibilityLabel={gt`Reset filters`}
        hitSlop={8}
        onPress={props.onResetAll}
        className="shrink-0 justify-center px-1 py-1 active:opacity-60"
      >
        <Text textRole="footnote" className="font-t3-semibold text-foreground-muted">
          {gt({ context: "clear active usage filters" })`Reset`}
        </Text>
      </Pressable>
    </View>
  );
}
