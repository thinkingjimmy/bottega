/**
 * [INPUT]: The number of stops, the displayed stop, and pointer coordinates on the track.
 * [OUTPUT]: SteppedSliderTrack, SteppedSliderThumb, and helpers to position and hit-test stops.
 * [POS]: Shared track and thumb for the composer permission and reasoning controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "~/lib/utils";

export function sliderStopOffset(index: number, count: number) {
  const fraction = count > 1 ? index / (count - 1) : 1;
  return `calc((100% - var(--slider-thumb-size)) * ${fraction})`;
}

export function sliderStopAt(track: HTMLElement, clientX: number, count: number) {
  const { left, width, height } = track.getBoundingClientRect();
  const fraction = (clientX - left - height / 2) / Math.max(1, width - height);
  return Math.round(Math.min(1, Math.max(0, fraction)) * Math.max(0, count - 1));
}

export function SteppedSliderTrack({
  index,
  count,
  fill,
  className,
  style,
  children,
  ...props
}: ComponentProps<"div"> & { index: number; count: number; fill?: ReactNode }) {
  return (
    <div
      {...props}
      className={cn(
        "relative h-(--slider-thumb-size) shrink-0 touch-none select-none rounded-full bg-input/60 [--slider-thumb-size:2rem] dark:bg-input/40",
        className,
      )}
      style={
        {
          ...style,
          "--slider-thumb-left": sliderStopOffset(Math.max(0, index), count),
        } as CSSProperties
      }
    >
      {index >= 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[calc(var(--slider-thumb-left)+var(--slider-thumb-size))] overflow-hidden rounded-full bg-primary transition-[width] duration-200 ease-out motion-reduce:transition-none"
        >
          {fill}
        </span>
      )}
      {children}
    </div>
  );
}

export function SteppedSliderThumb({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={cn(
        "absolute top-0 left-(--slider-thumb-left) grid size-(--slider-thumb-size) place-items-center rounded-full bg-white shadow-sm ring-1 ring-black/10 outline-none transition-[left] duration-200 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
        className,
      )}
    />
  );
}
