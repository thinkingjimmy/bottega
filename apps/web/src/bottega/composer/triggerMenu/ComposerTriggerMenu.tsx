/**
 * [INPUT]: The drill-down menu view model, highlight/drill/back callbacks, and the composer's row renderer.
 * [OUTPUT]: Minimalist root (Recent + categories), single-row drill-down, and grouped search lists.
 * [POS]: Renders the unified dual-trigger (@ and /) command menu inside ComposerCommandMenu.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerMentionItemKindLabel,
  composerTriggerCategoryLabel,
  composerTriggerCategoryRowId,
  type ComposerTriggerCategoryId,
  type ComposerTriggerMenuView,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { part, plural, useGT, useMessages } from "gt-react";
import {
  AppWindowIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CpuIcon,
  FolderIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  PackageIcon,
  PaperclipIcon,
  ServerIcon,
  TerminalIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ComposerCommandItem } from "~/components/chat/ComposerCommandMenu";
import { CommandGroup, CommandGroupLabel, CommandItem, CommandList } from "~/components/ui/command";
import { composerSuggestionOptionId } from "~/components/chat/ComposerCommandMenu";

const CATEGORY_ICON_CLASS = "size-4 shrink-0 text-secondary-label";

function CategoryIcon({ category }: { readonly category: ComposerTriggerCategoryId }) {
  switch (category) {
    case "files":
      return <FolderIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "threads":
      return <MessagesSquareIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "skills":
      return <PackageIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "models":
      return <CpuIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "machines":
      return <ServerIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "create":
      return <AppWindowIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "add":
      return <PaperclipIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "conversation":
      return <MessageSquareIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
    case "provider":
      return <TerminalIcon aria-hidden className={CATEGORY_ICON_CLASS} />;
  }
}

export function ComposerTriggerMenu(props: {
  readonly listId: string;
  readonly listLabel: string;
  readonly query: string;
  readonly view: ComposerTriggerMenuView<ComposerCommandItem>;
  readonly presentation: "popover" | "sheet";
  readonly providerName: string | undefined;
  readonly activeEntryId: string | null;
  readonly onHighlight: (entryId: string | null) => void;
  readonly onDrillCategory: (category: ComposerTriggerCategoryId) => void;
  readonly onStepBack: () => void;
  readonly renderItem: (
    item: ComposerCommandItem,
    options?: { readonly trailingMeta?: string },
  ) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const { view } = props;
  const triggerChar = view.mode === "mention" ? "@" : "/";
  const containerClass =
    props.presentation === "sheet"
      ? "flex min-h-0 flex-1 flex-col"
      : "flex max-h-80 min-h-0 flex-col";

  if (view.viewKind === "category" && view.activeCategory) {
    const { id: categoryId, items, fallbackAllCount } = view.activeCategory;
    const categoryLabel = composerTriggerCategoryLabel(categoryId, props.providerName, m);
    const trimmedQuery = props.query.trim();
    const rightHint = view.lockedFromDollar
      ? gt`Skills moved to @`
      : trimmedQuery
        ? `"${trimmedQuery}"`
        : null;

    return (
      <div className={containerClass}>
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border/80 px-1.5">
          {view.lockedFromDollar ? (
            <span className="inline-flex h-7 items-center gap-1.5 px-1.5 font-medium text-foreground text-sm">
              <span>{categoryLabel}</span>{" "}
              <span className="font-normal text-muted-foreground text-xs tabular-nums">
                {items.length}
              </span>
            </span>
          ) : (
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 font-medium text-foreground text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              onMouseDown={(event) => event.preventDefault()}
              onClick={props.onStepBack}
            >
              <ChevronLeftIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span>{categoryLabel}</span>{" "}
              <span className="font-normal text-muted-foreground text-xs tabular-nums">
                {items.length}
              </span>
            </button>
          )}
          {rightHint ? (
            <span className="ms-auto truncate pe-1.5 text-muted-foreground text-xs">
              {rightHint}
            </span>
          ) : null}
        </div>
        {items.length > 0 ? (
          <CommandList
            key={categoryId}
            id={props.listId}
            aria-label={categoryLabel}
            className="min-h-0"
          >
            <CommandGroup>{items.map((item) => props.renderItem(item))}</CommandGroup>
          </CommandList>
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 py-5 text-center">
            <p className="text-secondary-label text-xs">
              {trimmedQuery
                ? gt`No matches for "${{ query: trimmedQuery }}" in ${{ category: categoryLabel }}.`
                : gt`Nothing in ${{ category: categoryLabel }}.`}
            </p>
            {fallbackAllCount > 0 ? (
              <button
                type="button"
                className="inline-flex items-center rounded-md border border-border bg-background px-2.5 py-1 font-medium text-foreground text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                onMouseDown={(event) => event.preventDefault()}
                onClick={props.onStepBack}
              >
                {gt`${plural(
                  { count: fallbackAllCount },
                  {
                    one: part`View ${{ count: fallbackAllCount }} match across all ${{ trigger: triggerChar }}`,
                    other: part`View ${{ count: fallbackAllCount }} matches across all ${{ trigger: triggerChar }}`,
                  },
                )}`}
              </button>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  if (view.viewKind === "search") {
    return (
      <div className={containerClass}>
        <CommandList id={props.listId} aria-label={props.listLabel} className="min-h-0">
          {view.searchGroups.map(({ id, items }) => (
            <CommandGroup key={id} className="mt-0.5 not-first:mt-1.5">
              <CommandGroupLabel>
                {composerTriggerCategoryLabel(id, props.providerName, m)}
              </CommandGroupLabel>
              {items.map((item) => props.renderItem(item))}
            </CommandGroup>
          ))}
        </CommandList>
      </div>
    );
  }

  return (
    <div className={containerClass}>
      <CommandList id={props.listId} aria-label={props.listLabel} className="min-h-0">
        {view.recent.length > 0 ? (
          <CommandGroup>
            <CommandGroupLabel>{gt`Recent`}</CommandGroupLabel>
            {view.recent.map((item) =>
              props.renderItem(
                item,
                view.mode === "mention"
                  ? { trailingMeta: composerMentionItemKindLabel(item, m) }
                  : undefined,
              ),
            )}
          </CommandGroup>
        ) : null}
        {view.recent.length > 0 ? (
          <div role="separator" className="my-1.5 h-px bg-border/75" />
        ) : null}
        <CommandGroup>
          {view.categories.map(({ id, items }) => {
            const entryId = composerTriggerCategoryRowId(id);
            const isActive = props.activeEntryId === entryId;
            const label = composerTriggerCategoryLabel(id, props.providerName, m);
            return (
              <CommandItem
                key={entryId}
                render={<div id={composerSuggestionOptionId(props.listId, entryId)} />}
                aria-selected={isActive}
                value={entryId}
                data-composer-item-id={entryId}
                active={isActive}
                onMouseMove={() => {
                  if (!isActive) props.onHighlight(entryId);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => props.onDrillCategory(id)}
              >
                <CategoryIcon category={id} />
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-left text-sm">{label}</span>{" "}
                  <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                    {items.length}
                  </span>
                  <ChevronRightIcon
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground/75"
                  />
                </span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </div>
  );
}
