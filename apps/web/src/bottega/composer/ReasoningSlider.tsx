/**
 * [INPUT]: Model reasoning choices, response speed, and the shared stepped track.
 * [OUTPUT]: Provides ReasoningSlider, a stepped slider that names the selected level above it.
 * [POS]: apps/web/src/bottega/composer's reasoning control under the model list; color shows effort and motion shows speed.
 * [PROTOCOL]: Update this header when making changes.
 */
import "./ReasoningSlider.css";
import { ZapIcon } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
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

type ResponseSpeed = "fast" | "ultrafast";

function SpeedEffect({ speed, compact = false }: { speed: ResponseSpeed; compact?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- change the running animations' rate without resetting their positions
  useLayoutEffect(() => {
    if (reducedMotion) return;
    for (const animation of ref.current?.getAnimations({ subtree: true }) ?? []) {
      if ("animationName" in animation && animation.animationName === "bottega-reasoning-streak") {
        animation.updatePlaybackRate(speed === "ultrafast" ? 1.6 : 1);
      }
    }
  }, [speed, reducedMotion]);

  if (reducedMotion) return null;
  // At the first stop the thumb covers the fill, so the streak crosses a bolt.
  if (compact) {
    return (
      <span ref={ref} aria-hidden="true" className="relative overflow-hidden">
        <ZapIcon className="size-4 fill-current" />
        <span className="absolute inset-y-0 start-1/2 w-[200%]" data-reasoning-glint />
      </span>
    );
  }

  // The full track sets the travel distance. The fill only clips it.
  return (
    <span ref={ref} aria-hidden="true" className="absolute inset-y-0 left-0 w-[100cqi]">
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

export function ReasoningSlider(props: {
  readonly label: string;
  readonly options: ReadonlyArray<ReasoningSliderOption>;
  /** No stop shows as selected when the value is not one of the options, such as Ultrathink. */
  readonly value: string | undefined;
  readonly disabled?: boolean;
  readonly speed: ResponseSpeed | null;
  readonly subject?: React.ReactNode;
  readonly onPick: (id: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const { options, speed } = props;
  const count = options.length;
  const index = options.findIndex((option) => option.id === props.value);
  const selected = options[index];
  const atStart = index === 0 && count > 1;
  const label = selected?.label ?? (props.value === "ultrathink" ? "Ultrathink" : "");

  const pick = (next: number) => {
    const stop = Math.min(count - 1, Math.max(0, next));
    const option = options[stop];
    if (option && option.id !== props.value) props.onPick(option.id);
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
  const endDrag = () => {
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
    pick(next);
  };

  return (
    <div
      className={cn("flex flex-col gap-1.5", props.disabled && "opacity-64")}
      data-reasoning-level={selected?.id.toLowerCase() ?? ""}
    >
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="shrink-0 text-muted-foreground">{props.label}</span>
        {props.subject}
        <span
          aria-hidden="true"
          className="max-w-1/2 shrink-0 truncate font-medium text-(--effort-text) transition-colors motion-reduce:transition-none"
        >
          {label}
        </span>
      </div>
      <SteppedSliderTrack
        ref={trackRef}
        index={index}
        count={count}
        fill={speed && !atStart ? <SpeedEffect speed={speed} /> : null}
        fillClassName="bg-(--effort) bg-(image:--effort-shading) transition-[width,background-color]"
        className={cn(
          "@container dark:bg-foreground/12",
          props.disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {count > 1
          ? options.map((option, stop) => (
              <span
                key={option.id}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute top-1/2 ml-[calc(var(--slider-thumb-size)/2)] size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
                  stop <= index ? "bg-white/68" : "bg-muted-foreground/40",
                )}
                style={{ left: sliderStopOffset(stop, count) }}
              />
            ))
          : null}
        <SteppedSliderThumb
          className={cn(
            "text-(--effort) transition-[left,color]",
            atStart && "inset-ring-2 inset-ring-current",
            !selected && "bg-transparent shadow-none ring-0",
          )}
          role="slider"
          tabIndex={props.disabled ? -1 : 0}
          aria-label={props.label}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, count - 1)}
          aria-valuenow={index < 0 ? undefined : index}
          aria-valuetext={label}
          aria-disabled={props.disabled || undefined}
          // Focus lands on the level after a model pick.
          data-effort-level
          data-effort-row
          onKeyDown={onKeyDown}
        >
          {speed && atStart ? <SpeedEffect speed={speed} compact /> : null}
        </SteppedSliderThumb>
      </SteppedSliderTrack>
    </div>
  );
}
