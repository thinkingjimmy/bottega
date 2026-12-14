/**
 * [INPUT]: Selected provider labels, selected environment labels, active window label, and Reset / Edit actions.
 * [OUTPUT]: A rounded empty-state card explaining why no usage matched the active filters with recovery buttons.
 * [POS]: Replaces plain empty text on mobile Usage when provider/environment filters return zero activity.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";

export function UsageFilteredEmptyCard(props: {
  readonly controls?: ReactNode;
  readonly providerLabels: ReadonlyArray<string>;
  readonly environmentLabels: ReadonlyArray<string>;
  readonly windowLabel: string;
  readonly onResetFilters: () => void;
  readonly onEditFilters: () => void;
}) {
  const gt = useGT();
  const providerSummary = props.providerLabels.join(", ");
  const environmentSummary = props.environmentLabels.join(", ");

  const detail =
    providerSummary && environmentSummary
      ? gt`No recorded activity for ${{ providers: providerSummary }} on ${{ environments: environmentSummary }} (${{ window: props.windowLabel }}).`
      : providerSummary
        ? gt`No recorded activity for ${{ providers: providerSummary }} (${{ window: props.windowLabel }}).`
        : gt`No recorded activity matches these filters (${{ window: props.windowLabel }}).`;

  return (
    <View
      testID="usage-filtered-empty-card"
      className="gap-4 rounded-[24px] border-continuous bg-grouped-card p-4"
    >
      {props.controls}
      <View className="items-center gap-4 px-2 py-8">
        <View className="size-14 items-center justify-center rounded-full border border-border-subtle bg-screen">
          <SymbolView
            name="line.3.horizontal.decrease"
            size={22}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
        </View>

        <View className="max-w-[272px] items-center gap-1.5">
          <Text textRole="headline" className="text-center font-t3-semibold text-foreground">
            {gt`No usage matches these filters`}
          </Text>
          <Text textRole="footnote" className="text-center text-foreground-muted">
            {detail}
          </Text>
        </View>

        <View className="flex-row flex-wrap items-center justify-center gap-2.5 pt-1">
          <Pressable
            testID="usage-empty-reset-filters"
            accessibilityRole="button"
            accessibilityLabel={gt`Reset filters`}
            onPress={props.onResetFilters}
            className="min-h-11 items-center justify-center rounded-full bg-primary px-5 active:opacity-75"
          >
            <Text textRole="footnote" className="font-t3-semibold text-primary-foreground">
              {gt`Reset filters`}
            </Text>
          </Pressable>

          <Pressable
            testID="usage-empty-edit-filters"
            accessibilityRole="button"
            accessibilityLabel={gt`Edit filters`}
            onPress={props.onEditFilters}
            className="min-h-11 items-center justify-center rounded-full border border-border-subtle bg-screen px-4 active:opacity-75"
          >
            <Text textRole="footnote" className="font-t3-medium text-foreground">
              {gt`Edit filters`}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
