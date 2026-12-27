import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
// bottega: Use the sidebar icon set.
import { SearchIcon, SquarePenIcon } from "~/bottega/icons";
import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

// bottega: The wordmark sits under the window controls and aligns with multi-column card headers.
import { SidebarWordmarkLink } from "~/bottega/sidebar/SidebarWordmark";
import { SIDEBAR_WORDMARK_ALIGN_CLASS } from "~/bottega/sidebar/workspaceFrame";
import { openCommandPalette } from "~/commandPaletteBus";
import { shortcutLabelForCommand } from "~/keybindings";
import { cn } from "~/lib/utils";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { Kbd } from "../ui/kbd";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "../ui/sidebar";
// bottega: Keep the Apps directory entry fixed below New thread while pinned items scroll below.
import { SidebarAppsEntry } from "~/bottega/apps/AppsPage";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { SearchHighlight } from "./SidebarSearchResults";

export interface SidebarThreadHeaderProps {
  hasProjects: boolean;
  projectScope: ReactNode;
  onNewThread: (event: ReactMouseEvent) => void;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  showNewThreadInProjectHint: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultKeys: ReadonlyArray<string>;
  searchHighlight: SearchHighlight;
  onClearSearch: () => void;
}

// bottega: Search opens the command palette instead of a field in the sidebar, so the search
// props stay accepted but unused; the inline thread search is kept implemented and unmounted.
// New thread is a labeled row under the wordmark.
export function SidebarThreadHeader({
  hasProjects,
  projectScope,
  onNewThread,
  newThreadDisabled,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const searchShortcutLabel = shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  const newThreadLabel = newThreadShortcutLabel
    ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
    : gt`New thread`;

  return (
    <div className="flex flex-col">
      {/* bottega: Keep the desktop wordmark row aligned with the multi-column card header centerline. */}
      <div
        className={cn(
          "isolate -mt-1 mb-3.5 flex h-10 items-center gap-1 md:mb-1.5 md:h-8 md:[-webkit-app-region:no-drag]",
          SIDEBAR_WORDMARK_ALIGN_CLASS,
        )}
      >
        <SidebarWordmarkLink />
        <div className="ms-auto flex shrink-0 items-center">
          {hasProjects ? projectScope : null}
          <SidebarHeaderIconButton
            label={gt`Search`}
            tooltip={
              <span className="flex items-center gap-2">
                {gt`Search`}
                {searchShortcutLabel ? <Kbd>{searchShortcutLabel}</Kbd> : null}
              </span>
            }
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              openCommandPalette();
            }}
          >
            <SearchIcon />
          </SidebarHeaderIconButton>
        </div>
      </div>
      <SidebarMenu>
        <SidebarMenuItem>
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarMenuButton
                  type="button"
                  disabled={newThreadDisabled}
                  onClick={onNewThread}
                />
              }
            >
              <SquarePenIcon />
              <span>{gt`New thread`}</span>
            </TooltipTrigger>
            <TooltipPopup side="right">
              {showNewThreadInProjectHint ? (
                <span className="flex flex-col gap-0.5">
                  <span>{newThreadLabel}</span>
                  <span className="text-muted-foreground">
                    {newThreadInProjectShortcutLabel
                      ? gt`New thread in current project: Shift+click (${{ shortcut: newThreadInProjectShortcutLabel }})`
                      : gt`New thread in current project: Shift+click`}
                  </span>
                </span>
              ) : (
                newThreadLabel
              )}
            </TooltipPopup>
          </Tooltip>
        </SidebarMenuItem>
        {/* bottega: Keep Apps fixed under New thread; pinned items scroll below. */}
        <SidebarAppsEntry />
      </SidebarMenu>
    </div>
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SidebarMenuButton
            size="icon"
            type="button"
            aria-label={label}
            {...rest}
            className={cn("relative size-7 shrink-0 not-pointer-fine:overflow-visible", className)}
          />
        }
      >
        {children}
        <span
          aria-hidden
          className="absolute left-1/2 top-1/2 -z-10 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{tooltip}</TooltipPopup>
    </Tooltip>
  );
}
