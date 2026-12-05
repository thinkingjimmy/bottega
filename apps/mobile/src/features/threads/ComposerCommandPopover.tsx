/**
 * [INPUT]: Composer suggestions, active provider, and command selection callback.
 * [OUTPUT]: The native suggestions popover and its option type.
 * [POS]: Renders search results and hosts the slash command tabs, or their sheet on portrait phones.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  isBtwSlashAliasQuery,
  type ComposerTriggerMenuMode,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import type { BottegaComposerSkillId } from "@t3tools/contracts";
import type { ComposerTriggerKind } from "@t3tools/shared/composerTrigger";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { msg, useGT, useMessages } from "gt-react-native";
import { memo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ENVIRONMENT_MACHINE_SYMBOLS } from "../../components/EnvironmentMachineSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { ProviderIcon } from "../../components/ProviderIcon";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/cn";
import type { ComposerCommandItem } from "./composerCommandItem";
import { pullRequestStatus } from "../pull-requests/pullRequestStatus";
// bottega: Category browsing reuses the same command rows as search.
import { ComposerSlashMenu } from "./slashMenu/ComposerSlashMenu";
import { ComposerSlashSheet, useSlashSheetPresentation } from "./slashMenu/ComposerSlashSheet";

// bottega: Android browses commands and mentions by category.
const android = Platform.OS === "android";

interface ComposerCommandPopoverProps {
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly triggerKind: ComposerTriggerKind | null;
  readonly triggerQuery: string;
  readonly atMessageStart: boolean;
  readonly scopeKey: string;
  readonly providerName: string | undefined;
  readonly isLoading: boolean;
  readonly error?: string | null;
  readonly onSelect: (item: ComposerCommandItem) => void;
}

function PopoverSurface(props: { readonly children: React.ReactNode; readonly style?: ViewStyle }) {
  const baseStyle: ViewStyle = {
    borderRadius: 16,
    overflow: "hidden",
    ...props.style,
  };

  return (
    <GlassSurface
      glassEffectStyle="clear"
      tintColorClassName="accent-glass-surface"
      style={baseStyle}
    >
      {props.children}
    </GlassSurface>
  );
}

const SKILL_SOURCE_SYMBOL_BY_KIND: Record<ProviderSkillSourceKind, AppSymbolName> = {
  app: "square.grid.2x2",
  repo: "folder",
  project: "folder",
  personal: "person.crop.circle",
  system: "gearshape",
  other: "cube",
};

const CREATION_SYMBOL: Record<BottegaComposerSkillId, AppSymbolName> = {
  "create-app": "macwindow",
  "design-options": "rectangle.3.group",
  "open-artifact-create-slides": "display",
  "open-artifact-create-docs": "doc.text",
  "open-artifact-create-whiteboard": "paintbrush.pointed",
  "open-artifact-create-sheets": "tablecells",
  "open-artifact-create-data": "chart.bar.xaxis",
  "open-artifact-create-design-system": "paintpalette",
  "open-artifact-create-motion": "film",
  "use-base": "internaldrive",
};

function itemIcon(item: ComposerCommandItem): AppSymbolName | null {
  switch (item.type) {
    case "bottega-action":
      if (item.action.kind === "attach") return "paperclip";
      if (item.action.kind === "sketch") return "pencil";
      return CREATION_SYMBOL[item.action.skillId];
    case "pull-request":
      return pullRequestStatus(item.pullRequest).icon;
    case "slash-command":
    case "provider-slash-command":
      return "terminal";
    case "skill":
      return SKILL_SOURCE_SYMBOL_BY_KIND[resolveProviderSkillSourceKind(item.skill)];
    case "path":
    case "model":
      return null;
    case "thread":
      return "text.bubble";
    case "environment":
      return ENVIRONMENT_MACHINE_SYMBOLS[item.machine];
  }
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
      return android
        ? resolve(msg("No matching files, threads, or skills."))
        : resolve(msg("No matching mentions."));
    case "skill":
      return android
        ? resolve(msg("No skills found. Try @ to browse skills and references."))
        : resolve(msg("No skills found."));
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
  readonly isSlashSkill: boolean;
  readonly showBtwAlias: boolean;
  readonly trailingMeta?: string | undefined;
}) {
  const gt = useGT();
  const iconName = itemIcon(props.item);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      className={cn(
        "flex-row items-center gap-2.5 border-border px-3.5 active:opacity-60",
        android ? "min-h-[44px] py-2" : "py-2.5",
      )}
      style={{ borderBottomWidth: props.isLast ? 0 : StyleSheet.hairlineWidth }}
    >
      {props.item.type === "path" ? (
        <PierreEntryIcon path={props.item.path} kind={props.item.kind} size={16} />
      ) : props.item.type === "model" ? (
        <ProviderIcon
          iconUrl={props.item.option.providerIconUrl}
          provider={props.item.option.providerDriver}
          size={16}
        />
      ) : iconName ? (
        <SymbolView
          aria-hidden={props.slashCommand || undefined}
          name={iconName}
          size={android ? (props.slashCommand ? 16 : 15) : 14}
          tintColorClassName={
            props.item.type === "pull-request"
              ? pullRequestStatus(props.item.pullRequest).tint
              : "accent-icon-subtle"
          }
          type="monochrome"
        />
      ) : null}
      {props.slashCommand ? (
        // bottega: Slash rows lead with what the command does; the command name follows.
        <>
          <Text className="min-w-0 flex-1 text-base text-foreground" numberOfLines={1}>
            {props.item.description}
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
            "shrink-0 font-t3-medium text-base text-foreground",
            (props.item.type === "thread" || (android && props.item.type === "skill")) &&
              "max-w-[45%]",
          )}
          numberOfLines={1}
        >
          {props.isSlashSkill && props.item.type === "skill" ? (
            <>
              <Text className="text-foreground-muted">skill:</Text>
              {formatProviderSkillDisplayName(props.item.skill)}
            </>
          ) : (
            props.item.label
          )}
        </Text>
      )}
      {!props.slashCommand && props.item.description ? (
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {props.item.description}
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
  const slashSheet = useSlashSheetPresentation();
  const [slashSheetClosed, setSlashSheetClosed] = useState(false);
  const label = groupLabel(props.triggerKind, props.items, m);
  const mode = android ? triggerMenuMode(props.triggerKind) : null;
  const lockedFromDollar = props.triggerKind === "skill";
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
      slashCommand={android && props.triggerKind === "slash-command"}
      isSlashSkill={!android && props.triggerKind === "slash-command" && item.type === "skill"}
      showBtwAlias={
        props.triggerKind === "slash-command" &&
        item.type === "slash-command" &&
        item.command === "side" &&
        isBtwSlashAliasQuery(props.triggerQuery)
      }
      trailingMeta={options?.trailingMeta}
    />
  );

  // bottega: A portrait phone browses a bare @ or / trigger in a sheet; typing after it filters here.
  if (mode !== null && props.items.length > 0) {
    if (!lockedFromDollar && props.triggerQuery === "" && slashSheet) {
      return slashSheetClosed ? null : (
        <ComposerSlashSheet
          items={props.items}
          mode={mode}
          query={props.triggerQuery}
          atMessageStart={props.atMessageStart}
          scopeKey={props.scopeKey}
          providerName={props.providerName}
          renderItem={renderItem}
          onClose={() => setSlashSheetClosed(true)}
        />
      );
    }
    return (
      <PopoverSurface style={{ borderRadius: 20 }}>
        <ComposerSlashMenu
          items={props.items}
          mode={mode}
          query={props.triggerQuery}
          atMessageStart={props.atMessageStart}
          lockedFromDollar={lockedFromDollar}
          scopeKey={props.scopeKey}
          providerName={props.providerName}
          presentation="popover"
          renderItem={renderItem}
        />
      </PopoverSurface>
    );
  }

  return (
    <PopoverSurface>
      {label ? (
        <View className="px-3.5 pt-2.5 pb-1">
          <Text className="text-3xs font-t3-bold tracking-[0.8px] uppercase text-foreground-muted">
            {label}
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
          <Text className="text-xs text-foreground-tertiary">
            {props.error ?? emptyText(props.triggerKind, props.isLoading, m)}
          </Text>
        </View>
      )}
    </PopoverSurface>
  );
});
