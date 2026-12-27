/**
 * [INPUT]: Real Chromium browser environment via `render(...)`, `InlineQuestionHighlights`, `InlineQuestionEdgePills`, `InlineQuestionOverlay`, and `TimelineMinimap`.
 * [OUTPUT]: Browser tests verifying trailing-space highlight matching + merged paragraph `💬 N` edge pills, Scheme B non-covering above flip + grouped `⋯` menu in-place 2-click delete, and minimap single-turn visibility + non-overlapping `11×10 px` bubble geometry.
 * [POS]: Real-browser component & layout test suite for Bottega Inline Questions (PR 3).
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  type InlineQuestionAnchorSummary,
  InlineQuestionEntryId,
  InlineQuestionId,
  type InlineQuestionTurnSummary,
} from "@t3tools/contracts/bottega";
import { createRef, useRef, useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { TimelineMinimap } from "~/components/chat/TimelineMinimap";
import {
  groupTimelineMinimapItems,
  type TimelineMinimapItem,
  timelineMinimapLocalDay,
} from "~/components/chat/timelineMinimapItems";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { TooltipProvider } from "~/components/ui/tooltip";
import { render } from "../../../test/render";
import "~/index.css";

import { InlineQuestionEdgePills } from "./InlineQuestionEdgePills";
import { InlineQuestionHighlights } from "./InlineQuestionHighlights";
import { InlineQuestionOverlay } from "./InlineQuestionOverlay";

const ENV_ID = EnvironmentId.make("env:browser-iq");
const THREAD_ID = ThreadId.make("thread:browser-iq");
const MSG_1 = MessageId.make("msg:browser-a1");
const NOW_ISO = IsoDateTime.make("2026-12-26T22:45:00.000Z");

function makeAnchor(
  id: string,
  overrides: Partial<InlineQuestionAnchorSummary> = {},
): InlineQuestionAnchorSummary {
  return {
    id: InlineQuestionId.make(id),
    messageId: MSG_1,
    turnOrdinal: NonNegativeInt.make(1),
    anchorText: NonBlankString.make("export "),
    anchorStart: NonNegativeInt.make(5),
    anchorEnd: NonNegativeInt.make(12),
    anchorPrefix: "Free ",
    anchorSuffix: "works.",
    anchorState: "anchored",
    totalCount: NonNegativeInt.make(1),
    completedCount: NonNegativeInt.make(1),
    unreadCount: NonNegativeInt.make(1),
    activeGeneratingCount: NonNegativeInt.make(0),
    resolvedAt: null,
    ...overrides,
  };
}

describe("InlineQuestions browser interactions", () => {
  it("matches trailing-space selections unambiguously and merges multiple same-paragraph questions into one Notion edge pill", async () => {
    const q1 = makeAnchor("iq:space-1", {
      anchorText: NonBlankString.make("export "),
      anchorStart: NonNegativeInt.make(5),
      anchorEnd: NonNegativeInt.make(12),
      anchorPrefix: "Free ",
      anchorSuffix: "works. Paid",
    });
    const q2 = makeAnchor("iq:para-2", {
      anchorText: NonBlankString.make("Paid"),
      anchorStart: NonNegativeInt.make(19),
      anchorEnd: NonNegativeInt.make(23),
      anchorPrefix: "works. ",
      anchorSuffix: " export works.",
      unreadCount: NonNegativeInt.make(0),
    });

    const openedIds: Array<string> = [];
    const orphanedReports: Array<ReadonlyArray<string>> = [];

    function Harness() {
      const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      return (
        <div
          ref={setViewportEl}
          data-assistant-citation-viewport="true"
          className="relative p-8"
          style={{ width: "640px", height: "320px" }}
        >
          <InlineQuestionHighlights
            viewport={viewportEl}
            environmentId={ENV_ID}
            threadId={THREAD_ID}
            questions={[q1, q2]}
            activeQuestionId={null}
            onOpenQuestion={(id) => openedIds.push(id)}
            onOrphanedChange={(ids) => orphanedReports.push(ids)}
          />
          <div ref={rowRef} className="relative px-1 py-0.5">
            <InlineQuestionEdgePills
              containerRef={rowRef}
              questions={[q1, q2]}
              activeQuestionId={null}
              onOpenQuestion={(id) => openedIds.push(id)}
            />
            <div
              data-assistant-citation-source={MSG_1}
              data-assistant-citation-environment={ENV_ID}
              data-assistant-citation-thread={THREAD_ID}
            >
              <p>
                <strong>Free</strong> export works. Paid export works.
              </p>
            </div>
          </div>
        </div>
      );
    }

    await using screen = await render(<Harness />);
    const pills = screen.getByTestId("inline-question-edge-pill");
    await expect.element(pills).toBeVisible();
    // Both questions sit on the same `<p>`, so Notion edge pills MUST merge into 1 pill showing `2`.
    expect(document.querySelectorAll('[data-testid="inline-question-edge-pill"]')).toHaveLength(1);
    expect(pills.element().textContent).toContain("2");
    expect(orphanedReports.at(-1)).toEqual([]);

    // Clicking the merged pill opens the paragraph list popover with both entries.
    await userEvent.click(pills);
    await expect.element(page.getByText("Paid")).toBeVisible();
    await userEvent.click(page.getByText("Paid"));
    expect(openedIds).toContain(q2.id);
  });

  it("flips Scheme B overlay above a bottom anchor without covering it and requires 2 clicks in the more menu to delete", async () => {
    const q1 = makeAnchor("iq:overlay-1", {
      anchorText: NonBlankString.make("WAL mode with SHA-256"),
      anchorStart: NonNegativeInt.make(0),
      anchorEnd: NonNegativeInt.make(21),
    });
    const onDeleteQuestion = vi.fn(async () => {});
    const onSetResolved = vi.fn(async () => {});
    const onAddToMainChat = vi.fn();
    const onPromoteToSideChat = vi.fn(async () => true);

    const cardRect = { top: 40, bottom: 520, left: 40, right: 480 };
    const anchorRect = { top: 455, bottom: 475, left: 80, right: 260 };

    function OverlayHarness() {
      const [portalEl, setPortalEl] = useState<HTMLDivElement | null>(null);
      return (
        <div
          ref={setPortalEl}
          style={{
            position: "fixed",
            top: `${cardRect.top}px`,
            left: `${cardRect.left}px`,
            width: `${cardRect.right - cardRect.left}px`,
            height: `${cardRect.bottom - cardRect.top}px`,
          }}
        >
          <PortalContainerContext value={portalEl ?? undefined}>
            <InlineQuestionOverlay
              overlay={{
                mode: "question",
                questionId: q1.id,
                anchorRect,
                fallbackCitation: {
                  version: 1,
                  environmentId: ENV_ID,
                  threadId: THREAD_ID,
                  messageId: MSG_1,
                  text: q1.anchorText,
                  start: q1.anchorStart,
                  end: q1.anchorEnd,
                  prefix: q1.anchorPrefix,
                  suffix: q1.anchorSuffix,
                },
              }}
              detail={{
                question: q1,
                entries: [
                  {
                    id: InlineQuestionEntryId.make("iqe:1"),
                    questionId: q1.id,
                    queueOrder: NonNegativeInt.make(1),
                    userText: "Why WAL?",
                    assistantText: "Concurrent readers do not block writers.",
                    status: "completed",
                    executionPath: "portable_context",
                    snapshotEventSequence: NonNegativeInt.make(10),
                    snapshotMainRunOrdinal: NonNegativeInt.make(1),
                    snapshotPriorEntryIds: [],
                    snapshotInvalidatedAt: null,
                    omittedContextNotice: null,
                    errorCode: null,
                    errorMessage: null,
                    readAt: NOW_ISO,
                    createdAt: NOW_ISO,
                    startedAt: NOW_ISO,
                    completedAt: NOW_ISO,
                  },
                ],
              }}
              submitting={false}
              canPromoteToSideChat
              submitError={null}
              onSubmit={async () => true}
              onCancelEntry={async () => {}}
              onRetryEntry={async () => {}}
              onSetResolved={onSetResolved}
              onDeleteQuestion={onDeleteQuestion}
              onAddToMainChat={onAddToMainChat}
              onPromoteToSideChat={onPromoteToSideChat}
              onClose={() => {}}
            />
          </PortalContainerContext>
        </div>
      );
    }

    await using screen = await render(<OverlayHarness />);
    const dialog = screen.getByTestId("inline-question-overlay");
    await expect.element(dialog).toBeVisible();

    // Must flip ABOVE the anchor line and NEVER cover `[anchorRect.top, anchorRect.bottom]`.
    const box = dialog.element().getBoundingClientRect();
    expect(dialog.element().getAttribute("data-placement")).toBe("above");
    expect(box.bottom).toBeLessThanOrEqual(anchorRect.top);
    expect(box.right).toBeLessThanOrEqual(cardRect.right);

    // Open `⋯` menu: verify grouped actions and in-place 2-click Delete confirmation.
    await userEvent.click(screen.getByTestId("inline-question-more-trigger"));
    await expect.element(page.getByTestId("inline-question-action-add-main")).toBeVisible();
    await expect.element(page.getByTestId("inline-question-action-side-chat")).toBeVisible();
    await expect.element(page.getByTestId("inline-question-action-toggle-underline")).toBeVisible();

    const deleteItem = page.getByTestId("inline-question-action-delete");
    await expect.element(deleteItem).toBeVisible();

    // First click switches in place to Confirm delete without closing or deleting.
    await userEvent.click(deleteItem);
    expect(onDeleteQuestion).not.toHaveBeenCalled();
    await expect.element(deleteItem).toHaveTextContent("Confirm delete");

    // Second click executes delete.
    await userEvent.click(deleteItem);
    expect(onDeleteQuestion).toHaveBeenCalledWith(q1.id);
  });

  it("shows single-turn minimap when an inline question exists and renders zero-overlap 11x10 bubbles", async () => {
    const singleItem: ReadonlyArray<TimelineMinimapItem> = [
      {
        id: "turn-1",
        rowIndex: 0,
        createdAt: NOW_ISO,
        userText: "Explain WAL",
        assistantText: "WAL allows concurrent reads.",
        assistantMessageIds: [MSG_1],
      },
    ];
    const today = timelineMinimapLocalDay(Date.parse(NOW_ISO));
    const markers = groupTimelineMinimapItems(singleItem, today);
    const turnSummary: InlineQuestionTurnSummary = {
      turnOrdinal: NonNegativeInt.make(1),
      messageId: MSG_1,
      totalCount: NonNegativeInt.make(1),
      completedCount: NonNegativeInt.make(1),
      unreadCount: NonNegativeInt.make(1),
      activeGeneratingCount: NonNegativeInt.make(0),
      openCount: NonNegativeInt.make(1),
      latestUnreadQuestionId: InlineQuestionId.make("iq:single"),
      latestQuestionPreview: "Why?",
    };
    const question = makeAnchor("iq:single");

    function SingleTurnMinimapHarness({ hasQuestion }: { readonly hasQuestion: boolean }) {
      const [scrollNode, setScrollNode] = useState<HTMLDivElement | null>(null);
      const minimapRef = createRef<React.ComponentRef<typeof TimelineMinimap>>();
      const [stripMap] = useState(() => new Map<string, HTMLSpanElement>());
      return (
        <TooltipProvider>
          <div className="relative" style={{ width: "480px", height: "360px" }}>
            <div ref={setScrollNode} className="h-full w-full overflow-y-auto @container-size" />
            {scrollNode ? (
              <TimelineMinimap
                ref={minimapRef}
                scrollNode={scrollNode}
                hasPersistentGutter
                hitStrip={{ left: 16, width: 24 }}
                items={singleItem}
                markers={markers}
                stripMap={stripMap}
                timestampFormat="24-hour"
                inlineQuestions={
                  hasQuestion
                    ? {
                        turns: [turnSummary],
                        questions: [question],
                        activeQuestionId: null,
                        onOpenQuestion: () => {},
                      }
                    : {
                        turns: [],
                        questions: [],
                        activeQuestionId: null,
                        onOpenQuestion: () => {},
                      }
                }
                onSelect={() => {}}
              />
            ) : null}
          </div>
        </TooltipProvider>
      );
    }

    await using screen = await render(<SingleTurnMinimapHarness hasQuestion />);
    const bubbleIcon = screen.getByTestId("minimap-iq-bubble-icon");
    await expect.element(bubbleIcon).toBeVisible();
    const iconRect = bubbleIcon.element().getBoundingClientRect();
    expect(Math.round(iconRect.width)).toBe(11);
    expect(Math.round(iconRect.height)).toBe(10);

    // Once all inline questions are removed on a 1-turn conversation, minimap hides again.
    await screen.rerender(<SingleTurnMinimapHarness hasQuestion={false} />);
    expect(document.querySelector('[data-testid="timeline-minimap"]')).toBeNull();
  });
});
