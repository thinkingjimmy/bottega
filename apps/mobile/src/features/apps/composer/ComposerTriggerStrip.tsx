/**
 * [INPUT]: Filtered trigger items, mode/query metadata, item selection handler, and sheet-expand callback.
 * [OUTPUT]: A 44pt Liquid Glass floating Quick Strip docked above the composer for cramped landscape soft-keyboard search.
 * [POS]: Shown while actively filtering `@`, `/`, or `$` when available vertical space is between 44pt and 220pt, keeping the keyboard up.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildComposerTriggerMenuView,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { GlassSurface } from "../../../components/ui/GlassSurface";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { themeColorWithAlpha } from "../../../lib/mobileTheme";
import type { ComposerCommandItem } from "../../threads/composerCommandItem";
import { ComposerTriggerItemIcon } from "./ComposerTriggerItemIcon";
import { buildComposerTriggerStripItems } from "./composerTriggerPresentation.logic";

function stripItemLabel(item: ComposerCommandItem): string {
  if (item.type === "bottega-action") {
    return item.description || item.label;
  }
  return item.label;
}

export function ComposerTriggerStrip(props: {
  readonly items: readonly ComposerCommandItem[];
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly lockedFromDollar: boolean;
  readonly onSelect: (item: ComposerCommandItem) => void;
  readonly onExpand: () => void;
}) {
  const gt = useGT();
  const { colors, colorScheme } = useControlTheme();
  const dark = colorScheme === "dark";

  const view = buildComposerTriggerMenuView({
    mode: props.mode,
    query: props.query,
    items: props.items,
    drilledCategory: null,
    lockedFromDollar: props.lockedFromDollar,
    mruIds: [],
    fallbackRecentIds: [],
  });

  const directItems = buildComposerTriggerStripItems(view);
  const foreground = colors["--color-foreground"];
  const directChipBg = themeColorWithAlpha(foreground, dark ? 0.1 : 0.055);
  const highlightedChipBg = themeColorWithAlpha(foreground, dark ? 0.18 : 0.1);
  const highlightedChipBorder = themeColorWithAlpha(foreground, dark ? 0.24 : 0.14);
  const dividerColor = themeColorWithAlpha(foreground, dark ? 0.18 : 0.14);
  const expandButtonBg = themeColorWithAlpha(foreground, dark ? 0.12 : 0.065);

  return (
    <GlassSurface
      glassEffectStyle="regular"
      tintColorClassName="accent-glass-surface"
      fallbackColor={colors["--color-composer-surface"]}
      fallbackClassName="border-composer-border"
      style={{ borderRadius: 22, borderCurve: "continuous", overflow: "hidden" }}
    >
      <View testID="composer-trigger-strip" className="h-[44px] flex-row items-center">
        <ScrollView
          horizontal
          className="flex-1"
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            alignItems: "center",
            gap: 6,
            paddingLeft: 6,
            paddingRight: 6,
          }}
        >
          {directItems.map((item, index) => {
            const highlighted = index === 0;
            const chipLabel = stripItemLabel(item);
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={chipLabel}
                onPress={() => props.onSelect(item)}
                className="h-[32px] max-w-[160px] flex-row items-center gap-1.5 rounded-full px-2.5 active:opacity-60"
                style={{
                  backgroundColor: highlighted ? highlightedChipBg : directChipBg,
                  borderWidth: highlighted ? StyleSheet.hairlineWidth : 0,
                  borderColor: highlighted ? highlightedChipBorder : "transparent",
                }}
              >
                <ComposerTriggerItemIcon item={item} size={14} ariaHidden />
                <Text
                  className={
                    highlighted
                      ? "shrink font-t3-semibold text-sm text-foreground"
                      : "shrink font-t3-medium text-sm text-foreground"
                  }
                  numberOfLines={1}
                >
                  {chipLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View className="flex-row items-center pl-1 pr-1.5">
          <View
            aria-hidden
            style={{
              width: StyleSheet.hairlineWidth,
              height: 20,
              backgroundColor: dividerColor,
              marginRight: 6,
            }}
          />
          <Pressable
            testID="composer-trigger-strip-expand"
            accessibilityRole="button"
            accessibilityLabel={gt`Expand menu`}
            hitSlop={6}
            onPress={props.onExpand}
            className="size-[32px] items-center justify-center rounded-full active:opacity-60"
            style={{ backgroundColor: expandButtonBg }}
          >
            <SymbolView
              aria-hidden
              name="arrow.down.left.and.arrow.up.right"
              size={14}
              weight="medium"
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          </Pressable>
        </View>
      </View>
    </GlassSurface>
  );
}
