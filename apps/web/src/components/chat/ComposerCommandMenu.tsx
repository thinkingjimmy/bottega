/**
 * [INPUT]: Composer suggestions, selection state, slash categories, and command and tooltip primitives.
 * [OUTPUT]: ComposerCommandMenu and stable suggestion option IDs.
 * [POS]: Renders suggestions, plain slash browsing, and hover descriptions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import type {
  ComposerSlashActionItem,
  ComposerSlashCategory,
  ComposerSlashMenuView,
} from "@t3tools/client-runtime/bottega/composer-slash-menu";
import type { ComposerPathSearchTarget } from "@t3tools/client-runtime/state/threads";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import {
  type EnvironmentId,
  type EnvironmentMachineKind,
  type ProjectEntry,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type PullRequestContextMetadata,
  type ScopedThreadRef,
  type ServerProviderSkill,
  type ServerProviderSlashCommand,
} from "@t3tools/contracts";
import {
  BlocksIcon,
  CornerDownLeftIcon,
  FolderIcon,
  MessagesSquareIcon,
  PackageIcon,
  PaperclipIcon,
  PencilIcon,
  SettingsIcon,
  TerminalIcon,
  UserRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { memo, useLayoutEffect, useRef } from "react";

import { type ComposerSlashCommand, type ComposerTriggerKind } from "../../composer-logic";
import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Command, CommandGroup, CommandItem, CommandList } from "../ui/command";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ComposerBanner } from "./ComposerBanner";
import { resolvePullRequestState } from "../pullRequest/pullRequestPresentation";
// bottega: Browse slash commands by category while the editor owns selection.
import { ComposerSlashMenu } from "~/bottega/composer/slashMenu/ComposerSlashMenu";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { ComposerSkillIcon } from "~/bottega/skills/ComposerSkillMenu";

export type ComposerCommandItem =
  | ComposerSlashActionItem
  | {
      id: string;
      type: "path";
      path: string;
      pathKind: ProjectEntry["kind"];
      searchTarget: ComposerPathSearchTarget;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "slash-command";
      command: ComposerSlashCommand;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "provider-slash-command";
      provider: ProviderDriverKind;
      command: ServerProviderSlashCommand;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "skill";
      provider: ProviderDriverKind;
      skill: ServerProviderSkill;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "pull-request";
      pullRequest: PullRequestContextMetadata;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "thread";
      thread: ScopedThreadRef;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "environment";
      environmentId: EnvironmentId;
      machine: EnvironmentMachineKind;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "model";
      instanceId: ProviderInstanceId;
      model: string;
      driverKind: ProviderDriverKind;
      providerDisplayName: string;
      acpRegistryAgentId: string | undefined;
      acpRegistryIconUrl: string | undefined;
      label: string;
      description: string;
    };

export const ComposerCommandMenu = memo(function ComposerCommandMenu(props: {
  listId: string;
  items: ComposerCommandItem[];
  resolvedTheme: "light" | "dark";
  isLoading: boolean;
  triggerKind: ComposerTriggerKind | null;
  slashMenu: ComposerSlashMenuView<ComposerCommandItem> | null;
  onSelectSlashCategory: (category: ComposerSlashCategory) => void;
  slashSheet: boolean;
  onCloseSlashSheet: () => void;
  providerName: string | undefined;
  emptyStateText?: string;
  activeItemId: string | null;
  onHighlightedItemChange: (itemId: string | null) => void;
  onSelect: (item: ComposerCommandItem) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const listRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the highlighted menu item's DOM node into view
  useLayoutEffect(() => {
    if (!props.activeItemId || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-composer-item-id="${CSS.escape(props.activeItemId)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [props.activeItemId]);

  const slashMenu = props.triggerKind === "slash-command";
  const listLabel = props.triggerKind ? m(LISTBOX_LABEL_BY_TRIGGER[props.triggerKind]) : undefined;
  const renderItem = (item: ComposerCommandItem) => (
    <ComposerCommandMenuItem
      key={item.id}
      optionId={composerSuggestionOptionId(props.listId, item.id)}
      item={item}
      triggerKind={props.triggerKind}
      resolvedTheme={props.resolvedTheme}
      isActive={props.activeItemId === item.id}
      onHighlight={props.onHighlightedItemChange}
      onSelect={props.onSelect}
    />
  );

  return (
    <Command
      autoHighlight={false}
      mode="none"
      onItemHighlighted={(highlightedValue) => {
        props.onHighlightedItemChange(
          typeof highlightedValue === "string" ? highlightedValue : null,
        );
      }}
    >
      {/* bottega: A portrait phone browses a bare slash in a bottom sheet. */}
      {props.slashMenu && props.slashSheet ? (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) props.onCloseSlashSheet();
          }}
        >
          <SheetPopup
            side="bottom"
            variant="drawer"
            showCloseButton={false}
            initialFocus={listRef}
            className="max-h-[75dvh]"
          >
            <SheetTitle className="sr-only">
              {m(LISTBOX_LABEL_BY_TRIGGER["slash-command"])}
            </SheetTitle>
            <div
              ref={listRef}
              tabIndex={-1}
              className="flex min-h-0 flex-1 flex-col pb-safe outline-none"
            >
              <div
                aria-hidden
                className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-foreground/15"
              />
              <ComposerSlashMenu
                listId={props.listId}
                listLabel={m(LISTBOX_LABEL_BY_TRIGGER["slash-command"])}
                view={props.slashMenu}
                providerName={props.providerName}
                presentation="sheet"
                onSelectCategory={props.onSelectSlashCategory}
                renderItem={renderItem}
              />
            </div>
          </SheetPopup>
        </Sheet>
      ) : (
        <ComposerBanner.Surface
          ref={listRef}
          detached
          className={cn(
            "@container/slash-menu flex min-h-0 w-full flex-col overflow-hidden rounded-2xl before:shadow-none! **:data-[slot=scroll-area-scrollbar]:data-[orientation=vertical]:my-2",
            slashMenu &&
              "shadow-composer before:bg-(--chat-composer-attached-surface)! before:backdrop-filter-none! dark:shadow-composer-dark",
          )}
          data-composer-command-drawer="true"
        >
          {props.slashMenu ? (
            <ComposerSlashMenu
              listId={props.listId}
              listLabel={m(LISTBOX_LABEL_BY_TRIGGER["slash-command"])}
              view={props.slashMenu}
              providerName={props.providerName}
              presentation="popover"
              onSelectCategory={props.onSelectSlashCategory}
              renderItem={renderItem}
            />
          ) : props.items.length > 0 ? (
            <CommandList
              id={props.listId}
              aria-label={listLabel}
              className="min-h-0"
              scrollAreaClassName="max-h-72"
            >
              <CommandGroup>{props.items.map(renderItem)}</CommandGroup>
            </CommandList>
          ) : (
            <div className="px-5 py-3.5">
              <p className="text-secondary-label text-xs">
                {props.isLoading
                  ? props.triggerKind === "skill" || props.triggerKind === "slash-command"
                    ? gt("Searching workspace skills...")
                    : props.triggerKind === "pull-request"
                      ? gt("Finding pull request...")
                      : gt("Searching workspace files...")
                  : (props.emptyStateText ??
                    (props.triggerKind === "skill"
                      ? gt("No skills found. Try / to browse provider commands.")
                      : props.triggerKind === "path"
                        ? gt("No matching files or folders.")
                        : gt("No matching command.")))}
              </p>
            </div>
          )}
        </ComposerBanner.Surface>
      )}
    </Command>
  );
});

