/**
 * [INPUT]: Conversation title, details control, column count, adaptive header width, and window actions.
 * [OUTPUT]: Unified `[Details | − □ ×]` conversation header controls with 2A narrow folding (`[□] [⋯]`), unfocused dimming, and drag previews.
 * [POS]: Multi-column workspace headers for regular and grouped conversations.
 * [PROTOCOL]: Update this header when making changes.
 */
import { T } from "gt-react";
import { MinusIcon, XIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ThreadDetailsIcon } from "~/bottega/icons";

import { Button } from "~/components/ui/button";
import { MenuItem } from "~/components/ui/menu";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";
import {
  MULTI_COLUMN_UNFOCUSED_HEADER_DIM_CLASS,
  MultiColumnCardActions,
  useMultiColumnHeaderStage,
  WindowMaximizeGlyph,
} from "./MultiColumnCardActions";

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
        <MinusIcon className="size-3.5" />
      </Button>
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <WindowMaximizeGlyph className="size-3.5" />
      </Button>
      <Button variant="ghost-muted" size="icon-xs" render={<span />}>
        <XIcon className="size-3.5" />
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
  onClose,
  children,
}: {
  readonly columnId: string;
  readonly title: string;
  readonly totalVisibleColumns: number;
  readonly isMaximized: boolean;
  readonly onToggleMaximize?: (() => void) | undefined;
  readonly onHide: (() => void) | null;
  readonly onClose: (() => void) | null;
  readonly children?: ReactNode;
}) {
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const stage = useMultiColumnHeaderStage(headerEl, { isMaximized });

  const canToggleMaximize = isMaximized || totalVisibleColumns >= 2;
  const isNarrow = stage === "narrow";

  const triggerDetailsToggle = () => {
    toolsRef.current
      ?.querySelector<HTMLButtonElement>("[data-thread-panel-toggle] button")
      ?.click();
  };

  return (
    <div
      ref={(node) => {
        setHeaderEl(node?.closest<HTMLElement>("[data-chat-header]") ?? null);
      }}
      data-multi-column-thread-actions={columnId}
      data-multi-column-header-stage={stage}
      className={cn(threadActionsClass, MULTI_COLUMN_UNFOCUSED_HEADER_DIM_CLASS)}
    >
      {children ? (
        <>
          <div
            ref={toolsRef}
            className={cn("peer flex shrink-0 items-center gap-0.5", isNarrow && "sr-only")}
          >
            {children}
          </div>
          {!isNarrow ? (
            <span
              aria-hidden
              className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-border/80 peer-has-[button,a,[role='button']]:block"
            />
          ) : null}
        </>
      ) : null}
      <MultiColumnCardActions
        columnId={columnId}
        title={title}
        columnCount={totalVisibleColumns}
        onHide={onHide}
        hideDisabled={totalVisibleColumns <= 1}
        onClose={onClose}
        closeDisabled={totalVisibleColumns <= 1}
        isMaximized={isMaximized}
        onToggleMaximize={canToggleMaximize ? onToggleMaximize : undefined}
        narrow={isNarrow}
        overflowMenuItems={
          children ? (
            <MenuItem onClick={triggerDetailsToggle}>
              <ThreadDetailsIcon />
              <span>
                <T>Thread details</T>
              </span>
            </MenuItem>
          ) : undefined
        }
      />
    </div>
  );
}
