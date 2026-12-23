/**
 * [INPUT]: Composer suggestions, active provider, composer layout/focus metadata, and command selection callback.
 * [OUTPUT]: The native suggestions popover and thin delegation to Bottega's adaptive trigger menu.
 * [POS]: Renders search results and delegates `@`, `/`, and `$` menus across iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isBtwSlashAliasQuery,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import type { ComposerTriggerKind } from "@t3tools/shared/composerTrigger";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { msg, useGT, useMessages } from "gt-react-native";
import { memo } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { GlassSurface } from "../../components/ui/GlassSurface";
// bottega: Align Android's non-glass fallback with the elevated composer card surface.
import { useControlTheme } from "../../components/ui/useControlTheme";
import { usePreventHeaderMinimization } from "../../components/ui/useBarInset";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/cn";
import type { ComposerCommandItem } from "./composerCommandItem";
// bottega: Adaptive @, /, and $ state and shared item icons live under Bottega's features/apps directory.
import { AdaptiveComposerTriggerMenu } from "../apps/composer/AdaptiveComposerTriggerMenu";
import { ComposerTriggerItemIcon } from "../apps/composer/ComposerTriggerItemIcon";

interface ComposerCommandPopoverProps {
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly triggerKind: ComposerTriggerKind | null;
  readonly triggerQuery: string;
  readonly atMessageStart: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  // bottega: Composer height, focus state, sheet search controls, and native editor blur callback drive adaptive trigger presentation.
  readonly composerHeight?: number;
  readonly editorFocused?: boolean;
  readonly sheetSearchQuery: string | null;
  readonly onSheetSearchQueryChange: (query: string | null) => void;
  readonly onDismissEditor?: () => void;
  readonly isLoading: boolean;
  readonly error?: string | null;
  readonly onSelect: (item: ComposerCommandItem) => void;
}

function PopoverSurface(props: { readonly children: React.ReactNode; readonly style?: ViewStyle }) {
  // bottega: Match Android's non-glass fallback to the elevated composer card surface so it aligns with iOS Liquid Glass.
  const { colors } = useControlTheme();
  const baseStyle: ViewStyle = {
    flexShrink: 1,
    borderRadius: 16,
    overflow: "hidden",
    ...props.style,
  };

  return (
    <GlassSurface
      glassEffectStyle="clear"
      tintColorClassName="accent-glass-surface"
      fallbackColor={colors["--color-composer-surface"]}
      fallbackClassName="border-composer-border"
      style={baseStyle}
    >
      {props.children}
    </GlassSurface>
  );
}

function groupLabel(
  triggerKind: ComposerTriggerKind | null,
  items: ReadonlyArray<ComposerCommandItem>,
  resolve: MessageResolver,
): string | null {
  switch (triggerKind) {
    case "pull-request":
      return resolve(msg("Pull requests"));
    case "slash-command":
      return resolve(msg("Commands"));
    case "skill":
      return resolve(msg("Skills"));
    case "path":
      return items.every((item) => item.type === "path")
        ? resolve(msg("Files"))
        : resolve(msg("Mentions"));
    default:
      return null;
  }
}

function emptyText(
  triggerKind: ComposerTriggerKind | null,
  isLoading: boolean,
  resolve: MessageResolver,
): string {
  if (isLoading) {
    return triggerKind === "path" ? resolve(msg("Searching files…")) : resolve(msg("Loading…"));
  }
  switch (triggerKind) {
    case "pull-request":
      return resolve(msg("No matching pull requests."));
    case "path":
      // bottega: Unified @ directory spans files, threads, skills, models, and machines on both platforms.
      return resolve(msg("No matching files, threads, or skills."));
    case "skill":
      return resolve(msg("No skills found. Try @ to browse skills and references."));
    case "slash-command":
      return resolve(msg("No matching commands."));
    default:
      return resolve(msg("No results."));
  }
}

const CommandRow = memo(function CommandRow(props: {
  readonly item: ComposerCommandItem;
  readonly onPress: () => void;
  readonly isLast: boolean;
  readonly slashCommand: boolean;
  readonly showBtwAlias: boolean;
  readonly trailingMeta?: string | undefined;
}) {
  const gt = useGT();
  // bottega: Suppress duplicate descriptions when the trailing type label already names the item kind.
  const redundantDescription =
    !props.slashCommand &&
    props.trailingMeta !== undefined &&
    props.item.description.trim().toLowerCase() === props.trailingMeta.trim().toLowerCase();
  const visibleDescription =
    !props.slashCommand && !redundantDescription && props.item.description
      ? props.item.description
      : null;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      className="min-h-[44px] flex-row items-center gap-2.5 border-border px-3.5 py-2 active:opacity-60"
      style={{ borderBottomWidth: props.isLast ? 0 : StyleSheet.hairlineWidth }}
    >
      {/* bottega: Every popover row renders a leading icon across iOS and Android. */}
      <ComposerTriggerItemIcon
        item={props.item}
        size={props.slashCommand ? 16 : 15}
        ariaHidden={props.slashCommand}
      />
      {props.slashCommand ? (
        // bottega: Slash rows lead with what the command does; the command name follows.
        <>
          <Text className="min-w-0 flex-1 text-base text-foreground" numberOfLines={1}>
            {props.item.description || props.item.label}
          </Text>
          {props.showBtwAlias ? (
            <Text className="shrink-0 text-xs text-foreground-muted" numberOfLines={1}>
              {gt`alias /btw`}
            </Text>
          ) : null}
          <Text
            className="max-w-[45%] shrink-0 font-mono text-xs text-foreground-muted"
            numberOfLines={1}
          >
            {props.item.type === "skill"
              ? `/skill:${formatProviderSkillDisplayName(props.item.skill)}`
              : props.item.label}
          </Text>
        </>
      ) : (
        <Text
          className={cn(
            "font-t3-medium text-base text-foreground",
            visibleDescription
              ? cn(
                  "shrink-0",
                  (props.item.type === "thread" || props.item.type === "skill") && "max-w-[45%]",
                )
              : "min-w-0 flex-1",
          )}
          numberOfLines={1}
        >
          {props.item.label}
        </Text>
      )}
      {visibleDescription ? (
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {visibleDescription}
        </Text>
      ) : null}
      {!props.slashCommand && props.trailingMeta ? (
        <Text className="ml-auto shrink-0 text-xs text-foreground-muted" numberOfLines={1}>
          {props.trailingMeta}
        </Text>
      ) : null}
    </Pressable>
  );
});

