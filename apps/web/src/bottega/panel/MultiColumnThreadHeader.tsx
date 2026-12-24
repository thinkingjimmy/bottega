/**
 * [INPUT]: Conversation title, details control and column actions.
 * [OUTPUT]: Conversation controls shared by live columns and their drag previews.
 * [POS]: Multi-column workspace headers for regular and grouped conversations.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import {
  CircleCheckIcon,
  EllipsisIcon,
  MaximizeIcon,
  MinimizeIcon,
  ThreadDetailsIcon,
  Undo2Icon,
  UngroupIcon,
  XIcon,
} from "~/bottega/icons";
import { useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";

const threadActionsClass = cn(
  "flex shrink-0 items-center gap-0.5 transition-opacity duration-150 [-webkit-app-region:no-drag]",
  "[&_[data-workspace-titlebar-controls]]:static! [&_[data-workspace-titlebar-controls]]:inset-auto [&_[data-workspace-titlebar-controls]]:h-auto",
  // The details toggle keeps its minimum width even in the compact card header.
  "[&_[data-thread-panel-toggle]_button]:size-6! [&_[data-thread-panel-toggle]_button]:rounded-md! [&_[data-thread-panel-toggle]_button]:p-0! [&_[data-thread-panel-toggle]_button]:text-muted-foreground [&_[data-thread-panel-toggle]_button]:hover:text-foreground [&_[data-thread-panel-toggle]_button[aria-pressed=true]]:text-foreground [&_[data-thread-panel-toggle]_svg]:size-3.5!",
);

export function MultiColumnThreadActionsPreview({ detailsOpen }: { detailsOpen: boolean }) {
  return (
    <div className={threadActionsClass}>
      <span className="flex shrink-0" data-thread-panel-toggle>
        <Toggle variant="ghost" size="sm" pressed={detailsOpen}>
          <ThreadDetailsIcon className="size-4" />
        </Toggle>
      </span>
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <EllipsisIcon />
      </Button>
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <XIcon />
      </Button>
    </div>
  );
}

interface GroupThreadActions {
  readonly isSettled: boolean;
  readonly canSettle: boolean;
  readonly canEditGroup: boolean;
  readonly onHide: () => void;
  readonly onSettle: () => void;
  readonly onReopen: () => void;
  readonly onRemoveFromGroup: () => void;
}

export function MultiColumnThreadActions({
  columnId,
  title,
  totalVisibleColumns,
  isFocused,
  isMaximized,
  onToggleMaximize,
  group,
  children,
}: {
  readonly columnId: string;
  readonly title: string;
  readonly totalVisibleColumns: number;
  readonly isFocused: boolean;
  readonly isMaximized: boolean;
  readonly onToggleMaximize?: (() => void) | undefined;
  readonly group: GroupThreadActions | null;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const [menuOpen, setMenuOpen] = useState(false);
  const canHide = totalVisibleColumns > 1;
  const canToggleMaximize =
    onToggleMaximize !== undefined && (isMaximized || totalVisibleColumns >= 2);
  const showMoreMenu = group !== null || canToggleMaximize;
  const quietUnfocused = totalVisibleColumns >= 2 && !isFocused && !menuOpen;

  return (
    <div
      data-multi-column-thread-actions={columnId}
      className={cn(
        threadActionsClass,
        // Every member's details should be discoverable before the user picks a column.
        quietUnfocused && (group ? "opacity-75" : "opacity-0"),
        "group-hover/mc-card:opacity-100 focus-within:opacity-100 has-[[aria-pressed=true]]:opacity-100",
      )}
    >
      {children}
      {showMoreMenu ? (
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <SharedTooltipTrigger
            label={gt`More actions`}
            side="bottom"
            render={
              <MenuTrigger
                render={
                  <Button
                    variant="ghost-muted"
                    size="icon-xs"
                    data-multi-column-card-more={columnId}
                    aria-label={gt`More actions for ${{ label: title }}`}
                  />
                }
              />
            }
          >
            <EllipsisIcon />
          </SharedTooltipTrigger>
          <MenuPopup align="end" side="bottom" sideOffset={6}>
            {group ? (
              group.isSettled ? (
                <MenuItem
                  disabled={!group.canSettle}
                  data-multi-column-reopen-card={columnId}
                  onClick={group.onReopen}
                >
                  <Undo2Icon />
                  <span>{gt`Reopen`}</span>
                </MenuItem>
              ) : (
                <MenuItem
                  disabled={!group.canSettle}
                  data-multi-column-settle-card={columnId}
                  onClick={group.onSettle}
                >
                  <CircleCheckIcon />
                  <span>{gt`Settle`}</span>
                </MenuItem>
              )
            ) : null}
            {canToggleMaximize ? (
              <MenuItem data-multi-column-maximize-card={columnId} onClick={onToggleMaximize}>
                {isMaximized ? <MinimizeIcon /> : <MaximizeIcon />}
                <span>{isMaximized ? gt`Restore` : gt`Maximize`}</span>
              </MenuItem>
            ) : null}
            {group ? (
              <>
                <MenuSeparator />
                <MenuItem disabled={!group.canEditGroup} onClick={group.onRemoveFromGroup}>
                  <UngroupIcon />
                  <span>{gt`Remove from group`}</span>
                </MenuItem>
              </>
            ) : null}
          </MenuPopup>
        </Menu>
      ) : null}
      {group ? (
        <SharedTooltipTrigger
          label={canHide ? gt`Hide from canvas` : gt`At least one card must stay visible`}
          side="bottom"
          disabled={false}
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              disabled={!canHide}
              data-multi-column-hide-card={columnId}
              aria-label={gt`Hide ${{ title }}`}
              onClick={group.onHide}
            >
              <XIcon />
            </Button>
          }
        />
      ) : null}
    </div>
  );
}
