/**
 * [INPUT]: Composer suggestions, selection state, slash categories, and command and tooltip primitives.
 * [OUTPUT]: ComposerCommandMenu and stable suggestion option IDs.
 * [POS]: Renders suggestions, plain slash browsing, and hover descriptions.
 * [PROTOCOL]: Update this header when making changes.
 */
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import type { ComposerSlashActionItem } from "@t3tools/client-runtime/bottega/composer-slash-menu";
// bottega: Unified dual-trigger drill-down menu types and alias helper.
import {
  isBtwSlashAliasQuery,
  type ComposerTriggerCategoryId,
  type ComposerTriggerMenuView,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import type { ComposerPathSearchTarget } from "@t3tools/client-runtime/state/threads";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestContextMetadata } from "@t3tools/contracts/composerContext";
import type { EnvironmentMachineKind, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectEntry } from "@t3tools/contracts/project";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderSkill, ServerProviderSlashCommand } from "@t3tools/contracts/server";
import type { LucideIcon } from "lucide-react";
// bottega: Use the composer icon set.
import {
  BlocksIcon,
  FolderIcon,
  MessageCircleIcon as MessagesSquareIcon,
  SkillIcon as PackageIcon,
  PaperclipIcon,
  WhiteboardIcon as PencilIcon,
  SettingsIcon,
  TerminalIcon,
  UserRoundIcon,
} from "~/bottega/icons";
import { LegendList } from "@legendapp/list/react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  memo,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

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
// bottega: Drill-down trigger menu handles @, /, and silent $ browsing.
import { ComposerTriggerMenu } from "~/bottega/composer/triggerMenu/ComposerTriggerMenu";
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
      modelSearchText: string;
    };

// Mounting every row only gets slow well past this; below it, plain rows cost less than a list.
const MAX_PLAIN_ROWS = 50;

