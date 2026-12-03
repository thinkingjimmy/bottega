/**
 * [INPUT]: The slash menu view for the chosen category and the composer's row renderer.
 * [OUTPUT]: Category tabs, the Tab hint in the popover, and a command list that keeps its height across category switches.
 * [POS]: Presents command browsing inside the existing composer suggestion menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  composerSlashGroupLabel,
  type ComposerSlashCategory,
  type ComposerSlashMenuView,
} from "@t3tools/client-runtime/bottega/composer-slash-menu";
import { useGT, useMessages } from "gt-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { ComposerCommandItem } from "~/components/chat/ComposerCommandMenu";
import { CommandGroup, CommandGroupLabel, CommandList } from "~/components/ui/command";
import { Kbd } from "~/components/ui/kbd";

export function ComposerSlashMenu(props: {
  listId: string;
  listLabel: string;
  view: ComposerSlashMenuView<ComposerCommandItem>;
  presentation: "popover" | "sheet";
  providerName: string | undefined;
  onSelectCategory: (category: ComposerSlashCategory) => void;
  renderItem: (item: ComposerCommandItem) => ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const tabsRef = useRef<HTMLDivElement>(null);
  const listBoxRef = useRef<HTMLDivElement>(null);
  const tallestList = useRef({ total: 0, height: 0 });
  const { category, groups, shownGroups } = props.view;
  const tabs = [
    { id: "all" as const, label: gt("All"), count: groups.reduce((n, g) => n + g.items.length, 0) },
    ...groups.map(({ id, items }) => ({
      id,
      label: composerSlashGroupLabel(id, props.providerName, m),
      count: items.length,
    })),
  ];

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the chosen category visible in an overflowing tab strip
  useLayoutEffect(() => {
    tabsRef.current
      ?.querySelector(`[data-slash-category="${category}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [category]);

  const total = tabs[0]?.count ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the tallest list across category switches, so a shorter category leaves the tabs in place
  useLayoutEffect(() => {
    const listBox = listBoxRef.current;
    if (!listBox) return;
    // A new filter result may shrink the menu; only switching categories holds its height.
    if (tallestList.current.total !== total) {
      tallestList.current = { total, height: 0 };
      listBox.style.minHeight = "";
    }
    const height = listBox.getBoundingClientRect().height;
    if (height <= tallestList.current.height) return;
    tallestList.current.height = height;
    listBox.style.minHeight = `${height}px`;
  });

  return (
    <div
      className={
        props.presentation === "sheet"
          ? "flex min-h-0 flex-1 flex-col"
          : "flex max-h-64 min-h-0 flex-col"
      }
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-2 pt-1.5">
        <div
          ref={tabsRef}
          role="group"
          aria-label={gt("Command categories")}
          className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]"
        >
          {tabs.map(({ id, label, count }) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              data-slash-category={id}
              className="-mb-px flex h-8 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2.5 text-secondary-label text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-foreground aria-pressed:font-medium aria-pressed:text-foreground"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => props.onSelectCategory(id)}
            >
              <span className="max-w-40 truncate">{label}</span>
              <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
            </button>
          ))}
        </div>
        {props.presentation === "popover" ? (
          <span className="ms-auto inline-flex h-8 shrink-0 items-center gap-1.5 self-end pe-1 text-muted-foreground text-xs @max-[520px]/slash-menu:hidden">
            <Kbd variant="outline">Tab</Kbd>
            {gt("Switch category")}
          </span>
        ) : null}
      </div>
      <div
        ref={listBoxRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col **:data-[slot=scroll-area-scrollbar]:data-[orientation=vertical]:data-has-overflow-y:opacity-100"
      >
        <CommandList key={category} id={props.listId} aria-label={props.listLabel}>
          {shownGroups.map(({ id, items }) => (
            <CommandGroup key={id} className="mt-0.5 not-first:mt-1.5">
              {category === "all" ? (
                <CommandGroupLabel>
                  {composerSlashGroupLabel(id, props.providerName, m)}
                </CommandGroupLabel>
              ) : null}
              {items.map(props.renderItem)}
            </CommandGroup>
          ))}
        </CommandList>
      </div>
    </div>
  );
}
