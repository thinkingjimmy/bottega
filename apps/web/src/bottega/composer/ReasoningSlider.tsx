/**
 * [INPUT]: Model reasoning choices, the shared stepped track, and the bottega-reasoning-* keyframes.
 * [OUTPUT]: Provides ReasoningSlider, a stepped slider that names the selected level above it.
 * [POS]: apps/web/src/bottega/composer's reasoning control under the model list; the top level plays a speed effect.
 * [PROTOCOL]: Update this header when making changes.
 */
import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { cn } from "~/lib/utils";
import {
  sliderStopAt,
  sliderStopOffset,
  SteppedSliderThumb,
  SteppedSliderTrack,
} from "./sliders/SteppedSliderTrack";

export interface ReasoningSliderOption {
  readonly id: string;
  readonly label: string;
}

// Streaks race right to left at different heights and speeds; fixed values keep renders stable.
const STREAKS = [
  { top: "22%", width: "1.25rem", duration: "0.9s", delay: "-0.1s" },
  { top: "38%", width: "0.5rem", duration: "0.6s", delay: "-0.45s" },
  { top: "55%", width: "1.75rem", duration: "1.1s", delay: "-0.7s" },
  { top: "70%", width: "0.75rem", duration: "0.7s", delay: "-0.2s" },
  { top: "30%", width: "0.375rem", duration: "0.5s", delay: "-0.3s" },
  { top: "62%", width: "1rem", duration: "0.8s", delay: "-0.55s" },
  { top: "46%", width: "0.25rem", duration: "0.55s", delay: "-0.05s" },
  { top: "78%", width: "0.5rem", duration: "0.95s", delay: "-0.85s" },
] as const;

/** The top level's fill: a gradient with fast streaks racing across it. */
function SpeedEffect() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-full bg-linear-to-r from-info to-primary motion-reduce:hidden"
    >
      {STREAKS.map((streak) => (
        <span
          key={`${streak.top}:${streak.delay}`}
          className="absolute inset-x-0 h-px will-change-transform"
          style={{
            top: streak.top,
            animation: `bottega-reasoning-streak ${streak.duration} linear ${streak.delay} infinite`,
          }}
        >
          <span
            className="absolute right-0 h-px rounded-full bg-linear-to-r from-white/0 to-white/90"
            style={{ width: streak.width }}
          />
        </span>
      ))}
    </span>
  );
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ReasoningSlider(props: {
  readonly label: string;
  readonly options: ReadonlyArray<ReasoningSliderOption>;
  /** No stop shows as selected when the value is not one of the options, such as Ultrathink. */
  readonly value: string | undefined;
  readonly disabled?: boolean;
  readonly onPick: (id: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  const draggingRef = useRef(false);
  // The stop the last pointer move picked, read on release before the new value renders.
  const pickedRef = useRef(-1);
  const { options } = props;
  const count = options.length;
  const index = options.findIndex((option) => option.id === props.value);
  const selected = index >= 0 ? options[index] : undefined;
  const atTop = count >= 3 && index === count - 1;
  const isTop = (stop: number) => count >= 3 && stop === count - 1;

  /** Landing on the top level pops the thumb and sends a ring out from it. */
  const celebrate = () => {
    if (prefersReducedMotion()) return;
    thumbRef.current?.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.18)", offset: 0.35 },
        { transform: "scale(0.96)", offset: 0.7 },
        { transform: "scale(1)" },
      ],
      { duration: 420, easing: "ease-out" },
    );
    ringRef.current?.animate(
      [
        { transform: "scale(1)", opacity: 0.65 },
        { transform: "scale(2.2)", opacity: 0 },
      ],
      { duration: 560, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
    );
  };

  const pick = (next: number) => {
    const stop = Math.min(count - 1, Math.max(0, next));
    pickedRef.current = stop;
    const option = options[stop];
    if (option && option.id !== props.value) props.onPick(option.id);
    return stop;
  };
  const pickAt = (clientX: number) => {
    const track = trackRef.current;
    if (!track || count < 2) return;
    pick(sliderStopAt(track, clientX, count));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (props.disabled || event.button !== 0) return;
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.querySelector<HTMLElement>("[role=slider]")?.focus({ preventScroll: true });
    pickAt(event.clientX);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) pickAt(event.clientX);
  };
  const endDrag = (released: boolean) => {
    if (draggingRef.current && released && isTop(pickedRef.current)) celebrate();
    draggingRef.current = false;
  };

  /**
   * Left and Right step through levels, Home and End jump to the ends. Left at the first level is
   * left to the picker, which returns to search.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (props.disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from = index < 0 ? 0 : index;
    const next =
      event.key === "ArrowRight"
        ? from + 1
        : event.key === "ArrowLeft"
          ? from - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : null;
    if (next === null || (event.key === "ArrowLeft" && from === 0)) return;
    event.preventDefault();
    event.stopPropagation();
    if (isTop(pick(next)) && !atTop) celebrate();
  };

  return (
    <div className={cn("flex flex-col gap-1.5", props.disabled && "opacity-64")}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{props.label}</span>
        <span
          aria-hidden="true"
          className={cn("truncate font-medium text-foreground", atTop && "text-primary")}
        >
          {selected?.label ?? ""}
        </span>
      </div>
      <SteppedSliderTrack
        ref={trackRef}
        index={index}
        count={count}
        fill={atTop ? <SpeedEffect /> : null}
        className={props.disabled ? "cursor-not-allowed" : "cursor-pointer"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
      >
        {count > 1
          ? options.map((option, stop) => (
              <span
                key={option.id}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute top-1/2 ml-[calc(var(--slider-thumb-size)/2)] size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                  stop <= index ? "bg-primary-foreground/55" : "bg-muted-foreground/40",
                  atTop && stop <= index && "bg-white/70",
                )}
                style={{ left: sliderStopOffset(stop, count) }}
              />
            ))
          : null}
        <span
          ref={ringRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-(--slider-thumb-left) size-(--slider-thumb-size) rounded-full opacity-0 ring-2 ring-primary"
        />
        <SteppedSliderThumb
          ref={thumbRef}
          role="slider"
          tabIndex={props.disabled ? -1 : 0}
          aria-label={props.label}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, count - 1)}
          aria-valuenow={index < 0 ? undefined : index}
          aria-valuetext={selected?.label}
          aria-disabled={props.disabled || undefined}
          // Focus lands on the level after a model pick.
          data-effort-level
          data-effort-row
          onKeyDown={onKeyDown}
        />
      </SteppedSliderTrack>
    </div>
  );
}
