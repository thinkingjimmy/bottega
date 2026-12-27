/**
 * [INPUT]: Clustered `MinimapInlineQuestionBubble` entries from `inlineQuestionMinimap.logic.ts`, `TimelineMinimapItem` array, and navigation/open callbacks.
 * [OUTPUT]: Fixed `11×10 px` blue speech bubble painted icon (`InlineQuestionMinimapBubbleIcon`), clamped `14 px` interactive hitbox trigger with hover/click cluster popover (`InlineQuestionClusterPopover`) preserving both unread and read items while viewing is locked.
 * [POS]: Bottega single-column minimap visual & interactive overlay layered over `TimelineMinimap.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { InlineQuestionAnchorSummary } from "@t3tools/contracts/bottega";
import { part, plural, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";

import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  resolveTimelineMinimapPreview,
  type TimelineMinimapItem,
} from "~/components/chat/timelineMinimapItems";
import { cn } from "~/lib/utils";

import {
  IQ_BUBBLE_HEIGHT,
  IQ_BUBBLE_WIDTH,
  type MinimapClusterLock,
  type MinimapInlineQuestionBubble,
} from "./inlineQuestionMinimap.logic";

/**
 * Fixed `11×10 px` blue speech bubble with a `2.2 px` background stroke so it stays crisp and
 * clearly recognizable beside neutral 2 px minimap ticks at every density.
 */
export function InlineQuestionMinimapBubbleIcon({
  bubble,
  hovered,
}: {
  readonly bubble: MinimapInlineQuestionBubble;
  readonly hovered?: boolean | undefined;
}) {
  return (
    <span
      aria-hidden="true"
      data-testid="minimap-iq-bubble-icon"
      data-cluster-key={bubble.key}
      data-center-y={bubble.centerY.toFixed(2)}
      style={{
        top: `${bubble.centerY}px`,
        width: `${IQ_BUBBLE_WIDTH}px`,
        height: `${IQ_BUBBLE_HEIGHT}px`,
      }}
      className={cn(
        "pointer-events-none absolute left-0 -translate-y-1/2 flex items-center justify-center transition-transform duration-150",
        hovered && "scale-110",
      )}
    >
      <svg
        width={IQ_BUBBLE_WIDTH}
        height={IQ_BUBBLE_HEIGHT}
        viewBox="0 0 11 10"
        fill="none"
        className="overflow-visible"
      >
        <path
          d="M2.2 0.75H8.8C9.6 0.75 10.25 1.4 10.25 2.2V6.1C10.25 6.9 9.6 7.55 8.8 7.55H5.2L2.8 9.35V7.55H2.2C1.4 7.55 0.75 6.9 0.75 6.1V2.2C0.75 1.4 1.4 0.75 2.2 0.75Z"
          className="fill-info stroke-background"
          strokeWidth="2.2"
          strokeLinejoin="round"
          paintOrder="stroke fill"
        />
      </svg>
    </span>
  );
}

