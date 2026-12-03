/**
 * [INPUT]: Composer suggestions, active provider, and command selection callback.
 * [OUTPUT]: The native suggestions popover and its option type.
 * [POS]: Renders search results and hosts the slash command tabs, or their sheet on portrait phones.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ComposerSlashActionItem } from "@t3tools/client-runtime/bottega/composer-slash-menu";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import type {
  BottegaComposerSkillId,
  EnvironmentId,
  EnvironmentMachineKind,
  PullRequestContextMetadata,
  ScopedThreadRef,
  ServerProviderSkill,
  ServerProviderSlashCommand,
} from "@t3tools/contracts";
import type { ComposerTriggerKind } from "@t3tools/shared/composerTrigger";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import { msg, useMessages } from "gt-react-native";
import { memo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ENVIRONMENT_MACHINE_SYMBOLS } from "../../components/EnvironmentMachineSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { ProviderIcon } from "../../components/ProviderIcon";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/cn";
import type { ModelOption } from "../../lib/modelOptions";
import { pullRequestStatus } from "../pull-requests/pullRequestStatus";
// bottega: Category browsing reuses the same command rows as search.
import { ComposerSlashMenu } from "./slashMenu/ComposerSlashMenu";
import { ComposerSlashSheet, useSlashSheetPresentation } from "./slashMenu/ComposerSlashSheet";

export type ComposerCommandItem =
  | ComposerSlashActionItem
  | {
      readonly id: string;
      readonly type: "pull-request";
      readonly pullRequest: PullRequestContextMetadata;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "path";
      readonly path: string;
      readonly kind: "file" | "directory";
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "thread";
      readonly thread: ScopedThreadRef;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "environment";
      readonly environmentId: EnvironmentId;
      readonly machine: EnvironmentMachineKind;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "slash-command";
      readonly command: string;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "provider-slash-command";
      readonly command: ServerProviderSlashCommand;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "skill";
      readonly skill: ServerProviderSkill;
      readonly label: string;
      readonly description: string;
    }
  | {
      readonly id: string;
      readonly type: "model";
      readonly option: ModelOption;
      readonly label: string;
      readonly description: string;
    };

interface ComposerCommandPopoverProps {
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly triggerKind: ComposerTriggerKind | null;
  readonly browseSlashCommands: boolean;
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
      return resolve(msg("No matching mentions."));
    case "skill":
      return resolve(msg("No skills found."));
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
}) {
  const iconName = itemIcon(props.item);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      className={cn(
        "flex-row items-center gap-2.5 border-border px-3.5 active:opacity-60",
        props.slashCommand ? "min-h-[44px] py-2" : "py-2.5",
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
          size={props.slashCommand ? 16 : 14}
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
            props.item.type === "thread" && "max-w-[45%]",
          )}
          numberOfLines={1}
        >
          {props.item.label}
        </Text>
      )}
      {!props.slashCommand && props.item.description ? (
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {props.item.description}
        </Text>
      ) : null}
    </Pressable>
  );
});

export const ComposerCommandPopover = memo(function ComposerCommandPopover(
  props: ComposerCommandPopoverProps,
) {
  const m = useMessages();
  const slashSheet = useSlashSheetPresentation();
  const [slashSheetClosed, setSlashSheetClosed] = useState(false);
  const label = groupLabel(props.triggerKind, props.items, m);
  const renderItem = (item: ComposerCommandItem, isLast: boolean) => (
    <CommandRow
      key={item.id}
      item={item}
      onPress={() => props.onSelect(item)}
      isLast={isLast}
      slashCommand={props.triggerKind === "slash-command"}
    />
  );

  // bottega: A portrait phone browses a bare slash in a sheet; typing after it filters here.
  if (props.triggerKind === "slash-command" && props.items.length > 0) {
    if (props.browseSlashCommands && slashSheet) {
      return slashSheetClosed ? null : (
        <ComposerSlashSheet
          items={props.items}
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
