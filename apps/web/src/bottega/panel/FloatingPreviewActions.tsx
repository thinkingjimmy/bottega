/**
 * [INPUT]: Floating preview frame, canvas size, chat layout clearance, recording state, browser/contextual actions, and drag handlers.
 * [OUTPUT]: FloatingPreviewActions, FloatingBrowserPreviewActions, and resolveFloatingPreviewLeftEdge for the unified top-right pill.
 * [POS]: Renders the single-row, canvas-clamped floating preview toolbar and its chat-lane clearance shared by browser and device mini players.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { GripVertical, Hand, PanelRightIcon, PictureInPicture2, XIcon } from "lucide-react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import { supportsServerPictureInPicture } from "~/browser/serverPictureInPicture";
import {
  PREVIEW_MINI_PLAYER_EDGE_GAP,
  type PreviewMiniPlayerFrame,
} from "~/components/preview/previewMiniPlayerLayout";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { PreviewMiniPlayerSize } from "~/previewMiniPlayerStore";

// Maximum rendered width of the action pill with grip, recording dot, and all four icon-xs buttons.
const FLOATING_PREVIEW_ACTIONS_MAX_WIDTH = 168;
const FLOATING_PREVIEW_ACTIONS_EDGE_GAP = 8;

interface FloatingPreviewCanvasLayout {
  readonly chat: { readonly left: number; readonly width: number };
  readonly htmlPreview: { readonly left: number; readonly width: number };
  readonly overlapsChat: boolean;
}

/**
 * Leftmost horizontal coordinate the preview and its action pill can occupy without covering chat
 * when a narrow portrait preview sits beside the chat lane.
 */
export function resolveFloatingPreviewLeftEdge(
  frame: PreviewMiniPlayerFrame,
  containerWidth: number,
  gap: number,
): number {
  const pillSpan = FLOATING_PREVIEW_ACTIONS_MAX_WIDTH + FLOATING_PREVIEW_ACTIONS_EDGE_GAP + gap;
  return Math.min(frame.x, Math.max(gap, containerWidth - pillSpan));
}

function FloatingPreviewActionButton({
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

export function FloatingBrowserPreviewActions({
  hasControl,
  onReleaseControl,
  isArtifact,
  serverTab,
  hasPdf,
  poppedOut,
  popOutDisabled,
  onTogglePopOut,
}: {
  readonly hasControl: boolean;
  readonly onReleaseControl: () => void;
  readonly isArtifact: boolean;
  readonly serverTab: boolean;
  readonly hasPdf: boolean;
  readonly poppedOut: boolean;
  readonly popOutDisabled: boolean;
  readonly onTogglePopOut: () => void;
}) {
  const gt = useGT();
  // Artifacts render interactive canvases that cannot be used in a read-only popped-out stream.
  const canPopOut =
    poppedOut || (!isArtifact && (serverTab ? !hasPdf && supportsServerPictureInPicture() : true));

  return (
    <>
      {hasControl ? (
        <FloatingPreviewActionButton
          label={gt`Release control`}
          tooltip={<T>Release control</T>}
          onClick={onReleaseControl}
        >
          <Hand aria-hidden />
        </FloatingPreviewActionButton>
      ) : null}
      {canPopOut ? (
        <FloatingPreviewActionButton
          variant={poppedOut ? "secondary" : "ghost"}
          label={poppedOut ? gt`Close popped-out preview` : gt`Pop preview into separate window`}
          tooltip={poppedOut ? gt`Close separate window` : gt`Pop into separate window`}
          disabled={popOutDisabled}
          onClick={onTogglePopOut}
        >
          <PictureInPicture2 aria-hidden />
        </FloatingPreviewActionButton>
      ) : null}
    </>
  );
}

function resolveTrackStyle(
  inset: number,
  frame: PreviewMiniPlayerFrame,
  container: PreviewMiniPlayerSize | null,
  layout: FloatingPreviewCanvasLayout | null,
): CSSProperties {
  if (!container) {
    return { right: inset, top: inset };
  }
  const edgeGap = Math.min(inset, Math.max(0, Math.floor(container.width / 2)));
  const maxLeft = Math.max(edgeGap, container.width - edgeGap);
  const chatClearance =
    layout && !layout.overlapsChat
      ? Math.max(
          layout.chat.left + layout.chat.width,
          layout.htmlPreview.left + layout.htmlPreview.width,
        ) + PREVIEW_MINI_PLAYER_EDGE_GAP
      : 0;
  const trackLeft = Math.min(maxLeft, Math.max(edgeGap, chatClearance));
  const trackRight = Math.max(
    trackLeft,
    Math.min(container.width - edgeGap, frame.x + frame.width - inset),
  );
  return {
    left: trackLeft - frame.x,
    right: frame.x + frame.width - trackRight,
    top: inset,
  };
}

export function FloatingPreviewActions({
  inset,
  frame,
  container,
  layout = null,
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
  readonly frame: PreviewMiniPlayerFrame;
  readonly container: PreviewMiniPlayerSize | null;
  readonly layout?: FloatingPreviewCanvasLayout | null;
  readonly recording?: boolean;
  readonly actions?: ReactNode;
  readonly onOpenInPanel: (() => void) | undefined;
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
      className="pointer-events-none absolute z-[49] flex justify-end-safe"
      style={resolveTrackStyle(inset, frame, container, layout)}
    >
      <div
        data-floating-preview-actions=""
        className={cn(
          "group/mini-actions pointer-events-auto flex w-max shrink-0 cursor-grab touch-none items-center gap-0.5 rounded-xl border border-border/80 bg-popover/88 p-1 text-popover-foreground shadow-sm/15 backdrop-blur-xl transition-[background-color,border-color,box-shadow] duration-150",
          "hover:border-border hover:bg-popover/96 hover:shadow-md/20 focus-within:border-border focus-within:bg-popover/96 focus-within:shadow-md/20 active:cursor-grabbing pointer-coarse:gap-1",
        )}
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
        {onOpenInPanel ? (
          <FloatingPreviewActionButton
            label={gt`Open preview in right panel`}
            tooltip={<T>Open in right panel</T>}
            onClick={onOpenInPanel}
          >
            <PanelRightIcon aria-hidden />
          </FloatingPreviewActionButton>
        ) : null}
        <FloatingPreviewActionButton
          label={gt`Close floating preview`}
          tooltip={<T>Close floating preview</T>}
          onClick={onClose}
        >
          <XIcon aria-hidden />
        </FloatingPreviewActionButton>
      </div>
    </div>
  );
}
