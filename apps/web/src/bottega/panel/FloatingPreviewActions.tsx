/**
 * [INPUT]: Floating preview inset, recording state, contextual action buttons, panel/close callbacks, and drag handlers.
 * [OUTPUT]: FloatingPreviewActions and FloatingPreviewActionButton for the unified top-right floating preview pill.
 * [POS]: Renders the single-row floating preview toolbar shared by browser and device mini players.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { GripVertical, PanelRightIcon, XIcon } from "lucide-react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

export function FloatingPreviewActionButton({
  label,
  tooltip,
  variant = "ghost",
  disabled,
  onClick,
  children,
}: {
  readonly label: string;
  readonly tooltip: ReactNode;
  readonly variant?: "ghost" | "secondary";
  readonly disabled?: boolean | undefined;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant={variant}
          size="icon-xs"
          aria-label={label}
          disabled={disabled}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClick}
        />
      }
      label={tooltip}
      side="top"
    >
      {children}
    </SharedTooltipTrigger>
  );
}

export function FloatingPreviewActions({
  inset,
  recording = false,
  actions,
  onOpenInPanel,
  onClose,
  onDragPointerDown,
  onDragPointerMove,
  onDragPointerUp,
  onDragPointerCancel,
  onDragLostPointerCapture,
}: {
  readonly inset: number;
  readonly recording?: boolean;
  readonly actions?: ReactNode;
  readonly onOpenInPanel: () => void;
  readonly onClose: () => void;
  readonly onDragPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onDragPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onDragPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onDragPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onDragLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  const gt = useGT();

  return (
    <div
      data-floating-preview-actions=""
      className={cn(
        "group/mini-actions pointer-events-auto absolute z-[49] flex max-w-[calc(100%-1rem)] cursor-grab touch-none items-center gap-0.5 rounded-xl border border-border/80 bg-popover/88 p-1 text-popover-foreground shadow-sm/15 backdrop-blur-xl transition-[background-color,border-color,box-shadow] duration-150",
        "hover:border-border hover:bg-popover/96 hover:shadow-md/20 focus-within:border-border focus-within:bg-popover/96 focus-within:shadow-md/20 active:cursor-grabbing pointer-coarse:gap-1",
      )}
      style={{ right: inset, top: inset }}
      onPointerDown={onDragPointerDown}
      onPointerMove={onDragPointerMove}
      onPointerUp={onDragPointerUp}
      onPointerCancel={onDragPointerCancel}
      onLostPointerCapture={onDragLostPointerCapture}
    >
      <span
        aria-hidden
        data-floating-preview-drag-handle=""
        className="flex h-6 w-4 shrink-0 items-center justify-center pl-0.5 text-muted-foreground/65 transition-colors group-hover/mini-actions:text-muted-foreground pointer-coarse:h-7 pointer-coarse:w-6"
      >
        <GripVertical className="size-3.5" />
      </span>
      {recording ? (
        <span
          role="status"
          aria-label={gt`Recording preview`}
          className="flex size-5 shrink-0 items-center justify-center"
        >
          <span className="size-2 rounded-full bg-destructive motion-safe:animate-status-pulse" />
        </span>
      ) : null}
      {actions}
      <FloatingPreviewActionButton
        label={gt`Open preview in right panel`}
        tooltip={<T>Open in right panel</T>}
        onClick={onOpenInPanel}
      >
        <PanelRightIcon aria-hidden />
      </FloatingPreviewActionButton>
      <FloatingPreviewActionButton
        label={gt`Close floating preview`}
        tooltip={<T>Close floating preview</T>}
        onClick={onClose}
      >
        <XIcon aria-hidden />
      </FloatingPreviewActionButton>
    </div>
  );
}
