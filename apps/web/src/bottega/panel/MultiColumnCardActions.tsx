/**
 * [INPUT]: Column identity, column count, hide/maximize state, and callbacks.
 * [OUTPUT]: Shared `[⤒] [⤢ / Return to N columns]` card window controls with zero More-menu duplication.
 * [POS]: Used by conversation headers and by standard and merged tool card headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { part, plural, useGT } from "gt-react";
import { ArrowUpToLineIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";

export function MultiColumnCardActions({
  columnId,
  title,
  columnCount,
  onHide,
  hideDisabled = false,
  isMaximized,
  onToggleMaximize,
}: {
  readonly columnId: string;
  readonly title: string;
  readonly columnCount?: number | undefined;
  readonly onHide: (() => void) | null;
  readonly hideDisabled?: boolean;
  readonly isMaximized: boolean;
  readonly onToggleMaximize?: (() => void) | undefined;
}) {
  const gt = useGT();
  const hideLabel =
    columnId === MULTI_COLUMN_CHAT_COLUMN_ID ? gt`Hide conversation` : gt`Hide ${{ title }}`;
  const effectiveHideDisabled = hideDisabled || onHide === null;
  const zoomDisabled = !onToggleMaximize;
  const returnText =
    columnCount !== undefined && columnCount >= 2
      ? gt`Return to ${plural({ count: columnCount }, { one: part`${{ count: columnCount }} column`, other: part`${{ count: columnCount }} columns` })}`
      : gt`Restore`;
  const zoomLabel = isMaximized
    ? gt`${{ action: returnText }} (${{ title }})`
    : gt`Maximize ${{ title }}`;
  const zoomTooltip = zoomDisabled
    ? gt`Already filling workspace`
    : isMaximized
      ? returnText
      : gt`Maximize`;

  return (
    <div className="inline-flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      <SharedTooltipTrigger
        label={
          effectiveHideDisabled ? gt`At least one card must stay visible` : gt`Minimize to top bar`
        }
        side="bottom"
        disabled={false}
        render={
          <Button
            variant="ghost-muted"
            size="icon-xs"
            disabled={effectiveHideDisabled}
            data-multi-column-hide-card={columnId}
            aria-label={hideLabel}
            onClick={(event) => {
              event.stopPropagation();
              if (!effectiveHideDisabled) onHide?.();
            }}
          >
            <ArrowUpToLineIcon />
          </Button>
        }
      />
      <SharedTooltipTrigger
        label={zoomTooltip}
        side="bottom"
        disabled={false}
        render={
          <Button
            variant={isMaximized ? "secondary" : "ghost-muted"}
            size={isMaximized ? "xs" : "icon-xs"}
            disabled={zoomDisabled}
            data-multi-column-maximize-card={columnId}
            data-return-columns={isMaximized && columnCount !== undefined ? columnCount : undefined}
            aria-label={zoomLabel}
            onClick={(event) => {
              event.stopPropagation();
              if (!zoomDisabled) onToggleMaximize?.();
            }}
          >
            {isMaximized ? (
              <>
                <Minimize2Icon />
                <span className="whitespace-nowrap tabular-nums">{returnText}</span>
              </>
            ) : (
              <Maximize2Icon />
            )}
          </Button>
        }
      />
    </div>
  );
}