function triggerMenuMode(triggerKind: ComposerTriggerKind | null): ComposerTriggerMenuMode | null {
  if (triggerKind === "slash-command") return "slash";
  if (triggerKind === "path" || triggerKind === "skill") return "mention";
  return null;
}

export const ComposerCommandPopover = memo(function ComposerCommandPopover(
  props: ComposerCommandPopoverProps,
) {
  const m = useMessages();
  // UIKit can treat the results as the screen's main scroll view and resize the menu mid-swipe.
  usePreventHeaderMinimization();
  const label = groupLabel(props.triggerKind, props.items, m);
  // bottega: Both iOS and Android use the unified dual-trigger directory.
  const mode = triggerMenuMode(props.triggerKind);
  const emptyMessage = props.error ?? emptyText(props.triggerKind, props.isLoading, m);
  const renderItem = (
    item: ComposerCommandItem,
    isLast: boolean,
    options?: { readonly trailingMeta?: string },
  ) => (
    <CommandRow
      key={item.id}
      item={item}
      onPress={() => props.onSelect(item)}
      isLast={isLast}
      slashCommand={props.triggerKind === "slash-command"}
      showBtwAlias={
        props.triggerKind === "slash-command" &&
        item.type === "slash-command" &&
        item.command === "side" &&
        isBtwSlashAliasQuery(props.triggerQuery)
      }
      trailingMeta={options?.trailingMeta}
    />
  );

  // bottega: Delegate @, /, and $ menus to Bottega's adaptive popover / Quick Strip / Inset Grouped sheet controller.
  if (mode !== null) {
    return (
      <AdaptiveComposerTriggerMenu
        items={props.items}
        triggerKind={props.triggerKind}
        mode={mode}
        query={props.triggerQuery}
        atMessageStart={props.atMessageStart}
        scopeKey={props.scopeKey}
        providerName={props.providerName}
        composerHeight={props.composerHeight ?? 0}
        editorFocused={props.editorFocused === true}
        isLoading={props.isLoading}
        emptyMessage={emptyMessage}
        sheetSearchQuery={props.sheetSearchQuery}
        onSheetSearchQueryChange={props.onSheetSearchQueryChange}
        onDismissEditor={props.onDismissEditor}
        onSelect={props.onSelect}
        renderItem={renderItem}
        renderPopoverSurface={(children) => (
          <PopoverSurface style={{ borderRadius: 22, borderCurve: "continuous" }}>
            {children}
          </PopoverSurface>
        )}
      />
    );
  }

  // bottega: Preserve upstream hiding of non-pull-request triggers when no items match.
  if (props.items.length === 0 && props.triggerKind !== "pull-request") {
    return null;
  }

  return (
    <PopoverSurface>
      {label ? (
        <View className="px-3.5 pt-2.5 pb-1">
          <Text className="text-3xs font-t3-bold tracking-[0.8px] text-foreground-muted">
            {label.toUpperCase()}
          </Text>
        </View>
      ) : null}
      {props.items.length > 0 ? (
        <ScrollView
          className="max-h-[180px]"
          keyboardShouldPersistTaps="always"
          showsVerticalScrollIndicator={false}
        >
          {props.items.map((item, index) => renderItem(item, index === props.items.length - 1))}
        </ScrollView>
      ) : (
        <View className="px-3.5 py-2.5">
          <Text className="text-xs text-foreground-tertiary">{emptyMessage}</Text>
        </View>
      )}
    </PopoverSurface>
  );
});
