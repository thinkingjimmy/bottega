/**
 * [INPUT]: Column identity, column count, hide/maximize/close callbacks, narrow 2A flag, and optional overflow tool items.
 * [OUTPUT]: Unified `[−] [□ / ❐ Return to N columns] [×]` window controls that adapt at < 280px into `[□] [⋯]` with a single merged menu.
 * [POS]: Used by conversation headers and by standard and merged tool card headers.
 * [PROTOCOL]: Update this header when making changes.
 */
import { part, plural, T, useGT } from "gt-react";
import { EllipsisIcon, MinusIcon, XIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import {
  resolveMultiColumnHeaderStage,
  type MultiColumnHeaderStage,
} from "./multiColumnHeaderAdaptive.logic";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";

export function WindowMaximizeGlyph({ className }: { readonly className?: string | undefined }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-3.5", className)}
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="2.75" />
    </svg>
  );
}

function WindowRestoreGlyph({ className }: { readonly className?: string | undefined }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-3.5", className)}
    >
      <rect x="3.5" y="7.5" width="13" height="13" rx="2.25" />
      <path d="M7.5 7.5V5.75a2.25 2.25 0 0 1 2.25-2.25h8.5a2.25 2.25 0 0 1 2.25 2.25v8.5a2.25 2.25 0 0 1-2.25 2.25H16.5" />
    </svg>
  );
}

export const MULTI_COLUMN_UNFOCUSED_HEADER_DIM_CLASS =
  "transition-opacity duration-150 [[data-multi-column-focused=false]_&]:opacity-45 dark:[[data-multi-column-focused=false]_&]:opacity-55 hover:opacity-100 focus-within:opacity-100 group-hover/card-header:opacity-100 group-hover/chat-header:opacity-100 has-[[data-popup-open]]:opacity-100";

/**
 * Observes a card/header element's untransformed layout width (`offsetWidth`) and derives its
 * 2A header density stage while ignoring transient widths during active grid/shelf transitions.
 */
export function useMultiColumnHeaderStage(
  element: HTMLElement | null,
  options: { readonly disabled?: boolean; readonly isMaximized?: boolean },
): MultiColumnHeaderStage {
  const [measuredStage, setMeasuredStage] = useState<MultiColumnHeaderStage>("full");
  const disabled = options.disabled === true;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Syncs card container width via ResizeObserver and settles cleanly when canvas transitions finish.
  useEffect(() => {
    if (!element || disabled) return;
    const canvas = element.closest<HTMLElement>("[data-multi-column-canvas]");
    const sync = () => {
      if (canvas?.getAttribute("data-multi-column-transitioning") === "true") return;
      const width = element.offsetWidth;
      if (width <= 0) return;
      const next = resolveMultiColumnHeaderStage(width, false);
      setMeasuredStage((current) => (current === next ? current : next));
    };
    sync();
    const stopResize = observeResize(element, sync);
    let mutationObserver: MutationObserver | null = null;
    if (canvas && typeof MutationObserver === "function") {
      mutationObserver = new MutationObserver(sync);
      mutationObserver.observe(canvas, {
        attributes: true,
        attributeFilter: ["data-multi-column-transitioning"],
      });
    }
    return () => {
      stopResize();
      mutationObserver?.disconnect();
    };
  }, [disabled, element]);

  return disabled || options.isMaximized === true ? "full" : measuredStage;
}

export function MultiColumnCardActions({
  columnId,
  title,
  columnCount,
  onHide,
  hideDisabled = false,
  onClose,
  closeDisabled = false,
  isMaximized,
  onToggleMaximize,
  narrow = false,
  overflowMenuItems,
}: {
  readonly columnId: string;
  readonly title: string;
  readonly columnCount?: number | undefined;
  readonly onHide: (() => void) | null;
  readonly hideDisabled?: boolean;
  readonly onClose: (() => void) | null;
  readonly closeDisabled?: boolean;
  readonly isMaximized: boolean;
  readonly onToggleMaximize?: (() => void) | undefined;
  readonly narrow?: boolean;
  readonly overflowMenuItems?: ReactNode;
}) {
  const gt = useGT();
  const hideLabel =
    columnId === MULTI_COLUMN_CHAT_COLUMN_ID ? gt`Hide conversation` : gt`Hide ${{ title }}`;
  const closeLabel =
    columnId === MULTI_COLUMN_CHAT_COLUMN_ID ? gt`Close conversation` : gt`Close ${{ title }}`;
  const effectiveHideDisabled = hideDisabled || onHide === null;
  const effectiveCloseDisabled = closeDisabled || onClose === null;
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
  const closeTooltip = effectiveCloseDisabled
    ? columnCount !== undefined && columnCount <= 1
      ? gt`At least one card must stay visible`
      : gt`Close`
    : gt`Close`;

  const isNarrowCollapsed = narrow && !isMaximized;

  return (
    <div className="inline-flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      {!isNarrowCollapsed ? (
        <SharedTooltipTrigger
          label={
            effectiveHideDisabled
              ? gt`At least one card must stay visible`
              : gt`Minimize to top bar`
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
              <MinusIcon />
            </Button>
          }
        />
      ) : null}
      <SharedTooltipTrigger
        key="maximize"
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
                <WindowRestoreGlyph className="size-3" />
                <span className="whitespace-nowrap tabular-nums">{returnText}</span>
              </>
            ) : (
              <WindowMaximizeGlyph />
            )}
          </Button>
        }
      />
      {isNarrowCollapsed ? (
        <Menu>
          <SharedTooltipTrigger
            label={gt`Card actions`}
            side="bottom"
            render={
              <MenuTrigger
                render={
                  <Button
                    variant="ghost-muted"
                    size="icon-xs"
                    data-multi-column-card-more={columnId}
                    aria-label={gt`Card actions for ${{ label: title }}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <EllipsisIcon />
                  </Button>
                }
              />
            }
          />
          <MenuPopup align="end" side="bottom" sideOffset={6} className="min-w-44">
            <MenuItem
              disabled={effectiveHideDisabled}
              onClick={() => {
                if (!effectiveHideDisabled) onHide?.();
              }}
            >
              <MinusIcon />
              <span>
                <T>Minimize to top bar</T>
              </span>
            </MenuItem>
            <MenuItem
              disabled={effectiveCloseDisabled}
              onClick={() => {
                if (!effectiveCloseDisabled) onClose?.();
              }}
            >
              <XIcon />
              <span>
                <T>Close</T>
              </span>
            </MenuItem>
            {overflowMenuItems ? (
              <>
                <MenuSeparator />
                {overflowMenuItems}
              </>
            ) : null}
          </MenuPopup>
        </Menu>
      ) : (
        <SharedTooltipTrigger
          label={closeTooltip}
          side="bottom"
          disabled={false}
          render={
            <Button
              variant={effectiveCloseDisabled ? "ghost-muted" : "ghost-destructive"}
              size="icon-xs"
              disabled={effectiveCloseDisabled}
              data-multi-column-close-card={columnId}
              aria-label={closeLabel}
              onClick={(event) => {
                event.stopPropagation();
                if (!effectiveCloseDisabled) onClose?.();
              }}
            >
              <XIcon />
            </Button>
          }
        />
      )}
    </div>
  );
}