export const ComposerCommandMenu = memo(function ComposerCommandMenu(props: {
  listId: string;
  composerFormRef: RefObject<HTMLFormElement | null>;
  items: ComposerCommandItem[];
  resolvedTheme: "light" | "dark";
  isLoading: boolean;
  triggerKind: ComposerTriggerKind | null;
  triggerQuery: string;
  triggerMenu: ComposerTriggerMenuView<ComposerCommandItem> | null;
  onDrillCategory: (category: ComposerTriggerCategoryId) => void;
  onStepBackCategory: () => void;
  triggerSheet: boolean;
  onCloseTriggerSheet: () => void;
  providerName: string | undefined;
  emptyStateText?: string;
  activeItemId: string | null;
  onHighlightedItemChange: (itemId: string | null) => void;
  onSelect: (item: ComposerCommandItem) => void;
  onDismiss: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const pointerHighlightedItemIdRef = useRef<string | null>(null);

  const { onHighlightedItemChange } = props;
  const onPointerHighlight = (itemId: string | null) => {
    pointerHighlightedItemIdRef.current = itemId;
    onHighlightedItemChange(itemId);
  };

  const onRowHighlighted = (itemId: string, row: HTMLElement) => {
    const pointerHighlightedItemId = pointerHighlightedItemIdRef.current;
    pointerHighlightedItemIdRef.current = null;
    if (pointerHighlightedItemId !== itemId) row.scrollIntoView({ block: "nearest" });
  };

  const onOutsidePointerDown = useEffectEvent((event: PointerEvent) => {
    const path = event.composedPath();
    const list = listRef.current;
    const composerForm = props.composerFormRef.current;
    if ((list && path.includes(list)) || (composerForm && path.includes(composerForm))) return;
    props.onDismiss();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismisses the drawer on pointer down outside the drawer and composer
  useEffect(() => {
    if (props.triggerMenu && props.triggerSheet) return;
    const list = listRef.current;
    if (!list) return;
    const doc = list.ownerDocument;
    const onPointerDown = (event: PointerEvent) => onOutsidePointerDown(event);
    doc.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, { capture: true });
    };
  }, [props.triggerMenu, props.triggerSheet]);

  const slashMenu = props.triggerKind === "slash-command";
  const listLabel = props.triggerKind ? m(LISTBOX_LABEL_BY_TRIGGER[props.triggerKind]) : undefined;
  const renderItem = (item: ComposerCommandItem, options?: { readonly trailingMeta?: string }) => (
    <ComposerCommandMenuItem
      key={item.id}
      optionId={composerSuggestionOptionId(props.listId, item.id)}
      item={item}
      triggerKind={props.triggerKind}
      triggerQuery={props.triggerQuery}
      trailingMeta={options?.trailingMeta}
      resolvedTheme={props.resolvedTheme}
      isActive={props.activeItemId === item.id}
      onHighlighted={onRowHighlighted}
      onPointerHighlight={onPointerHighlight}
      onSelect={props.onSelect}
    />
  );

  // bottega: Virtualize large flat suggestion lists while ComposerTriggerMenu owns drill-down views.
  const virtualized = props.triggerMenu === null && props.items.length > MAX_PLAIN_ROWS;
  const pinnedIndices = () =>
    [
      // aria-activedescendant names the highlighted row even when it is scrolled away.
      props.items.findIndex((item) => item.id === props.activeItemId),
      // Badges make skill rows taller. One measured skill row gives the list the height of the rest.
      props.items.findIndex((item) => item.type === "skill"),
    ].filter((index) => index >= 0);
  const renderRow = ({ item, index }: { item: ComposerCommandItem; index: number }) => (
    <ComposerCommandMenuItem
      key={item.id}
      index={index}
      itemCount={props.items.length}
      optionId={composerSuggestionOptionId(props.listId, item.id)}
      item={item}
      triggerKind={props.triggerKind}
      triggerQuery={props.triggerQuery}
      resolvedTheme={props.resolvedTheme}
      isActive={props.activeItemId === item.id}
      onHighlighted={onRowHighlighted}
      onPointerHighlight={onPointerHighlight}
      onSelect={props.onSelect}
    />
  );

  return (
    <Command
      autoHighlight={false}
      mode="none"
      virtualized={virtualized}
      onItemHighlighted={(highlightedValue, { reason }) => {
        const itemId = typeof highlightedValue === "string" ? highlightedValue : null;
        if (reason === "pointer" && itemId !== null && itemId !== props.activeItemId) {
          onPointerHighlight(itemId);
          return;
        }
        pointerHighlightedItemIdRef.current = null;
        props.onHighlightedItemChange(itemId);
      }}
    >
      {/* bottega: A portrait phone browses a bare @ or / trigger in a bottom sheet. */}
      {props.triggerMenu && props.triggerSheet ? (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) props.onCloseTriggerSheet();
          }}
        >
          <SheetPopup
            side="bottom"
            variant="drawer"
            showCloseButton={false}
            initialFocus={listRef}
            className="max-h-[75dvh]"
          >
            <SheetTitle className="sr-only">{listLabel}</SheetTitle>
            <div
              ref={listRef}
              tabIndex={-1}
              className="flex min-h-0 flex-1 flex-col pb-safe outline-none"
            >
              <div
                aria-hidden
                className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-foreground/15"
              />
              <ComposerTriggerMenu
                listId={props.listId}
                listLabel={listLabel ?? gt`Commands`}
                query={props.triggerQuery}
                view={props.triggerMenu}
                providerName={props.providerName}
                presentation="sheet"
                activeEntryId={props.activeItemId}
                onHighlight={onPointerHighlight}
                onDrillCategory={props.onDrillCategory}
                onStepBack={props.onStepBackCategory}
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
            (slashMenu || props.triggerMenu !== null) &&
              "shadow-composer before:bg-(--chat-composer-attached-surface)! before:backdrop-filter-none! dark:shadow-composer-dark",
          )}
          data-composer-command-drawer="true"
        >
          {props.triggerMenu ? (
            <ComposerTriggerMenu
              listId={props.listId}
              listLabel={listLabel ?? gt`Commands`}
              query={props.triggerQuery}
              view={props.triggerMenu}
              providerName={props.providerName}
              presentation="popover"
              activeEntryId={props.activeItemId}
              onHighlight={onPointerHighlight}
              onDrillCategory={props.onDrillCategory}
              onStepBack={props.onStepBackCategory}
              renderItem={renderItem}
            />
          ) : props.items.length > 0 ? (
            <CommandList
              id={props.listId}
              aria-label={listLabel}
              className="min-h-0"
              scrollAreaClassName="max-h-72"
            >
              <CommandGroup
                ref={
                  virtualized
                    ? (node) =>
                        setScrollElement(
                          node?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null,
                        )
                    : undefined
                }
              >
                {virtualized ? (
                  <LegendList<ComposerCommandItem>
                    scrollElement={scrollElement}
                    data={props.items}
                    keyExtractor={(item) => item.id}
                    renderItem={renderRow}
                    extraData={renderRow}
                    getItemType={(item) => (item.type === "skill" ? "skill" : "other")}
                    estimatedItemSize={28}
                    alwaysRender={{ indices: pinnedIndices() }}
                  />
                ) : (
                  props.items.map((item, index) => renderRow({ item, index }))
                )}
              </CommandGroup>
            </CommandList>
          ) : (
            <div className="px-5 py-3.5">
              <p className="text-secondary-label text-xs">
                {props.isLoading
                  ? props.triggerKind === "skill" || props.triggerKind === "slash-command"
                    ? gt`Searching workspace skills...`
                    : props.triggerKind === "pull-request"
                      ? gt`Finding pull request...`
                      : gt`Searching workspace files...`
                  : (props.emptyStateText ??
                    (props.triggerKind === "skill"
                      ? gt`No skills found. Try @ to browse skills and references.`
                      : props.triggerKind === "path"
                        ? gt`No matching files, threads, or skills.`
                        : gt`No matching command.`))}
              </p>
            </div>
          )}
        </ComposerBanner.Surface>
      )}
    </Command>
  );
});

