/**
 * [INPUT]: Timeline turns and daily markers, minimap layout, scroll node, and shared popovers.
 * [OUTPUT]: TimelineMinimap, the thread directory with daily summaries and jump controls.
 * [POS]: Presents the MessagesTimeline minimap without owning scroll position.
 * [PROTOCOL]: Update this header when making changes.
 */
// bottega: Format single-turn preview timestamps inside Bottega's minimap preview card.
import type {
  InlineQuestionAnchorSummary,
  InlineQuestionId,
  InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { TimelineMinimapPreview } from "~/bottega/TimelineMinimapPreview";
// bottega: Single-column minimap inline-question clustering, viewing lock, and fixed 11x10 speech bubbles.
import {
  InlineQuestionClusterHitTarget,
  InlineQuestionMinimapBubbleIcon,
} from "~/bottega/inlineQuestions/InlineQuestionClusterPopover";
import {
  buildMinimapMarkerInlineQuestionStates,
  buildUnloadedInlineQuestionMarkerState,
  computeMinimapInlineQuestionLayout,
  type MinimapClusterLock,
  shouldShowTimelineMinimapWithInlineQuestions,
} from "~/bottega/inlineQuestions/inlineQuestionMinimap.logic";
import {
  resolveTimelineMinimapPreview,
  type TimelineMinimapItem,
  type TimelineMinimapMarker,
} from "./timelineMinimapItems";
import {
  useEffect,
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
} from "./MessagesTimeline.logic";
import { Popover, PopoverClose, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
// bottega: Observe painted minimap rail height via Bottega's synchronous resize observer helper.
import { observeResize } from "~/lib/observeResize";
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

export interface TimelineMinimapInlineQuestionsInput {
  readonly turns: ReadonlyArray<InlineQuestionTurnSummary>;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
  readonly activeQuestionId: InlineQuestionId | null;
  readonly onOpenQuestion: (
    question: InlineQuestionAnchorSummary,
    turnItem: TimelineMinimapItem | null,
  ) => void;
}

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
  // bottega: Single-column inline-question summaries and cluster popover wiring.
  inlineQuestions,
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
  // bottega: Optional inline-question state for single-column minimap badges & clustering.
  inlineQuestions?: TimelineMinimapInlineQuestionsInput | undefined;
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
  // bottega: Track rendered rail height and viewing-period cluster lock for inline-question bubbles.
  const paintedRailRef = useRef<HTMLDivElement>(null);
  const [measuredRailHeightPx, setMeasuredRailHeightPx] = useState<number | null>(null);
  const [hoveredIqClusterKey, setHoveredIqClusterKey] = useState<string | null>(null);
  const [iqClusterLock, setIqClusterLock] = useState<MinimapClusterLock | null>(null);
  // bottega: Hold a viewing lock while a single-question overlay opened from this minimap is pending or active (F15).
  const [iqActiveOverlayLock, setIqActiveOverlayLock] = useState<{
    readonly questionId: InlineQuestionId;
    readonly lock: MinimapClusterLock;
    readonly activated: boolean;
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rendered minimap rail pixel height for 14 px vertical collision clustering
  useEffect(() => {
    const rail = paintedRailRef.current;
    if (!rail) return;
    const updateHeight = () => {
      const next = rail.getBoundingClientRect().height;
      setMeasuredRailHeightPx((prev) => (prev === next ? prev : next));
    };
    updateHeight();
    return observeResize(rail, updateHeight);
  }, []);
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

  // bottega: Single-turn exception and fixed-point vertical clustering for inline questions.
  const iqTurns = inlineQuestions?.turns ?? [];
  const iqQuestions = inlineQuestions?.questions ?? [];
  const hasAnyInlineQuestions = iqQuestions.length > 0 || iqTurns.some((t) => t.totalCount > 0);
  const effectiveRailHeightPx =
    measuredRailHeightPx !== null && measuredRailHeightPx > 0
      ? measuredRailHeightPx
      : Math.max(0, (markers.length - 1) * 8);
  const iqMarkerStates = hasAnyInlineQuestions
    ? buildMinimapMarkerInlineQuestionStates({
        items,
        markers,
        turns: iqTurns,
        questions: iqQuestions,
        railHeightPx: effectiveRailHeightPx,
      })
    : [];
  const activeQuestionId = inlineQuestions?.activeQuestionId ?? null;
  // bottega: Track pending rAF activation separately from closing so the viewing lock survives
  // the animation frame before the overlay mounts, yet clears immediately once closed (F15).
  if (iqActiveOverlayLock !== null) {
    if (!iqActiveOverlayLock.activated && activeQuestionId === iqActiveOverlayLock.questionId) {
      setIqActiveOverlayLock({ ...iqActiveOverlayLock, activated: true });
    } else if (
      (iqActiveOverlayLock.activated && activeQuestionId !== iqActiveOverlayLock.questionId) ||
      (!iqActiveOverlayLock.activated &&
        activeQuestionId !== null &&
        activeQuestionId !== iqActiveOverlayLock.questionId)
    ) {
      setIqActiveOverlayLock(null);
    }
  }
  const effectiveIqClusterLock =
    iqClusterLock ??
    (iqActiveOverlayLock !== null &&
    (!iqActiveOverlayLock.activated || activeQuestionId === iqActiveOverlayLock.questionId)
      ? iqActiveOverlayLock.lock
      : null);
  const iqUnloadedMarkerState = hasAnyInlineQuestions
    ? buildUnloadedInlineQuestionMarkerState({
        items,
        markerStates: iqMarkerStates,
        turns: iqTurns,
        questions: iqQuestions,
      })
    : null;
  const iqLayout = hasAnyInlineQuestions
    ? computeMinimapInlineQuestionLayout({
        markerStates: iqMarkerStates,
        unloadedMarkerState: iqUnloadedMarkerState,
        lock: effectiveIqClusterLock,
      })
    : null;

  if (!shouldShowTimelineMinimapWithInlineQuestions(items.length, hasAnyInlineQuestions)) {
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
                      inlineQuestionTurns={iqTurns}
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
          {/* bottega: Clickable top-of-rail read target for unloaded earlier turns so read questions stay reachable via onLoadEarlier (F14). */}
          {iqLayout?.unloadedReadMarker &&
          inlineQuestions &&
          iqLayout.unloadedReadMarker.questions[0] ? (
            <button
              type="button"
              data-testid="minimap-iq-unloaded-read"
              aria-label={gt`Inline questions`}
              className="pointer-events-auto absolute -top-2 left-0 z-20 h-3 -translate-y-1/2 cursor-pointer rounded-sm bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              style={{ width: `${Math.max(hitStripWidth, 24)}px` }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                const target = iqLayout.unloadedReadMarker?.questions[0];
                if (target) inlineQuestions.onOpenQuestion(target, null);
              }}
            />
          ) : null}
          {/* bottega: Clamped 14 px non-overlapping hit targets for clustered unread inline-question bubbles. */}
          {iqLayout && inlineQuestions
            ? iqLayout.bubbles.map((bubble) => (
                <InlineQuestionClusterHitTarget
                  key={bubble.key}
                  bubble={bubble}
                  items={items}
                  hitStripWidth={hitStripWidth}
                  onSelectTurn={onSelect}
                  onOpenQuestion={(question, turnItem) => {
                    setIqActiveOverlayLock({
                      questionId: question.id,
                      lock: {
                        clusterKey: bubble.key,
                        lockedCenterY: bubble.centerY,
                        memberMarkerIds: bubble.memberMarkerIds,
                      },
                      activated: activeQuestionId === question.id,
                    });
                    inlineQuestions.onOpenQuestion(question, turnItem);
                  }}
                  onHoverChange={setHoveredIqClusterKey}
                  onLockChange={setIqClusterLock}
                />
              ))
            : null}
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
          ref={paintedRailRef}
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
            // bottega: Style read inline-question turns with a blue dash and hide ticks covered by clustered unread bubbles without shifting coordinates.
            const iqStatus = iqLayout?.markerStates[index]?.status ?? "none";
            const coveredByIqBubble = iqLayout?.bubbleMarkerIndices.has(index) === true;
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
                    iqStatus === "read"
                      ? activeDistance === 0
                        ? "bg-info"
                        : "bg-info/70"
                      : activeDistance === 0
                        ? "bg-muted-foreground/60"
                        : "bg-muted-foreground/25",
                    coveredByIqBubble && "opacity-0",
                    activeDistance === 0
                      ? "scale-x-100"
                      : activeDistance === 1
                        ? "scale-x-[0.667]"
                        : activeDistance === 2
                          ? "scale-x-[0.417]"
                          : "scale-x-[0.333]",
                  )}
                  data-in-view="false"
                  data-iq-status={iqStatus}
                  data-minimap-strip
                  ref={(node) => {
                    if (node) stripMap.set(marker.id, node);
                    else stripMap.delete(marker.id);
                  }}
                />
              </span>
            );
          })}
          {/* bottega: Top-of-rail blue read dash for unloaded earlier turns containing only read inline questions (F14). */}
          {iqLayout?.unloadedReadMarker ? (
            <span
              aria-hidden="true"
              data-testid="minimap-iq-unloaded-read-icon"
              className="pointer-events-none absolute -top-2 left-0 h-0.5 w-6 -translate-y-1/2 rounded-full bg-info/70"
            />
          ) : null}
          {/* bottega: Fixed 11x10 px blue speech bubbles painted on the single-column minimap rail. */}
          {iqLayout
            ? iqLayout.bubbles.map((bubble) => (
                <InlineQuestionMinimapBubbleIcon
                  key={bubble.key}
                  bubble={bubble}
                  hovered={hoveredIqClusterKey === bubble.key}
                />
              ))
            : null}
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
  inlineQuestionTurns,
  onSelect,
}: {
  date: string;
  marker: TimelineMinimapMarker;
  items: ReadonlyArray<TimelineMinimapItem>;
  inlineQuestionTurns?: ReadonlyArray<InlineQuestionTurnSummary> | undefined;
  onSelect: (item: TimelineMinimapItem) => void;
}) {
  const gt = useGT();
  const timeFormat = new Intl.DateTimeFormat(useLocale(), { timeStyle: "short" });
  const count = marker.turnIndices.length;
  const first = Date.parse(items[marker.turnIndices[0]!]!.createdAt);
  const last = Date.parse(items[marker.turnIndices[count - 1]!]!.createdAt);
  const range = timeFormat.formatRange(first, last);
  const turnsByMessageId = new Map(
    (inlineQuestionTurns ?? []).map((summary) => [summary.messageId, summary]),
  );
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
          let turnUnread = 0;
          let turnCompleted = 0;
          for (const msgId of turn.assistantMessageIds ?? []) {
            const summary = turnsByMessageId.get(msgId);
            if (summary) {
              turnUnread += summary.unreadCount;
              turnCompleted += summary.completedCount;
            }
          }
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
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {resolveTimelineMinimapPreview(turn)?.userText ?? <T>User message</T>}
                </span>
                {turnUnread > 0 ? (
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 self-center rounded-full bg-info"
                  />
                ) : turnCompleted > 0 ? (
                  <span
                    aria-hidden="true"
                    className="h-0.5 w-2 shrink-0 self-center rounded-full bg-info/70"
                  />
                ) : null}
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
