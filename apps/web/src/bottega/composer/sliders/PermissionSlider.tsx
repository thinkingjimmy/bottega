/**
 * [INPUT]: Supported runtime modes, their localized labels and policy limits, menu actions, and focus scope.
 * [OUTPUT]: PermissionSliderPopup and its RuntimeModeOption type with natural height, calm hover preview, and glide-then-dismiss motion.
 * [POS]: Permission picker shared by the composer footer, context strip, and overflow menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Menu } from "@base-ui/react/menu";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import {
  type ComponentProps,
  type PointerEvent,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { AnimatedHeight } from "~/components/AnimatedHeight";
import { useComposerMenuProps } from "~/components/chat/composerEventScope";
import type { resolveRuntimeModeOption } from "~/components/chat/runtimeModeConfig";
import { MenuPopup } from "~/components/ui/menu";
import { PopupActionsProvider } from "~/components/ui/open-popups";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import {
  RuntimeModeLimitsTargetContext,
  useProviderRuntimeModeLimits,
} from "~/state/runtimeModeLimits";
import {
  sliderStopAt,
  sliderStopAtWithHysteresis,
  sliderStopOffset,
  SteppedSliderThumb,
  SteppedSliderTrack,
} from "./SteppedSliderTrack";

export type RuntimeModeOption = ReturnType<typeof resolveRuntimeModeOption>;

interface PermissionSliderProps {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}

const HOVER_INTENT_MS = 60;
const HOVER_LEAVE_GRACE_MS = 140;
const CLICK_SETTLE_PULSE_MS = 185;
const CLICK_DISMISS_MS = 400;
const DRAG_SETTLE_PULSE_MS = 35;
const DRAG_DISMISS_MS = 210;
const DRAG_DISTANCE_THRESHOLD_PX = 10;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clearTimeoutRef(ref: { current: number | null }) {
  if (ref.current !== null) {
    window.clearTimeout(ref.current);
    ref.current = null;
  }
}

export function PermissionSliderPopup({
  align = "start",
  side = "bottom",
  ...props
}: PermissionSliderProps & Pick<ComponentProps<typeof MenuPopup>, "align" | "side">) {
  const menuProps = useComposerMenuProps();
  return (
    <MenuPopup {...menuProps} side={side} align={align} variant="card" className="w-72">
      <PermissionSlider {...props} />
    </MenuPopup>
  );
}

function PermissionSlider({
  runtimeMode,
  runtimeModeOptions: options,
  onRuntimeModeChange,
}: PermissionSliderProps) {
  const gt = useGT();
  const popupActionsRef = use(PopupActionsProvider);
  // Mounted only while a picker is open, so this asks the server again each time one opens.
  useProviderRuntimeModeLimits(use(RuntimeModeLimitsTargetContext), "picker");
  const label = gt`Permissions`;
  const descriptionId = useId();
  const [hoveredMode, setHoveredMode] = useState<RuntimeMode | null>(null);
  const [previewMode, setPreviewMode] = useState<RuntimeMode | null>(null);
  const [committedMode, setCommittedMode] = useState<RuntimeMode | null>(null);
  const [dragging, setDragging] = useState(false);
  const [bottomHoverMinHeight, setBottomHoverMinHeight] = useState<number | null>(null);
  const [hasSwappedCopy, setHasSwappedCopy] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const pointerInsideTrackRef = useRef(false);
  const dragStateRef = useRef({ downX: 0, downIndex: -1, didDrag: false });
  const lastReleaseWasDragRef = useRef(false);
  const pendingCommitRef = useRef<RuntimeMode | null>(null);
  const commitRuntimeMode = useStableCallback(onRuntimeModeChange);

  const hoverIntentTimerRef = useRef<number | null>(null);
  const leaveGraceTimerRef = useRef<number | null>(null);
  const confirmPulseTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const activeMode = committedMode ?? runtimeMode;
  const selected = options.findIndex((option) => option.mode === activeMode);
  const preview = options.findIndex((option) => option.mode === previewMode);
  const shown = options[preview] ?? options[selected];
  const thumb =
    dragging && preview >= 0 && shown?.disabledReason === undefined ? preview : selected;
  const ThumbIcon = options[thumb]?.icon;
  const isHoverPreview = !dragging && previewMode !== null && previewMode !== activeMode;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending hover/dismiss timers and flushes an uncommitted pick on unmount
  useEffect(() => {
    return () => {
      clearTimeoutRef(hoverIntentTimerRef);
      clearTimeoutRef(leaveGraceTimerRef);
      clearTimeoutRef(confirmPulseTimerRef);
      clearTimeoutRef(closeTimerRef);
      if (pendingCommitRef.current !== null) {
        const pending = pendingCommitRef.current;
        pendingCommitRef.current = null;
        commitRuntimeMode(pending);
      }
    };
  }, [commitRuntimeMode]);

  const latchBottomHoverHeight = () => {
    const popup = rootRef.current?.closest<HTMLElement>('[data-slot="menu-popup"]');
    if (popup?.dataset.side !== "bottom") return;
    const height = Math.ceil(detailsRef.current?.scrollHeight ?? 0);
    if (height > 0) {
      setBottomHoverMinHeight((current) => (current === null ? height : Math.max(current, height)));
    }
  };

  const applyPreviewMode = (nextMode: RuntimeMode | null, { fromHover = false } = {}) => {
    if (fromHover) latchBottomHoverHeight();
    setPreviewMode((current) => {
      if (current !== nextMode) setHasSwappedCopy(true);
      return nextMode;
    });
  };

  const pulseThumbConfirm = () => {
    if (prefersReducedMotion()) return;
    thumbRef.current?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.08)", offset: 0.45 },
        { transform: "scale(1)" },
      ],
      { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  };

  const flushCommitAndClose = (mode: RuntimeMode) => {
    pendingCommitRef.current = null;
    if (mode !== runtimeMode) commitRuntimeMode(mode);
    popupActionsRef?.current?.close();
  };

  const activateMode = (nextMode: RuntimeMode) => {
    const viaDrag = lastReleaseWasDragRef.current;
    lastReleaseWasDragRef.current = false;
    const option = options.find((item) => item.mode === nextMode);
    if (!option || option.disabledReason !== undefined) return;

    clearTimeoutRef(hoverIntentTimerRef);
    clearTimeoutRef(leaveGraceTimerRef);
    clearTimeoutRef(confirmPulseTimerRef);
    clearTimeoutRef(closeTimerRef);

    // Clicking the already-selected stop closes immediately with a soft exit transition.
    if (nextMode === activeMode && !viaDrag) {
      if (pendingCommitRef.current !== null) {
        flushCommitAndClose(pendingCommitRef.current);
      } else {
        popupActionsRef?.current?.close();
      }
      return;
    }

    setBottomHoverMinHeight(null);
    setHasSwappedCopy(true);
    setCommittedMode(nextMode);
    setPreviewMode(null);
    setHoveredMode(nextMode);
    pendingCommitRef.current = nextMode;

    if (prefersReducedMotion()) {
      flushCommitAndClose(nextMode);
      return;
    }

    const pulseDelay = viaDrag ? DRAG_SETTLE_PULSE_MS : CLICK_SETTLE_PULSE_MS;
    const dismissDelay = viaDrag ? DRAG_DISMISS_MS : CLICK_DISMISS_MS;
    confirmPulseTimerRef.current = window.setTimeout(() => {
      confirmPulseTimerRef.current = null;
      pulseThumbConfirm();
    }, pulseDelay);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      flushCommitAndClose(nextMode);
    }, dismissDelay);
  };

  const handleTrackPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    if (dragging) {
      const currentIndex = preview >= 0 ? preview : selected;
      const index = sliderStopAtWithHysteresis(
        event.currentTarget,
        event.clientX,
        options.length,
        currentIndex >= 0 ? currentIndex : null,
      );
      if (
        Math.abs(event.clientX - dragStateRef.current.downX) > DRAG_DISTANCE_THRESHOLD_PX ||
        index !== dragStateRef.current.downIndex
      ) {
        dragStateRef.current.didDrag = true;
      }
      const nextMode = options[index]?.mode ?? null;
      setHoveredMode(nextMode);
      applyPreviewMode(nextMode);
      return;
    }

    pointerInsideTrackRef.current = true;
    clearTimeoutRef(leaveGraceTimerRef);
    const currentHoveredIndex =
      hoveredMode === null ? null : options.findIndex((option) => option.mode === hoveredMode);
    const index = sliderStopAtWithHysteresis(
      event.currentTarget,
      event.clientX,
      options.length,
      currentHoveredIndex !== null && currentHoveredIndex >= 0 ? currentHoveredIndex : null,
    );
    const nextMode = options[index]?.mode ?? null;
    if (nextMode === hoveredMode) return;
    setHoveredMode(nextMode);
    clearTimeoutRef(hoverIntentTimerRef);
    if (prefersReducedMotion()) {
      applyPreviewMode(nextMode, { fromHover: true });
      return;
    }
    hoverIntentTimerRef.current = window.setTimeout(() => {
      hoverIntentTimerRef.current = null;
      applyPreviewMode(nextMode, { fromHover: true });
    }, HOVER_INTENT_MS);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget;
    if (!event.isPrimary || event.button !== 0 || !track.hasPointerCapture(event.pointerId)) return;
    const wasDrag = dragStateRef.current.didDrag;
    const inside =
      wasDrag || track.contains(track.ownerDocument.elementFromPoint(event.clientX, event.clientY));
    if (!inside) {
      setHoveredMode(null);
      applyPreviewMode(null);
      return;
    }
    const index = sliderStopAt(track, event.clientX, options.length);
    if (options[index]?.disabledReason !== undefined) return;
    lastReleaseWasDragRef.current = wasDrag;
    // Use the same menu activation and focus return as Enter and assistive technology.
    track.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[index]?.click();
  };

  return (
    <div ref={rootRef} data-composer-permissions className="flex flex-col px-3 pt-2.5 pb-3">
      <AnimatedHeight>
        <div
          ref={detailsRef}
          aria-hidden="true"
          data-slot="permission-details"
          style={bottomHoverMinHeight !== null ? { minHeight: bottomHoverMinHeight } : undefined}
          className="px-0.5 wrap-anywhere"
        >
          <div
            key={hasSwappedCopy ? (shown?.mode ?? "none") : "initial"}
            className={cn(
              "grid content-start gap-0.5",
              hasSwappedCopy && "animate-permission-details-in motion-reduce:animate-none",
            )}
          >
            <span
              className={cn(
                "font-semibold text-sm leading-5 transition-colors duration-120 motion-reduce:transition-none",
                isHoverPreview ? "text-foreground/78" : "text-foreground",
              )}
            >
              {shown?.label}
            </span>
            <span className="line-clamp-2 text-muted-foreground text-xs leading-4">
              {shown?.disabledReason ?? shown?.description}
            </span>
          </div>
        </div>
      </AnimatedHeight>
      <Menu.RadioGroup
        aria-label={label}
        value={activeMode}
        onValueChange={(value: RuntimeMode) => {
          if (value !== activeMode && pendingCommitRef.current !== value) {
            activateMode(value);
          }
        }}
        className="mt-2.5 shrink-0"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const stops = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
          );
          const from = stops.findIndex(
            (stop) => stop === event.currentTarget.ownerDocument.activeElement,
          );
          if (from < 0) return;
          event.preventDefault();
          event.stopPropagation();
          stops[from + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
        }}
      >
        <SteppedSliderTrack
          count={options.length}
          index={thumb}
          className="cursor-pointer dark:bg-(--bg-selected)"
          onPointerEnter={(event) => {
            if (!event.isPrimary) return;
            pointerInsideTrackRef.current = true;
            clearTimeoutRef(leaveGraceTimerRef);
          }}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            clearTimeoutRef(hoverIntentTimerRef);
            clearTimeoutRef(leaveGraceTimerRef);
            clearTimeoutRef(confirmPulseTimerRef);
            clearTimeoutRef(closeTimerRef);
            pointerInsideTrackRef.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            const index = sliderStopAt(event.currentTarget, event.clientX, options.length);
            dragStateRef.current = { downX: event.clientX, downIndex: index, didDrag: false };
            setDragging(true);
            const nextMode = options[index]?.mode ?? null;
            setHoveredMode(nextMode);
            applyPreviewMode(nextMode);
          }}
          onPointerMove={handleTrackPointerMove}
          onPointerLeave={() => {
            pointerInsideTrackRef.current = false;
            if (dragging) return;
            clearTimeoutRef(hoverIntentTimerRef);
            clearTimeoutRef(leaveGraceTimerRef);
            if (prefersReducedMotion()) {
              setHoveredMode(null);
              applyPreviewMode(null);
              return;
            }
            leaveGraceTimerRef.current = window.setTimeout(() => {
              leaveGraceTimerRef.current = null;
              setHoveredMode(null);
              applyPreviewMode(null, { fromHover: true });
            }, HOVER_LEAVE_GRACE_MS);
          }}
          onPointerUp={release}
          onPointerCancel={(event) => {
            if (!event.isPrimary) return;
            pointerInsideTrackRef.current = false;
            setHoveredMode(null);
            applyPreviewMode(null);
          }}
          onLostPointerCapture={(event) => {
            if (event.isPrimary && event.target === event.currentTarget) setDragging(false);
          }}
        >
          {options.map((option, stop) => {
            const isHovered =
              !dragging &&
              hoveredMode === option.mode &&
              option.disabledReason === undefined &&
              stop !== thumb;
            return (
              <Menu.RadioItem
                key={option.mode}
                value={option.mode}
                disabled={option.disabledReason !== undefined}
                label={option.label}
                aria-label={option.label}
                aria-describedby={`${descriptionId}-${option.mode}`}
                closeOnClick={false}
                onClick={() => activateMode(option.mode)}
                onFocus={() => {
                  if (pointerInsideTrackRef.current || dragging) return;
                  applyPreviewMode(option.mode);
                }}
                onBlur={() => {
                  if (pointerInsideTrackRef.current || dragging) return;
                  applyPreviewMode(null);
                }}
                className={cn(
                  "absolute top-0 grid size-(--slider-thumb-size) place-items-center rounded-full outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-disabled:cursor-not-allowed data-disabled:opacity-40",
                  stop < thumb
                    ? "text-primary-foreground/80 dark:text-primary-foreground/70"
                    : "text-muted-foreground dark:text-muted-foreground/64",
                  stop <= thumb && "dark:focus-visible:ring-primary-foreground",
                )}
                style={{ left: sliderStopOffset(stop, options.length) }}
              >
                {stop !== thumb && (
                  <span
                    className={cn(
                      "grid size-6 place-items-center rounded-full transition-[background-color,transform,color] duration-150 ease-glide motion-reduce:transition-none",
                      isHovered &&
                        (stop < thumb
                          ? "scale-108 bg-primary-foreground/16 text-primary-foreground dark:bg-primary-foreground/14"
                          : "scale-108 bg-foreground/8 text-foreground dark:bg-foreground/12"),
                    )}
                  >
                    <option.icon aria-hidden="true" className="size-3.5" />
                  </span>
                )}
                <span id={`${descriptionId}-${option.mode}`} className="sr-only">
                  {option.disabledReason ?? option.description}
                </span>
              </Menu.RadioItem>
            );
          })}
          {ThumbIcon && (
            <SteppedSliderThumb
              ref={thumbRef}
              aria-hidden="true"
              className={cn(
                "pointer-events-none bg-popover text-popover-foreground ring-foreground/15 ring-inset dark:bg-foreground dark:text-primary-foreground",
                dragging && "scale-104",
              )}
            >
              <ThumbIcon className="size-4" />
            </SteppedSliderThumb>
          )}
        </SteppedSliderTrack>
      </Menu.RadioGroup>
    </div>
  );
}