const ComposerCommandMenuItem = memo(function ComposerCommandMenuItem(props: {
  index?: number;
  itemCount?: number;
  optionId: string;
  item: ComposerCommandItem;
  triggerKind: ComposerTriggerKind | null;
  triggerQuery: string;
  trailingMeta?: string | undefined;
  resolvedTheme: "light" | "dark";
  isActive: boolean;
  onHighlighted: (itemId: string, row: HTMLElement) => void;
  onPointerHighlight: (itemId: string | null) => void;
  onSelect: (item: ComposerCommandItem) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const skillSourceKind =
    props.item.type === "skill" ? resolveProviderSkillSourceKind(props.item.skill) : null;
  const isSlashSkill =
    props.triggerKind === "slash-command" && props.item.type === "skill" ? props.item.skill : null;
  const pullRequestPresentation =
    props.item.type === "pull-request" ? resolvePullRequestState(props.item.pullRequest, m) : null;
  const rowRef = useRef<HTMLDivElement>(null);
  const onHighlighted = useEffectEvent(props.onHighlighted);
  // The list can mount and highlight a far row in one commit, and only then measure and place it.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the highlighted row's DOM node into view
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (props.isActive && row) queueMicrotask(() => onHighlighted(props.item.id, row));
  }, [props.isActive, props.item.id]);

  const descriptionRef = useRef<HTMLSpanElement>(null);
  const slashMenu = props.triggerKind === "slash-command";
  const showBtwAlias =
    slashMenu &&
    props.item.type === "slash-command" &&
    props.item.command === "side" &&
    isBtwSlashAliasQuery(props.triggerQuery);

  const option = (
    <CommandItem
      ref={rowRef}
      render={<TooltipTrigger render={<div id={props.optionId} />} />}
      {...(props.index !== undefined
        ? { index: props.index, "aria-posinset": props.index + 1 }
        : {})}
      {...(props.itemCount !== undefined ? { "aria-setsize": props.itemCount } : {})}
      aria-selected={props.isActive}
      value={props.item.id}
      data-composer-item-id={props.item.id}
      active={props.isActive}
      onMouseMove={() => {
        if (!props.isActive) props.onPointerHighlight(props.item.id);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        props.onSelect(props.item);
      }}
    >
      {slashMenu ? <SlashItemIcon item={props.item} /> : null}
      {!slashMenu && props.item.type === "skill" ? (
        <PackageIcon aria-hidden="true" className={slashIconClass} />
      ) : null}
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
        // bottega: Slash rows lead with what the command does; the command name follows without trailing Enter icons.
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <span ref={descriptionRef} className="min-w-0 flex-1 truncate text-left text-sm">
            {props.item.description}
          </span>
          {showBtwAlias ? (
            <span className="shrink-0 text-muted-foreground text-xs">{gt`alias /btw`}</span>
          ) : null}
          <span className="min-w-0 max-w-[45%] shrink-0 truncate font-mono text-secondary-label text-xs">
            {isSlashSkill
              ? `/skill:${formatProviderSkillDisplayName(isSlashSkill)}`
              : props.item.label}
          </span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 max-w-[45%] shrink-0 truncate font-medium font-sans text-sm">
            {props.item.label}
          </span>
          <span
            ref={descriptionRef}
            dir={props.item.type === "path" ? "ltr" : "auto"}
            className="min-w-0 flex-1 truncate text-left text-secondary-label text-xs"
          >
            {props.item.description}
          </span>
          {props.trailingMeta ? (
            <span className="ms-auto shrink-0 text-muted-foreground text-xs">
              {props.trailingMeta}
            </span>
          ) : skillSourceKind ? (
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
      <TooltipPopup anchor={descriptionRef} dir={props.item.type === "path" ? "ltr" : undefined}>
        {props.item.description}
      </TooltipPopup>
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
  { readonly label: string | Msg; readonly skillLabel: string | Msg }
> = {
  app: {
    label: msg({ context: "skill source badge" })`App`,
    skillLabel: msg("App Skill"),
  },
  repo: {
    label: msg({ context: "skill source badge" })`Repo`,
    skillLabel: msg("Repo Skill"),
  },
  project: {
    label: msg({ context: "skill source badge" })`Project`,
    skillLabel: msg("Project Skill"),
  },
  personal: {
    label: msg({ context: "skill source badge" })`Personal`,
    skillLabel: msg("Personal Skill"),
  },
  system: {
    label: msg({ context: "skill source badge" })`System`,
    skillLabel: msg("System Skill"),
  },
  other: {
    label: msg({ context: "skill source badge" })`Provider`,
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