const ComposerCommandMenuItem = memo(function ComposerCommandMenuItem(props: {
  optionId: string;
  item: ComposerCommandItem;
  triggerKind: ComposerTriggerKind | null;
  resolvedTheme: "light" | "dark";
  isActive: boolean;
  onHighlight: (itemId: string | null) => void;
  onSelect: (item: ComposerCommandItem) => void;
}) {
  const m = useMessages();
  const skillSourceKind =
    props.item.type === "skill" ? resolveProviderSkillSourceKind(props.item.skill) : null;
  const isSlashSkill =
    props.triggerKind === "slash-command" && props.item.type === "skill" ? props.item.skill : null;
  const pullRequestPresentation =
    props.item.type === "pull-request" ? resolvePullRequestState(props.item.pullRequest, m) : null;
  const descriptionRef = useRef<HTMLSpanElement>(null);
  const slashMenu = props.triggerKind === "slash-command";

  const option = (
    <CommandItem
      render={<TooltipTrigger render={<div id={props.optionId} />} />}
      aria-selected={props.isActive}
      value={props.item.id}
      data-composer-item-id={props.item.id}
      active={props.isActive}
      onMouseMove={() => {
        if (!props.isActive) props.onHighlight(props.item.id);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        props.onSelect(props.item);
      }}
    >
      {slashMenu ? <SlashItemIcon item={props.item} /> : null}
      {props.item.type === "path" ? (
        <PierreEntryIcon
          pathValue={props.item.path}
          kind={props.item.pathKind}
          theme={props.resolvedTheme}
        />
      ) : null}
      {props.item.type === "thread" ? (
        <MessagesSquareIcon aria-hidden="true" className="size-4 shrink-0 text-secondary-label" />
      ) : null}
      {props.item.type === "environment" ? (
        <EnvironmentMachineIcon
          kind={props.item.machine}
          aria-hidden="true"
          className="size-4 shrink-0 text-secondary-label"
        />
      ) : null}
      {props.item.type === "model" ? (
        <ProviderInstanceIcon
          driverKind={props.item.driverKind}
          displayName={props.item.providerDisplayName}
          acpRegistryAgentId={props.item.acpRegistryAgentId}
          acpRegistryIconUrl={props.item.acpRegistryIconUrl}
          className="size-4 shrink-0"
          iconClassName="size-4"
        />
      ) : null}
      {pullRequestPresentation ? (
        <pullRequestPresentation.Icon
          role="img"
          aria-label={pullRequestPresentation.label}
          className={cn("size-4 shrink-0", pullRequestPresentation.toneClassName)}
        />
      ) : null}
      {slashMenu ? (
        // bottega: Slash rows lead with what the command does; the command name follows.
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <span ref={descriptionRef} className="min-w-0 flex-1 truncate text-left text-sm">
            {props.item.description}
          </span>
          <span className="min-w-0 max-w-[45%] shrink-0 truncate font-mono text-secondary-label text-xs">
            {isSlashSkill
              ? `/skill:${formatProviderSkillDisplayName(isSlashSkill)}`
              : props.item.label}
          </span>
          <CornerDownLeftIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 text-secondary-label", !props.isActive && "invisible")}
          />
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 max-w-[45%] shrink-0 truncate font-medium font-sans text-xs">
            {props.item.label}
          </span>
          <span
            ref={descriptionRef}
            className="min-w-0 flex-1 truncate text-left text-secondary-label text-xs"
          >
            {props.item.description}
          </span>
          {skillSourceKind ? (
            <SkillSourceBadge
              kind={skillSourceKind}
              showSkillSuffix={props.triggerKind === "skill"}
            />
          ) : null}
        </span>
      )}
    </CommandItem>
  );

  // bottega: Measure the text only when the pointer rests on the option.
  return (
    <Tooltip
      disableHoverablePopup
      onOpenChange={(open, details) => {
        if (!open) return;
        const description = descriptionRef.current;
        if (
          details.reason !== "trigger-hover" ||
          !description ||
          description.scrollWidth <= description.clientWidth
        ) {
          details.cancel();
        }
      }}
    >
      {option}
      <TooltipPopup anchor={descriptionRef}>{props.item.description}</TooltipPopup>
    </Tooltip>
  );
});

