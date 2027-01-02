/**
 * [INPUT]: Current folder, navigation history and the saved file view.
 * [OUTPUT]: Path controls and a responsive view picker with one action per layout.
 * [POS]: The Files panel subheader, shared by folder views and the original tree.
 * [PROTOCOL]: Update this header when making changes.
 */
import { part, plural, useGT } from "gt-react";
import {
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Columns3Icon,
  EyeIcon,
  FolderOpenIcon,
  LayoutGridIcon,
  ListIcon,
  ListTreeIcon,
  SearchIcon,
  SpaceIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { fileViews, type FileNavigation, type FileView } from "./useFileNavigation";
import type { useFileViews } from "./useFileBrowser";
import type { CaptureFileMotion } from "./useFileMotion";

const icons = { columns: Columns3Icon, list: ListIcon, icons: LayoutGridIcon, tree: ListTreeIcon };

function ViewPicker({ view, onChange }: { view: FileView; onChange: (view: FileView) => void }) {
  const gt = useGT();
  const labels = {
    columns: gt`Column view`,
    list: gt`List view`,
    icons: gt`Icon view`,
    tree: gt`Tree view`,
  };
  const CurrentIcon = icons[view];
  return (
    <>
      <div
        className="relative hidden shrink-0 rounded-lg bg-muted/80 p-0.5 @min-[460px]/files:flex"
        role="group"
        aria-label={gt`File view`}
        onKeyDown={(event) => {
          if (event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowLeft" ? -1 : 1;
          const index = (fileViews.indexOf(view) + delta + fileViews.length) % fileViews.length;
          event.currentTarget.querySelectorAll("button")[index]?.focus();
          onChange(fileViews[index]!);
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0.5 left-0.5 w-8 rounded-md bg-background shadow-xs ring-1 ring-black/5 transition-transform duration-200 ease-glide motion-reduce:transition-none dark:bg-accent dark:ring-white/10"
          style={{ transform: `translateX(${fileViews.indexOf(view) * 100}%)` }}
        />
        {fileViews.map((value) => {
          const Icon = icons[value];
          return (
            <SharedTooltipTrigger
              key={value}
              label={labels[value]}
              render={
                <Button
                  size="icon-sm"
                  variant={value === view ? "ghost" : "ghost-muted"}
                  className="w-8 sm:w-8"
                  aria-label={labels[value]}
                  aria-pressed={value === view}
                  tabIndex={value === view ? 0 : -1}
                  onClick={() => onChange(value)}
                />
              }
            >
              <Icon className="size-4" />
            </SharedTooltipTrigger>
          );
        })}
      </div>
      <Menu>
        <MenuTrigger
          render={<Button size="xs" variant="secondary" className="@min-[460px]/files:hidden" />}
          aria-label={gt`File view`}
          aria-description={labels[view]}
        >
          <CurrentIcon className="size-4" />
          <ChevronDownIcon className="size-3 text-muted-foreground transition-transform in-data-popup-open:rotate-180 motion-reduce:transition-none" />
        </MenuTrigger>
        <MenuPopup align="end" surface="solid">
          <MenuRadioGroup value={view} onValueChange={(value) => onChange(value)}>
            {fileViews.map((value) => {
              const Icon = icons[value];
              return (
                <MenuRadioItem key={value} value={value} closeOnClick>
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="size-4 text-muted-foreground" />
                    <span className="flex-1">{labels[value]}</span>
                    <MenuRadioItemIndicator />
                  </span>
                </MenuRadioItem>
              );
            })}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    </>
  );
}

function Action({
  label,
  icon: Icon,
  run,
  className,
}: {
  label: string;
  icon: LucideIcon;
  run: (() => void) | undefined;
  className?: string;
}) {
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={label}
          className={className}
          disabled={!run}
          onClick={run}
        />
      }
    >
      <Icon className="size-4" />
    </SharedTooltipTrigger>
  );
}

function Path({
  projectName,
  navigation,
  capture,
}: {
  projectName: string;
  navigation: FileNavigation;
  capture: CaptureFileMotion;
}) {
  const { directory } = navigation;
  const parts = directory ? directory.split("/") : [];
  const crumbs = [projectName, ...parts];
  return (
    <div
      dir="ltr"
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-xs text-muted-foreground"
    >
      {crumbs.map((name, index) => {
        const path = parts.slice(0, index).join("/");
        const depth = parts.length - index;
        if (depth > 2) return null;
        return (
          <div
            key={path}
            className={cn(
              "flex min-w-0 items-center gap-0.5",
              depth === 2 && "hidden max-w-[30%] @min-[520px]/files:flex",
              depth === 1 && "hidden max-w-[45%] @min-[310px]/files:flex",
              depth === 0 && "font-medium text-foreground",
            )}
          >
            {index === 0 && (
              <FolderOpenIcon className="hidden size-3.5 shrink-0 text-muted-foreground @min-[520px]/files:block" />
            )}
            {depth === 0 ? (
              <SharedTooltipTrigger
                label={directory || name}
                render={<span className="truncate px-1" />}
              >
                {name}
              </SharedTooltipTrigger>
            ) : (
              <>
                <button
                  type="button"
                  className="min-w-0 cursor-pointer truncate rounded px-1 py-1 hover:bg-accent hover:text-foreground"
                  onClick={() => {
                    capture("out");
                    navigation.navigate(path);
                  }}
                >
                  {name}
                </button>
                <ChevronRightIcon className="size-3 shrink-0 opacity-60" />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FileViewToolbar(props: {
  layout: ReturnType<typeof useFileViews>;
  projectName: string;
  navigation: FileNavigation;
  capture: CaptureFileMotion;
  searchField: ReactNode;
  treeActions: ReactNode;
}) {
  const gt = useGT();
  const { navigation, capture, layout } = props;
  const { fileView: view, searching } = layout;
  const move = (action: (() => void) | undefined, direction: "out" | "in" = "out") =>
    action &&
    (() => {
      capture(direction);
      action();
    });
  return (
    <>
      {!searching && (
        <>
          <div className="flex items-center">
            <Action label={gt`Back`} icon={ChevronLeftIcon} run={move(navigation.back)} />
            <Action
              label={gt`Forward`}
              className="hidden @min-[215px]/files:inline-flex"
              icon={ChevronRightIcon}
              run={move(navigation.forward, "in")}
            />
            <Action
              label={gt`Parent folder`}
              className="@min-[310px]/files:hidden @min-[460px]/files:inline-flex"
              icon={ArrowUpIcon}
              run={move(navigation.up)}
            />
          </div>
          <Path {...props} />
          {view === "tree" && props.treeActions}
          <ViewPicker
            view={view}
            onChange={(value) => {
              if (value === view) return;
              capture("view");
              layout.setFileView(value);
            }}
          />
          <Action label={gt`Search files`} icon={SearchIcon} run={layout.focusSearch} />
        </>
      )}
      <div className={searching ? "contents" : "hidden"}>{props.searchField}</div>
      {searching && <Action label={gt`Close search`} icon={XIcon} run={layout.closeSearch} />}
    </>
  );
}

export function FileViewStatus({
  count,
  selected,
  open,
  children,
}: {
  count: number | undefined;
  selected: string | null;
  open: (path: string) => void;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-t border-border/50 px-2 text-xs text-muted-foreground">
      {count !== undefined && (
        <span className="truncate pl-1">{gt`${plural({ count }, { one: part`${{ count }} item`, other: part`${{ count }} items` })}`}</span>
      )}
      <div className="flex-1" />
      {selected && (
        <button
          type="button"
          className="hidden min-w-0 max-w-3/5 cursor-pointer items-center gap-1.5 rounded hover:text-foreground @min-[300px]/files:flex"
          onClick={() => open(selected)}
          aria-keyshortcuts="Space"
        >
          <EyeIcon className="size-3.5 shrink-0" />
          <span className="truncate" dir="auto">
            {selected.slice(selected.lastIndexOf("/") + 1)}
          </span>
          <Kbd aria-hidden>
            <SpaceIcon />
          </Kbd>
        </button>
      )}
      {children}
    </div>
  );
}
