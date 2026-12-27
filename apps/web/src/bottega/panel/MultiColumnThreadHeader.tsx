/**
 * [INPUT]: Conversation title, details control, column count, and window actions.
 * [OUTPUT]: Unified `[Details | ⤒ ⤢]` conversation header controls and their drag previews (no duplicate More menu; thread actions live on the ChatHeader title click/double-click).
 * [POS]: Multi-column workspace headers for regular and grouped conversations.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ArrowUpToLineIcon, Maximize2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { ThreadDetailsIcon } from "~/bottega/icons";

import { Button } from "~/components/ui/button";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";
import { MultiColumnCardActions } from "./MultiColumnCardActions";

const threadActionsClass = cn(
  "flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]",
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
      <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/80" />
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <ArrowUpToLineIcon className="size-3.5" />
      </Button>
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <Maximize2Icon className="size-3.5" />
      </Button>
    </div>
  );
}

export function MultiColumnThreadActions({
  columnId,
  title,
  totalVisibleColumns,
  isMaximized,
  onToggleMaximize,
  onHide,
  children,
}: {
  readonly columnId: string;
  readonly title: string;
  readonly totalVisibleColumns: number;
  readonly isMaximized: boolean;
  readonly onToggleMaximize?: (() => void) | undefined;
  readonly onHide: (() => void) | null;
  readonly children?: ReactNode;
}) {
  const canToggleMaximize = isMaximized || totalVisibleColumns >= 2;
  return (
    <div data-multi-column-thread-actions={columnId} className={threadActionsClass}>
      {children ? (
        <>
          <div className="peer flex shrink-0 items-center gap-0.5">{children}</div>
          <span
            aria-hidden
            className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border/80 peer-has-[button,a,[role='button']]:block"
          />
        </>
      ) : null}
      <MultiColumnCardActions
        columnId={columnId}
        title={title}
        columnCount={totalVisibleColumns}
        onHide={onHide}
        hideDisabled={totalVisibleColumns <= 1}
        isMaximized={isMaximized}
        onToggleMaximize={canToggleMaximize ? onToggleMaximize : undefined}
      />
    </div>
  );
}