const slashIconClass = "size-4 shrink-0 text-secondary-label";

function SlashItemIcon({ item }: { item: ComposerCommandItem }) {
  if (item.type === "bottega-action") {
    if (item.action.kind === "attach")
      return <PaperclipIcon aria-hidden className={slashIconClass} />;
    if (item.action.kind === "sketch") return <PencilIcon aria-hidden className={slashIconClass} />;
    return <ComposerSkillIcon skillId={item.action.skillId} className={slashIconClass} />;
  }
  if (item.type === "skill") return <PackageIcon aria-hidden className={slashIconClass} />;
  if (item.type === "slash-command" || item.type === "provider-slash-command") {
    return <TerminalIcon aria-hidden className={slashIconClass} />;
  }
  return null;
}

export function composerSuggestionOptionId(listId: string, itemId: string): string {
  // JSON escapes lone UTF-16 surrogates before URI encoding without losing identity.
  return `${listId}-${encodeURIComponent(JSON.stringify(itemId))}`;
}

const LISTBOX_LABEL_BY_TRIGGER: Record<ComposerTriggerKind, string> = {
  path: msg("Files and folders"),
  "pull-request": msg("Pull requests"),
  "slash-command": msg("Commands"),
  skill: msg("Skills"),
};

const SKILL_SOURCE_ICON_BY_KIND: Record<ProviderSkillSourceKind, LucideIcon> = {
  app: BlocksIcon,
  repo: FolderIcon,
  project: FolderIcon,
  personal: UserRoundIcon,
  system: SettingsIcon,
  other: PackageIcon,
};

const SKILL_SOURCE_LABEL_BY_KIND: Record<
  ProviderSkillSourceKind,
  { readonly label: string; readonly skillLabel: string }
> = {
  app: {
    label: msg("App", { $context: "skill source badge" }),
    skillLabel: msg("App Skill"),
  },
  repo: {
    label: msg("Repo", { $context: "skill source badge" }),
    skillLabel: msg("Repo Skill"),
  },
  project: {
    label: msg("Project", { $context: "skill source badge" }),
    skillLabel: msg("Project Skill"),
  },
  personal: {
    label: msg("Personal", { $context: "skill source badge" }),
    skillLabel: msg("Personal Skill"),
  },
  system: {
    label: msg("System", { $context: "skill source badge" }),
    skillLabel: msg("System Skill"),
  },
  other: {
    label: msg("Provider", { $context: "skill source badge" }),
    skillLabel: msg("Provider Skill"),
  },
};

function SkillSourceBadge(props: { kind: ProviderSkillSourceKind; showSkillSuffix: boolean }) {
  const m = useMessages();
  const Icon = SKILL_SOURCE_ICON_BY_KIND[props.kind];
  const labels = SKILL_SOURCE_LABEL_BY_KIND[props.kind];
  return (
    <Badge className="ms-auto" variant="secondary">
      <Icon aria-hidden="true" className="text-current" />
      {m(props.showSkillSuffix ? labels.skillLabel : labels.label)}
    </Badge>
  );
}