export function InlineQuestionClusterHitTarget({
  bubble,
  items,
  hitStripWidth,
  onSelectTurn,
  onOpenQuestion,
  onHoverChange,
  onLockChange,
}: {
  readonly bubble: MinimapInlineQuestionBubble;
  readonly items: ReadonlyArray<TimelineMinimapItem>;
  readonly hitStripWidth: number;
  readonly onSelectTurn: (item: TimelineMinimapItem) => void;
  readonly onOpenQuestion: (
    question: InlineQuestionAnchorSummary,
    turnItem: TimelineMinimapItem | null,
  ) => void;
  readonly onHoverChange: (clusterKey: string | null) => void;
  readonly onLockChange: (lock: MinimapClusterLock | null) => void;
}) {
  const gt = useGT();
  const popoverOpenRef = useRef(false);
  const releaseLockOnUnmount = useEffectEvent(() => {
    if (popoverOpenRef.current) {
      popoverOpenRef.current = false;
      onLockChange(null);
    }
  });

  // F15: Release viewing lock cleanly if the cluster popover unmounts while open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases cluster viewing lock on unmount
  useEffect(() => {
    return () => releaseLockOnUnmount();
  }, []);

  const hitboxHeight = Math.max(1, bubble.hitBottom - bubble.hitTop);
  const unreadCount = bubble.unreadCount;
  const totalCount = bubble.totalCount;
  const isMultiTurnOrMultiQuestion = bubble.turnIndices.length > 1 || bubble.questions.length > 1;

  const lockPayload: MinimapClusterLock = {
    clusterKey: bubble.key,
    lockedCenterY: bubble.centerY,
    memberMarkerIds: bubble.memberMarkerIds,
  };

  const label =
    unreadCount > 0
      ? gt`${plural({ count: unreadCount }, { one: part`${{ count: unreadCount }} unread inline question`, other: part`${{ count: unreadCount }} unread inline questions` })}`
      : gt`${plural({ count: totalCount }, { one: part`${{ count: totalCount }} inline question`, other: part`${{ count: totalCount }} inline questions` })}`;

  const firstQuestion =
    bubble.questions.find((q) => q.unreadCount > 0) ?? bubble.questions[0] ?? null;
  const firstTurnItem =
    bubble.turnIndices[0] !== undefined ? (items[bubble.turnIndices[0]] ?? null) : null;

  const buttonStyle = {
    top: `${bubble.hitTop}px`,
    height: `${hitboxHeight}px`,
    width: `${Math.max(hitStripWidth, IQ_BUBBLE_WIDTH + 6)}px`,
  };

  const buttonClassName =
    "pointer-events-auto absolute left-0 z-20 cursor-pointer rounded-sm bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

  if (!isMultiTurnOrMultiQuestion && firstQuestion !== null) {
    return (
      <button
        type="button"
        aria-label={label}
        data-testid="minimap-iq-bubble-hit"
        data-cluster-key={bubble.key}
        data-hit-top={bubble.hitTop.toFixed(2)}
        data-hit-bottom={bubble.hitBottom.toFixed(2)}
        style={buttonStyle}
        className={buttonClassName}
        onMouseEnter={() => onHoverChange(bubble.key)}
        onMouseLeave={() => onHoverChange(null)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          onOpenQuestion(firstQuestion, firstTurnItem);
        }}
      />
    );
  }

  return (
    <Popover
      onOpenChange={(open) => {
        popoverOpenRef.current = open;
        if (open) {
          onLockChange(lockPayload);
        } else {
          onLockChange(null);
        }
      }}
    >
      <PopoverTrigger
        aria-label={label}
        closeDelay={120}
        delay={100}
        openOnHover
        render={
          <button
            type="button"
            data-testid="minimap-iq-bubble-hit"
            data-cluster-key={bubble.key}
            data-hit-top={bubble.hitTop.toFixed(2)}
            data-hit-bottom={bubble.hitBottom.toFixed(2)}
            style={buttonStyle}
            className={buttonClassName}
            onMouseEnter={() => {
              onHoverChange(bubble.key);
            }}
            onMouseLeave={() => onHoverChange(null)}
            onMouseDown={(event) => event.preventDefault()}
          />
        }
      />
      <PopoverPopup
        align="start"
        padding="compact"
        side="right"
        sideOffset={10}
        variant="island"
        width="md"
        data-testid="minimap-iq-cluster-popover"
      >
        <div className="mx-2 mt-1 mb-2 flex items-baseline justify-between gap-2">
          <PopoverTitle>{gt`Inline questions`}</PopoverTitle>
          <span className="text-2xs text-muted-foreground tabular-nums">
            {unreadCount > 0
              ? gt`${{ unreadCount }} unread · ${{ totalCount }} total`
              : gt`${{ totalCount }} read`}
          </span>
        </div>
        <ul className="max-h-72 overflow-y-auto overscroll-contain">
          {bubble.questions.length > 0
            ? bubble.questions.map((question) => {
                const isUnread = question.unreadCount > 0;
                // F14: Only bind a loaded turn item when it actually owns this question; unloaded
                // earlier questions pass `null` so the navigation helper invokes `onLoadEarlier`.
                const turnItem =
                  bubble.turnIndices
                    .map((ti) => items[ti])
                    .find(
                      (item) =>
                        item !== undefined &&
                        (item.assistantMessageIds?.includes(question.messageId) === true ||
                          (item.runOrdinal !== undefined &&
                            item.runOrdinal === question.turnOrdinal)),
                    ) ?? null;
                return (
                  <li key={question.id}>
                    <PopoverClose
                      onClick={() => onOpenQuestion(question, turnItem)}
                      render={
                        <button
                          type="button"
                          data-testid="minimap-iq-cluster-item"
                          data-unread={isUnread ? "true" : "false"}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                      }
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isUnread ? "bg-info" : "bg-muted-foreground/40",
                        )}
                      />
                      <span dir="auto" className="min-w-0 flex-1 truncate text-popover-foreground">
                        {question.anchorText.trim()}
                      </span>
                      <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                        {isUnread ? gt`Unread` : gt`Read`}
                      </span>
                    </PopoverClose>
                  </li>
                );
              })
            : bubble.turnIndices.map((turnIndex) => {
                const turn = items[turnIndex];
                if (!turn) return null;
                return (
                  <li key={turn.id}>
                    <PopoverClose
                      onClick={() => onSelectTurn(turn)}
                      render={
                        <button
                          type="button"
                          data-testid="minimap-iq-cluster-item"
                          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-muted focus-visible:bg-muted"
                        />
                      }
                    >
                      <span dir="auto" className="min-w-0 flex-1 truncate text-popover-foreground">
                        {resolveTimelineMinimapPreview(turn)?.userText ?? gt`Turn`}
                      </span>
                    </PopoverClose>
                  </li>
                );
              })}
        </ul>
      </PopoverPopup>
    </Popover>
  );
}
