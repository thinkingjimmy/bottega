/**
 * [INPUT]: Timeline turns and daily markers, minimap layout, scroll node, and shared popovers.
 * [OUTPUT]: TimelineMinimap, the thread directory with daily summaries and jump controls.
 * [POS]: Presents the MessagesTimeline minimap without owning scroll position.
 * [PROTOCOL]: Update this header when making changes.
 */
// bottega: Format single-turn preview timestamps inside Bottega's minimap preview card.
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { TimelineMinimapPreview } from "~/bottega/TimelineMinimapPreview";
import {
  resolveTimelineMinimapPreview,
  type TimelineMinimapItem,
  type TimelineMinimapMarker,
} from "./timelineMinimapItems";
import {
  useImperativeHandle,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { T, useGT, useLocale, plural, part } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Button } from "../ui/button";
import {
  resolveTimelineMinimapHeightStyle,
  resolveTimelineMinimapNavigationInteractive,
  resolveTimelineMinimapTopPercent,
  TIMELINE_MINIMAP_MIN_ITEMS,
} from "./MessagesTimeline.logic";
import { Popover, PopoverClose, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";

// A release outside the window can skip `mouseup`, so the next button-free
// `mousemove` also counts.
function onMouseButtonsReleased(target: HTMLElement, onRelease: () => void): () => void {
  const view = target.ownerDocument.defaultView ?? window;
  const check = (event: globalThis.MouseEvent) => {
    if (event.buttons !== 0) return;
    stop();
    onRelease();
  };
  const stop = () => {
    view.removeEventListener("mouseup", check);
    view.removeEventListener("mousemove", check);
  };
  view.addEventListener("mouseup", check);
  view.addEventListener("mousemove", check);
  return stop;
}

type MinimapControl = "rail" | "previous" | "next";

export function TimelineMinimap({
  ref,
  scrollNode,
  hasPersistentGutter,
  hitStrip: { left: hitStripLeft, width: hitStripWidth },
  items,
  markers,
  stripMap,
  // bottega: Pass user timestamp format to Bottega's single-turn minimap preview.
  timestampFormat,
  onSelect,
}: {
  scrollNode: HTMLElement;
  hasPersistentGutter: boolean;
  hitStrip: { left: number; width: number };
  ref: Ref<{
    setCurrentIndex(index: number | null): void;
    setAtEnd(atEnd: boolean): void;
    step(direction: "previous" | "next"): boolean;
  }>;
  items: ReadonlyArray<TimelineMinimapItem>;
  markers: ReadonlyArray<TimelineMinimapMarker>;
  stripMap: Map<string, HTMLSpanElement>;
  // bottega: Pass user timestamp format to Bottega's single-turn minimap preview.
  timestampFormat: TimestampFormat;
  onSelect: (item: TimelineMinimapItem) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  // Owned here, not by the timeline, so scroll and streaming re-render only the minimap.
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(false);

  const pressedOnStripRef = useRef(false);
  const [passThrough, setPassThrough] = useState(false);
  // The painted layer is not a descendant of the hit targets, so CSS :hover and :focus can't reach it.
  const [hoveredControl, setHoveredControl] = useState<MinimapControl | null>(null);
  const [focus, setFocus] = useState<{ control: MinimapControl; visible: boolean } | null>(null);
  const trackControl = (control: MinimapControl) => {
    const updateFocus = (event: SyntheticEvent<HTMLElement>) =>
      setFocus({
        control,
        visible: event.currentTarget.matches(":focus-visible, :has(:focus-visible)"),
      });
    return {
      onMouseEnter: () => setHoveredControl(control),
      onMouseLeave: () => setHoveredControl(null),
      onFocus: updateFocus,
      // A key press makes a mouse-focused control :focus-visible without another focus event.
      onKeyDown: updateFocus,
      onBlur: () => setFocus(null),
    };
  };

  // bottega: Markers compress the rail while the navigation buttons still step through turns.
  const activeIndex = markers.findIndex((marker) => marker.id === (hoveredId ?? focusedId));
  const activeMarker = markers[activeIndex];
  const activeItem = resolveTimelineMinimapPreview(
    activeMarker?.day === null ? (items[activeMarker.turnIndices[0]!] ?? null) : null,
  );
  const navigationInteractive =
    resolveTimelineMinimapNavigationInteractive(hitStripWidth) && !passThrough;
  const resolvedCurrentIndex =
    currentIndex !== null && currentIndex >= 0 && currentIndex < items.length ? currentIndex : null;
  const previousItem =
    resolvedCurrentIndex === null ? null : (items[resolvedCurrentIndex - 1] ?? null);
  const nextItem =
    resolvedCurrentIndex === null || atEnd ? null : (items[resolvedCurrentIndex + 1] ?? null);
  // A focused button that becomes disabled loses focus without a blur event.
  if (
    (focus?.control === "previous" && previousItem === null) ||
    (focus?.control === "next" && nextItem === null)
  ) {
    setFocus(null);
  }
  useImperativeHandle(ref, () => ({
    setCurrentIndex,
    setAtEnd,
    step: (direction) => {
      const item = direction === "previous" ? previousItem : nextItem;
      if (item) onSelect(item);
      return item !== null;
    },
  }));
  const currentMarkerIndex =
    resolvedCurrentIndex === null
      ? 0
      : Math.max(
          0,
          markers.findIndex((marker) => marker.turnIndices.includes(resolvedCurrentIndex)),
        );
  const focusIndex =
    focusedId === null
      ? currentMarkerIndex
      : markers.findIndex((marker) => marker.id === focusedId);
  const slotHeight = markers.length > 1 ? `${100 / (markers.length - 1)}%` : "8px";
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full" });

  if (items.length < TIMELINE_MINIMAP_MIN_ITEMS) {
    return null;
  }

  const railControl = trackControl("rail");
  const hitArea = (
    <div
      className={cn(
        "pointer-events-none absolute bottom-0 h-[calc(100cqh+var(--chat-header-height,0px))] w-18",
        // Align to the viewport edge even when the scroller's lane insets differ.
        "left-[calc(50%-50cqw+(var(--chat-lane-inset-end,0px)-var(--chat-lane-inset-start,0px))/2)]",
        !hasPersistentGutter && "hidden [@media(pointer:fine)]:block",
      )}
      data-testid="timeline-minimap"
      data-persistent-gutter={hasPersistentGutter ? "true" : "false"}
    >
      <div className="relative h-full w-full select-none">
        <div
          className={cn(
            "absolute top-1/2 -translate-y-1/2",
            hitStripWidth > 0 && !passThrough ? "pointer-events-auto" : "pointer-events-none",
          )}
          // Capture so Escape dismisses the preview before embedded side-chat bubble listeners.
          onKeyDownCapture={(event) => {
            if (event.key !== "Escape" || activeItem === null || event.defaultPrevented) return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            event.stopPropagation();
            setFocusedId(null);
            setHoveredId(null);
          }}
          onKeyDown={(event) => {
            if (!(event.target instanceof HTMLButtonElement)) return;
            const index = Number(event.target.dataset.minimapIndex);
            if (!Number.isInteger(index)) return;

            let nextIndex = index;
            if (event.key === "ArrowDown") nextIndex = Math.min(markers.length - 1, index + 1);
            else if (event.key === "ArrowUp") nextIndex = Math.max(0, index - 1);
            else if (event.key === "Home") nextIndex = 0;
            else if (event.key === "End") nextIndex = markers.length - 1;
            else return;
            event.preventDefault();
            setHoveredId(null);
            event.currentTarget
              .querySelector<HTMLButtonElement>(`[data-minimap-index="${nextIndex}"]`)
              ?.focus();
          }}
          onMouseDown={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return;
            if (pressedOnStripRef.current) return;
            pressedOnStripRef.current = true;
            onMouseButtonsReleased(event.currentTarget, () => {
              pressedOnStripRef.current = false;
            });
          }}
          onMouseMove={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return;
            if (event.buttons === 0 || pressedOnStripRef.current || passThrough) return;
            setPassThrough(true);
            onMouseButtonsReleased(event.currentTarget, () => setPassThrough(false));
          }}
          style={{
            height: resolveTimelineMinimapHeightStyle(markers.length),
            left: hitStripLeft,
            width: hitStripWidth,
          }}
        >
          <TimelineMinimapNavigationButton
            direction="previous"
            disabled={previousItem === null}
            controlProps={trackControl("previous")}
            interactive={navigationInteractive}
            onClick={() => {
              if (previousItem) onSelect(previousItem);
            }}
          />
          {markers.map((marker, index) => {
            const turn = items[marker.turnIndices[0]!]!;
            const markerClassName =
              "absolute left-0 w-full -translate-y-1/2 cursor-pointer rounded-sm bg-transparent focus-visible:outline-none";
            const markerProps = {
              "data-minimap-index": index,
              onBlur: () => {
                railControl.onBlur();
                setFocusedId(null);
              },
              onFocus: (event: SyntheticEvent<HTMLElement>) => {
                railControl.onFocus(event);
                setFocusedId(marker.id);
              },
              onKeyDown: railControl.onKeyDown,
              onMouseEnter: () => {
                railControl.onMouseEnter();
                setHoveredId(marker.id);
              },
              onMouseLeave: () => {
                railControl.onMouseLeave();
                setHoveredId(null);
              },
              style: {
                top: `${resolveTimelineMinimapTopPercent(index, markers.length)}%`,
                height: slotHeight,
              },
              tabIndex:
                hitStripWidth > 0 && index === (focusIndex < 0 ? currentMarkerIndex : focusIndex)
                  ? 0
                  : -1,
            };

            if (marker.day !== null) {
              const date = dayFormat.format(marker.day);
              return (
                <Popover key={marker.id}>
                  <PopoverTrigger
                    {...markerProps}
                    aria-label={date}
                    closeDelay={100}
                    data-minimap-day
                    delay={120}
                    openOnHover
                    render={<button className={markerClassName} />}
                  />
                  <PopoverPopup
                    align="start"
                    padding="compact"
                    side="right"
                    sideOffset={8}
                    // bottega: Match the dark island surface used by single-turn minimap previews.
                    variant="island"
                    width="md"
                  >
                    <TimelineMinimapDay
                      date={date}
                      marker={marker}
                      items={items}
                      onSelect={onSelect}
                    />
                  </PopoverPopup>
                </Popover>
              );
            }

            return (
              <button
                {...markerProps}
                className={markerClassName}
                aria-label={gt`Jump to message: ${{
                  text:
                    activeIndex === index
                      ? (activeItem?.userText ?? gt`User message`)
                      : turn.userText?.slice(0, 120).trim() || gt`User message`,
                }}`}
                key={marker.id}
                onClick={() => onSelect(turn)}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
              />
            );
          })}
          <TimelineMinimapNavigationButton
            direction="next"
            disabled={nextItem === null}
            controlProps={trackControl("next")}
            interactive={navigationInteractive}
            onClick={() => {
              if (nextItem) onSelect(nextItem);
            }}
          />
        </div>
      </div>
    </div>
  );
  return (
    <>
      {createPortal(
        <div
          data-timeline-minimap-portal
          className="pointer-events-none visible sticky bottom-0 z-40 h-0"
        >
          {hitArea}
        </div>,
        scrollNode,
      )}
      {/* Everything visible is painted outside the scroller, or macOS scroll bounce drags it with the messages. */}
      <div
        className={cn(
          "pointer-events-none absolute bottom-0 left-0 top-[calc(-1*var(--chat-header-height,0px))] z-40 select-none",
          !hasPersistentGutter &&
            "hidden transition-opacity duration-150 [@media(pointer:fine)]:block",
          !hasPersistentGutter && hoveredControl === null && focus === null && "opacity-0",
        )}
      >
        <div
          className="absolute top-1/2 -translate-y-1/2"
          style={{
            height: resolveTimelineMinimapHeightStyle(markers.length),
            left: hitStripLeft,
          }}
        >
          {(["previous", "next"] as const).map((direction) => (
            <TimelineMinimapNavigationIcon
              key={direction}
              direction={direction}
              disabled={(direction === "previous" ? previousItem : nextItem) === null}
              hovered={hoveredControl === direction}
              focused={focus?.control === direction}
              focusVisible={focus?.control === direction && focus.visible}
            />
          ))}
          {markers.map((marker, index) => {
            const top = `${resolveTimelineMinimapTopPercent(index, markers.length)}%`;
            const activeDistance = activeIndex < 0 ? null : Math.abs(index - activeIndex);
            const markerFocused =
              focus?.control === "rail" && focus.visible && focusedId === marker.id;
            return (
              <span
                key={marker.id}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute left-0 -translate-y-1/2 rounded-sm",
                  markerFocused && "ring-2 ring-inset ring-ring/70",
                )}
                style={{
                  top,
                  height: slotHeight,
                  width: hitStripWidth,
                }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute top-1/2 left-0 h-0.5 w-6 origin-left -translate-y-1/2 rounded-full transition-transform duration-150 after:absolute after:inset-0 after:rounded-full after:bg-foreground/55 after:opacity-0 after:transition-opacity after:duration-150 data-[in-view=true]:after:opacity-100",
                    activeDistance === 0 ? "bg-muted-foreground/60" : "bg-muted-foreground/25",
                    activeDistance === 0
                      ? "scale-x-100"
                      : activeDistance === 1
                        ? "scale-x-[0.667]"
                        : activeDistance === 2
                          ? "scale-x-[0.417]"
                          : "scale-x-[0.333]",
                  )}
                  data-in-view="false"
                  data-minimap-strip
                  ref={(node) => {
                    if (node) stripMap.set(marker.id, node);
                    else stripMap.delete(marker.id);
                  }}
                />
              </span>
            );
          })}
          {activeItem ? (
            // bottega: Dark island card showing only the turn's timestamp and user message.
            <TimelineMinimapPreview
              item={activeItem}
              timestampFormat={timestampFormat}
              topPercent={resolveTimelineMinimapTopPercent(activeIndex, markers.length)}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

// bottega: Only the open day's card formats times and parses message previews.
function TimelineMinimapDay({
  date,
  marker,
  items,
  onSelect,
}: {
  date: string;
  marker: TimelineMinimapMarker;
  items: ReadonlyArray<TimelineMinimapItem>;
  onSelect: (item: TimelineMinimapItem) => void;
}) {
  const gt = useGT();
  const timeFormat = new Intl.DateTimeFormat(useLocale(), { timeStyle: "short" });
  const count = marker.turnIndices.length;
  const first = Date.parse(items[marker.turnIndices[0]!]!.createdAt);
  const last = Date.parse(items[marker.turnIndices[count - 1]!]!.createdAt);
  const range = timeFormat.formatRange(first, last);
  return (
    <>
      <div className="mx-2 mt-1 mb-2 space-y-1">
        <PopoverTitle>{date}</PopoverTitle>
        <p className="text-xs text-muted-foreground tabular-nums">
          {gt`${{ range }} · ${plural({ count }, { one: part`${{ count }} turn`, other: part`${{ count }} turns` })}`}
        </p>
      </div>
      <ul className="max-h-[min(20rem,50vh)] overflow-y-auto overscroll-contain">
        {marker.turnIndices.map((index) => {
          const turn = items[index]!;
          return (
            <li key={turn.id}>
              <PopoverClose
                onClick={() => onSelect(turn)}
                render={
                  <button
                    className="flex w-full cursor-pointer items-baseline gap-3 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                    type="button"
                  />
                }
              >
                <time
                  className="shrink-0 text-xs text-muted-foreground tabular-nums"
                  dateTime={turn.createdAt}
                >
                  {timeFormat.format(Date.parse(turn.createdAt))}
                </time>
                <span dir="auto" className="min-w-0 truncate">
                  {resolveTimelineMinimapPreview(turn)?.userText ?? <T>User message</T>}
                </span>
              </PopoverClose>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const NAVIGATION_PLACEMENT = {
  previous: "absolute left-1 z-10 inline-flex -translate-x-1/2 bottom-[calc(100%+6px)]",
  next: "absolute left-1 z-10 inline-flex -translate-x-1/2 top-[calc(100%+6px)]",
};

/** The invisible hit target; `TimelineMinimapNavigationIcon` paints it. */
function TimelineMinimapNavigationButton({
  direction,
  disabled,
  interactive,
  controlProps,
  onClick,
}: {
  direction: "previous" | "next";
  disabled: boolean;
  interactive: boolean;
  controlProps: ComponentProps<"span">;
  onClick: () => void;
}) {
  const gt = useGT();
  const previous = direction === "previous";
  const label = previous ? gt`Previous turn` : gt`Next turn`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            {...controlProps}
            className={cn(
              NAVIGATION_PLACEMENT[direction],
              "opacity-0",
              interactive ? "pointer-events-auto" : "pointer-events-none",
            )}
          />
        }
      >
        <Button
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          size="icon-micro"
          type="button"
          variant="ghost-muted"
        />
      </TooltipTrigger>
      <TooltipPopup side={previous ? "top" : "bottom"}>{label}</TooltipPopup>
    </Tooltip>
  );
}

function TimelineMinimapNavigationIcon({
  direction,
  disabled,
  hovered,
  focused,
  focusVisible,
}: {
  direction: "previous" | "next";
  disabled: boolean;
  hovered: boolean;
  focused: boolean;
  focusVisible: boolean;
}) {
  const Icon = direction === "previous" ? ChevronUpIcon : ChevronDownIcon;
  return (
    <span
      aria-hidden="true"
      className={cn(
        NAVIGATION_PLACEMENT[direction],
        "rounded-sm transition-opacity duration-150",
        focusVisible && "ring-2 ring-inset ring-ring",
        hovered || focused ? "opacity-100" : "opacity-0",
      )}
      data-minimap-navigation-icon={direction}
    >
      <Button
        aria-disabled={disabled}
        data-pressed={hovered && !disabled ? "" : undefined}
        render={<span />}
        size="icon-micro"
        variant="ghost-muted"
      >
        <Icon className="size-4 text-foreground/90" />
      </Button>
    </span>
  );
}
