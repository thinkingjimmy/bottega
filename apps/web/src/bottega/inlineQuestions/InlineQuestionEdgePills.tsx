/**
 * [INPUT]: Message container ref, unresolved `InlineQuestionAnchorSummary` items for one assistant message, active question ID, and `resolveAssistantCitationRange`.
 * [OUTPUT]: Notion-minimal right-edge `💬 N` merged paragraph pills (`InlineQuestionEdgePills`) with 26 px vertical collision avoidance and a paragraph question-list popover when multiple questions share a block.
 * [POS]: Mounted beside each assistant message that has inline questions, scrolling natively with prose without narrowing the reading column.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { InlineQuestionAnchorSummary, InlineQuestionId } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react";
import { MessageSquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { resolveAssistantCitationRange } from "~/lib/assistantTextSelection";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { type InlineQuestionAnchorRect, inlineQuestionRightEdge } from "./inlineQuestionPlacement";

import "./InlineQuestionEdgePills.css";

const PILL_MIN_PITCH_PX = 26;
const PILL_OUTSIDE_GUTTER_MIN_PX = 48;
const PILL_HEIGHT = 20;
const PARAGRAPH_BLOCK_SELECTOR = "p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, td, th";

function measureAvailableRightGutter(container: HTMLElement): number {
  const containerBox = container.getBoundingClientRect();
  let boundaryRight = inlineQuestionRightEdge(
    container,
    container.ownerDocument.defaultView?.innerWidth ?? containerBox.right,
  );
  for (
    let el = container.parentElement;
    el && el !== container.ownerDocument.body;
    el = el.parentElement
  ) {
    const cs = getComputedStyle(el);
    if (
      (!CSS.supports("overflow-clip-margin", "64px") && /paint|strict|content/.test(cs.contain)) ||
      el.hasAttribute("data-assistant-citation-viewport") ||
      cs.overflowX === "hidden" ||
      cs.overflowX === "auto" ||
      cs.overflowX === "scroll" ||
      cs.overflowX === "clip"
    ) {
      boundaryRight = Math.min(boundaryRight, el.getBoundingClientRect().right);
    }
  }
  return boundaryRight - containerBox.right;
}

function overlapsProse(block: HTMLElement, top: number, right: number): boolean {
  const text = block.ownerDocument.createRange();
  text.selectNodeContents(block);
  return Array.from(text.getClientRects()).some(
    (line) =>
      line.right > right - PILL_OUTSIDE_GUTTER_MIN_PX &&
      line.bottom > top &&
      line.top < top + PILL_HEIGHT,
  );
}

interface EdgePillGroup {
  readonly key: string;
  readonly top: number;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
  readonly unreadCount: number;
  readonly activeGeneratingCount: number;
  readonly completedCount: number;
  readonly hasActive: boolean;
  readonly allResolved: boolean;
}

function findContainingBlock(node: Node, boundary: HTMLElement): HTMLElement {
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  const block = el?.closest<HTMLElement>(PARAGRAPH_BLOCK_SELECTOR);
  if (block && boundary.contains(block)) {
    return block;
  }
  return boundary;
}

function resolveEdgePillVerticalPositions<T extends { readonly top: number }>(
  items: ReadonlyArray<T>,
  minPitch = PILL_MIN_PITCH_PX,
): ReadonlyArray<T> {
  const sorted = [...items].toSorted((left, right) => left.top - right.top);
  const placed: Array<T> = [];
  let prevTop = -Infinity;
  for (const item of sorted) {
    const nextTop = Math.max(0, Math.max(item.top, prevTop + minPitch));
    placed.push({ ...item, top: nextTop });
    prevTop = nextTop;
  }
  return placed;
}

export function InlineQuestionEdgePills({
  containerRef,
  questions,
  activeQuestionId,
  onOpenQuestion,
}: {
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
  readonly activeQuestionId: InlineQuestionId | null;
  readonly onOpenQuestion: (
    questionId: InlineQuestionId,
    anchorRect: InlineQuestionAnchorRect,
  ) => void;
}) {
  const gt = useGT();
  const listTrigger = useRef<HTMLElement | null>(null);
  const [groups, setGroups] = useState<ReadonlyArray<EdgePillGroup>>([]);
  const [placeOutside, setPlaceOutside] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rendered paragraph anchors within this assistant row to position merged edge pills
  useEffect(() => {
    const container = containerRef.current;
    // F11: Keep resolved (underline-hidden) questions accessible via quiet right-edge pills so users can always reopen and restore them.
    if (!container || questions.length === 0) return;

    const view = container.ownerDocument.defaultView;
    let rafHandle: number | null = null;
    let tails = new Set<HTMLElement>();

    const recompute = () => {
      rafHandle = null;
      const source = container.querySelector<HTMLElement>("[data-assistant-citation-source]");
      if (!source) {
        setGroups([]);
        return;
      }

      const containerBox = container.getBoundingClientRect();
      const groupedByBlock = new Map<
        HTMLElement,
        {
          rawTop: number;
          questions: Array<InlineQuestionAnchorSummary>;
        }
      >();
      const orphaned: Array<InlineQuestionAnchorSummary> = [];

      for (const question of questions) {
        const range = resolveAssistantCitationRange(source, {
          text: question.anchorText,
          start: question.anchorStart,
          end: question.anchorEnd,
          prefix: question.anchorPrefix,
          suffix: question.anchorSuffix,
        });
        if (range === null) {
          orphaned.push(question);
          continue;
        }
        const block = findContainingBlock(range.startContainer, source);
        const rangeBox = range.getBoundingClientRect();
        const blockBox = block.getBoundingClientRect();
        const anchorTop = (rangeBox.height > 0 ? rangeBox.top : blockBox.top) - containerBox.top;

        const existing = groupedByBlock.get(block);
        if (existing) {
          existing.rawTop = Math.min(existing.rawTop, anchorTop);
          existing.questions.push(question);
        } else {
          groupedByBlock.set(block, {
            rawTop: anchorTop,
            questions: [question],
          });
        }
      }

      const outside = measureAvailableRightGutter(container) >= PILL_OUTSIDE_GUTTER_MIN_PX;
      // Leave crowded lines intact. The slot at the end contains no selectable characters.
      const crowded = new Set<HTMLElement>();
      if (!outside) {
        for (const [block, entry] of groupedByBlock) {
          if (overlapsProse(block, containerBox.top + entry.rawTop, containerBox.right))
            crowded.add(block);
        }
      }
      for (const block of tails) {
        if (!crowded.has(block)) block.removeAttribute("data-inline-question-tail");
      }
      for (const block of crowded) {
        if (!tails.has(block)) block.setAttribute("data-inline-question-tail", "");
      }
      tails = crowded;

      const rawGroups: Array<EdgePillGroup> = [];
      let blockIdx = 0;
      for (const [block, entry] of groupedByBlock) {
        let top = entry.rawTop;
        if (crowded.has(block)) {
          const lineHeight = Number.parseFloat(getComputedStyle(block).lineHeight) || PILL_HEIGHT;
          top =
            block.getBoundingClientRect().bottom -
            containerBox.top -
            (lineHeight + PILL_HEIGHT) / 2;
        }
        const sortedQuestions = entry.questions.toSorted(
          (left, right) => left.anchorStart - right.anchorStart,
        );
        rawGroups.push({
          key: `block:${blockIdx++}:${sortedQuestions.map((q) => q.id).join(",")}`,
          top,
          questions: sortedQuestions,
          unreadCount: sortedQuestions.reduce((sum, q) => sum + q.unreadCount, 0),
          activeGeneratingCount: sortedQuestions.reduce(
            (sum, q) => sum + q.activeGeneratingCount,
            0,
          ),
          completedCount: sortedQuestions.reduce((sum, q) => sum + q.completedCount, 0),
          hasActive: sortedQuestions.some((q) => q.id === activeQuestionId),
          allResolved: sortedQuestions.every((q) => q.resolvedAt !== null),
        });
      }

      if (orphaned.length > 0) {
        rawGroups.push({
          key: `orphaned:${orphaned.map((q) => q.id).join(",")}`,
          top: 4,
          questions: orphaned,
          unreadCount: orphaned.reduce((sum, q) => sum + q.unreadCount, 0),
          activeGeneratingCount: orphaned.reduce((sum, q) => sum + q.activeGeneratingCount, 0),
          completedCount: orphaned.reduce((sum, q) => sum + q.completedCount, 0),
          hasActive: orphaned.some((q) => q.id === activeQuestionId),
          allResolved: orphaned.every((q) => q.resolvedAt !== null),
        });
      }

      setPlaceOutside(outside);
      setGroups(resolveEdgePillVerticalPositions(rawGroups));
    };

    const schedule = () => {
      if (rafHandle !== null || !view) return;
      rafHandle = view.requestAnimationFrame(recompute);
    };

    recompute();

    const viewport = container.closest("[data-assistant-citation-viewport]");
    const stopObservingResize = observeResize(
      viewport ? [container, viewport] : container,
      schedule,
    );
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(container, { childList: true, subtree: true, characterData: true });
    view?.addEventListener("resize", schedule);

    return () => {
      if (rafHandle !== null && view) view.cancelAnimationFrame(rafHandle);
      for (const block of tails) block.removeAttribute("data-inline-question-tail");
      stopObservingResize();
      mutationObserver.disconnect();
      view?.removeEventListener("resize", schedule);
    };
  }, [activeQuestionId, containerRef, questions]);

  if (questions.length === 0 || groups.length === 0) {
    return null;
  }

  const openAnchorForQuestion = (question: InlineQuestionAnchorSummary, trigger: HTMLElement) => {
    const container = containerRef.current;
    const source = container?.querySelector<HTMLElement>("[data-assistant-citation-source]");
    const range =
      source &&
      resolveAssistantCitationRange(source, {
        text: question.anchorText,
        start: question.anchorStart,
        end: question.anchorEnd,
        prefix: question.anchorPrefix,
        suffix: question.anchorSuffix,
      });
    const { top, bottom, left, right } = trigger.getBoundingClientRect();
    onOpenQuestion(question.id, { top, bottom, left, right, trigger, ...(range ? { range } : {}) });
  };

  return (
    <div
      data-bottega-non-citation="true"
      data-testid="inline-question-edge-pills"
      data-inline-question-gutter={placeOutside ? "" : undefined}
      className="pointer-events-none absolute inset-y-0 right-0 z-10 w-0"
    >
      {groups.map((group) => {
        const count = group.questions.length;
        const isUnread = group.unreadCount > 0;
        const isGenerating = group.activeGeneratingCount > 0 && group.completedCount === 0;
        const pillClassName = cn(
          "pointer-events-auto absolute inline-flex h-5 cursor-pointer items-center gap-1 rounded-md px-1.5 text-2xs font-medium tabular-nums transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          placeOutside ? "left-3" : "right-0 shadow-xs ring-1 ring-border/50",
          group.hasActive
            ? "bg-info/14 text-info-foreground"
            : isUnread
              ? placeOutside
                ? "bg-info/14 text-info-foreground hover:bg-info/22"
                : "bg-background/95 text-info-foreground hover:bg-muted"
              : isGenerating
                ? placeOutside
                  ? "bg-info/10 text-info-foreground/80 hover:bg-info/16"
                  : "bg-background/95 text-info-foreground/80 hover:bg-muted"
                : placeOutside
                  ? cn(
                      "text-muted-foreground hover:bg-muted hover:text-foreground",
                      group.allResolved && "opacity-50 hover:opacity-100",
                    )
                  : cn(
                      "bg-background/95 text-muted-foreground hover:bg-muted hover:text-foreground",
                      group.allResolved && "opacity-60 hover:opacity-100",
                    ),
        );

        const pillLabel =
          count === 1
            ? gt`Open inline question`
            : gt`Show ${{ count }} inline questions on this paragraph`;

        if (count === 1) {
          const single = group.questions[0]!;
          return (
            <button
              key={group.key}
              type="button"
              aria-label={pillLabel}
              data-testid="inline-question-edge-pill"
              data-pill-state={
                group.hasActive
                  ? "active"
                  : isUnread
                    ? "unread"
                    : isGenerating
                      ? "generating"
                      : "read"
              }
              style={{ top: `${group.top}px` }}
              className={pillClassName}
              onClick={(event) => {
                event.stopPropagation();
                openAnchorForQuestion(single, event.currentTarget);
              }}
            >
              <MessageSquareIcon className="size-3 shrink-0" aria-hidden="true" />
              <span>{count}</span>
            </button>
          );
        }

        return (
          <Popover
            key={group.key}
            onOpenChange={(open, details) => {
              if (open && details.trigger instanceof HTMLElement)
                listTrigger.current = details.trigger;
            }}
          >
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={pillLabel}
                  data-testid="inline-question-edge-pill"
                  data-pill-state={
                    group.hasActive
                      ? "active"
                      : isUnread
                        ? "unread"
                        : isGenerating
                          ? "generating"
                          : "read"
                  }
                  style={{ top: `${group.top}px` }}
                  className={pillClassName}
                  onClick={(event) => event.stopPropagation()}
                >
                  <MessageSquareIcon className="size-3 shrink-0" aria-hidden="true" />
                  <span>{count}</span>
                </button>
              }
            />
            <PopoverPopup align="end" padding="compact" side="bottom" sideOffset={8} width="sm">
              <ul className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
                {group.questions.map((question) => {
                  const qUnread = question.unreadCount > 0;
                  const qGenerating =
                    question.activeGeneratingCount > 0 && question.completedCount === 0;
                  return (
                    <li key={question.id}>
                      <PopoverClose
                        onClick={() => {
                          if (listTrigger.current)
                            openAnchorForQuestion(question, listTrigger.current);
                        }}
                        render={
                          <button
                            type="button"
                            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "size-1.5 shrink-0 rounded-full",
                                qUnread
                                  ? "bg-info"
                                  : qGenerating
                                    ? "bg-info/50"
                                    : "bg-muted-foreground/40",
                              )}
                            />
                            <span className="min-w-0 flex-1 truncate text-foreground">
                              {question.anchorText.trim()}
                            </span>
                            <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                              {question.totalCount}
                            </span>
                          </button>
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </PopoverPopup>
          </Popover>
        );
      })}
    </div>
  );
}
