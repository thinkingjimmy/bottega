/**
 * [INPUT]: Real Chromium browser environment via `render(...)`, `InlineQuestionHighlights`, `InlineQuestionEdgePills`, `InlineQuestionOverlay`, and `TimelineMinimap`.
 * [OUTPUT]: Browser tests for highlights, grouped paragraph pills, overlay placement while editing multiline questions, menu actions, and minimap markers.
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
  type InlineQuestionEntryView,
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
import type { ActiveInlineQuestionOverlay, InlineQuestionAnchorRect } from "./useInlineQuestions";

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

function makeEntry(question: InlineQuestionAnchorSummary): InlineQuestionEntryView {
  return {
    id: InlineQuestionEntryId.make("iqe:1"),
    questionId: question.id,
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
  };
}

function makeCitation(question: InlineQuestionAnchorSummary) {
  return {
    version: 1 as const,
    environmentId: ENV_ID,
    threadId: THREAD_ID,
    messageId: MSG_1,
    text: question.anchorText,
    start: question.anchorStart,
    end: question.anchorEnd,
    prefix: question.anchorPrefix,
    suffix: question.anchorSuffix,
  };
}

const callbacks = {
  onSubmit: async () => true,
  onCancelEntry: async () => {},
  onRetryEntry: async () => {},
  onSetResolved: async () => {},
  onDeleteQuestion: async () => {},
  onClose: () => {},
};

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

    const orphanedReports: Array<ReadonlyArray<string>> = [];

    function Harness() {
      const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const [overlay, setOverlay] = useState<ActiveInlineQuestionOverlay | null>(null);
      const onOpenQuestion = (questionId: InlineQuestionId, anchorRect: InlineQuestionAnchorRect) =>
        setOverlay({ mode: "question", questionId, anchorRect });
      return (
        <div
          ref={setViewportEl}
          data-assistant-citation-viewport="true"
          className="relative p-8"
          style={{ width: "480px", height: "560px" }}
        >
          <InlineQuestionHighlights
            viewport={viewportEl}
            environmentId={ENV_ID}
            threadId={THREAD_ID}
            questions={[q1, q2]}
            activeQuestionId={null}
            onOpenQuestion={onOpenQuestion}
            onOrphanedChange={(ids) => orphanedReports.push(ids)}
          />
          <div ref={rowRef} className="relative px-1 py-0.5">
            <InlineQuestionEdgePills
              containerRef={rowRef}
              questions={[q1, q2]}
              activeQuestionId={null}
              onOpenQuestion={onOpenQuestion}
            />
            <div
              data-assistant-citation-source={MSG_1}
              data-assistant-citation-environment={ENV_ID}
              data-assistant-citation-thread={THREAD_ID}
            >
              <p className="font-mono text-sm leading-6 break-all">
                <strong>Free</strong> export works. Paid export works.{" More details.".repeat(60)}
              </p>
            </div>
          </div>
          <InlineQuestionOverlay
            {...callbacks}
            overlay={overlay}
            detail={
              overlay?.mode === "question" && overlay.questionId === q2.id
                ? { question: q2, entries: [makeEntry(q2)] }
                : null
            }
            submitting={false}
            submitError={null}
          />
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
    const dialog = page.getByTestId("inline-question-overlay");
    await expect.element(dialog.getByRole("log")).toBeVisible();
    // The paragraph button can be many lines below the selected words.
    const marker = pills.element().getBoundingClientRect();
    expect(dialog.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(marker.top);
    await userEvent.click(pills);
    await expect.element(pills).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps the comment target clear of text at the end of a crowded line", async () => {
    const question = makeAnchor("iq:crowded");
    function NarrowParagraph() {
      const row = useRef<HTMLDivElement>(null);
      return (
        <div data-assistant-citation-viewport="true" className="w-60">
          <div className="relative" ref={row}>
            <InlineQuestionEdgePills
              containerRef={row}
              questions={[question]}
              activeQuestionId={question.id}
              onOpenQuestion={vi.fn()}
            />
            <div data-assistant-citation-source={MSG_1}>
              <p className="text-sm leading-6">
                Free export works. You can keep the original file and all of its edits.
              </p>
            </div>
          </div>
        </div>
      );
    }
    await using screen = await render(<NarrowParagraph />);
    const pill = screen.getByTestId("inline-question-edge-pill");
    await expect.element(pill).toBeVisible();
    const text = document.createRange();
    text.selectNodeContents(screen.container.querySelector("p")!);
    await vi.waitFor(() => {
      const box = pill.element().getBoundingClientRect();
      const overlaps = Array.from(text.getClientRects()).some(
        (line) => line.right > box.left && line.bottom > box.top && line.top < box.bottom,
      );
      expect(overlaps).toBe(false);
    });
  });

  it("offers quick questions only for an empty selection draft and preserves a failed send", async () => {
    const onSubmit = vi.fn(async () => false);
    await using _screen = await render(
      <InlineQuestionOverlay
        {...callbacks}
        onSubmit={onSubmit}
        overlay={{
          mode: "draft",
          citation: makeCitation(makeAnchor("iq:draft")),
          anchorRect: { top: 50, bottom: 70, left: 50, right: 160 },
        }}
        submitting={false}
        detail={null}
        submitError={null}
      />,
    );
    const dialog = page.getByTestId("inline-question-overlay");
    const composer = dialog.getByRole("textbox");
    const example = dialog.getByRole("button", { name: "Give an example" });
    await expect.element(example).toBeVisible();
    await composer.fill("x".repeat(16_001));
    expect((composer.element() as HTMLTextAreaElement).value.length).toBe(16_001);
    await expect.element(dialog.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    await expect.element(example).not.toBeInTheDocument();
    await composer.fill("");
    await userEvent.click(example);
    expect(onSubmit).toHaveBeenCalledWith("Give an example");
    await expect.element(composer).toHaveValue("Give an example");
  });

  it("keeps the latest failure by the input and older turns in the conversation", async () => {
    const { innerWidth, innerHeight } = window;
    await using _viewport = { [Symbol.asyncDispose]: () => page.viewport(innerWidth, innerHeight) };
    await page.viewport(560, 420);
    const question = makeAnchor("iq:failed");
    const onRetryEntry = vi.fn(async () => {});
    const latest = {
      ...makeEntry(question),
      status: "failed" as const,
      errorCode: "timed_out",
      errorMessage: "Provider timed out\n".repeat(40),
      assistantText: "Partial reply",
    };
    await using _screen = await render(
      <TooltipProvider>
        <InlineQuestionOverlay
          {...callbacks}
          onRetryEntry={onRetryEntry}
          overlay={{
            mode: "question",
            questionId: question.id,
            anchorRect: { top: 200, bottom: 220, left: 70, right: 130 },
          }}
          detail={{
            question,
            entries: [
              {
                ...makeEntry(question),
                id: InlineQuestionEntryId.make("iqe:older"),
                status: "cancelled",
                errorCode: "interrupted",
              },
              latest,
            ],
          }}
          submitting={false}
          submitError={null}
        />
      </TooltipProvider>,
    );
    const dialog = page.getByTestId("inline-question-overlay");
    const notice = dialog.getByRole("alert");
    await expect.element(notice.getByText("Reply timed out")).toBeVisible();
    await expect.element(dialog.getByText("Partial reply")).toBeVisible();
    expect(dialog.element().textContent).toContain("Reply interrupted");
    const input = dialog.getByRole("textbox");
    const draft = "One\nTwo\nThree\nWhat happens next?";
    await input.fill(draft);
    await expect.element(dialog.getByRole("log")).toBeVisible();
    expect(dialog.element().scrollHeight).toBe(dialog.element().clientHeight);
    await userEvent.click(notice.getByRole("button", { name: "Retry" }));
    await expect.element(input).toHaveValue(draft);
    expect(onRetryEntry).toHaveBeenCalledWith(latest.id);
    await userEvent.click(notice.getByRole("button", { name: "Show details" }));
    const details = page.getByText("Provider timed out", { exact: false });
    await expect.element(details).toBeVisible();
    const viewport = details.element().closest<HTMLElement>('[data-slot="popover-viewport"]')!;
    await vi.waitFor(() => {
      viewport.scrollTop = viewport.scrollHeight;
      expect(viewport.scrollTop + viewport.clientHeight).toBeGreaterThanOrEqual(
        viewport.scrollHeight - 1,
      );
    });
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).toBeVisible();
    await userEvent.click(notice.getByRole("button", { name: "Dismiss warning" }));
    await expect.element(notice).not.toBeInTheDocument();
    await expect.element(dialog.getByRole("log").getByText("Reply timed out")).toBeVisible();
  });

  it("keeps multiline follow-ups inside the card above the excerpt and confirms deletion in place", async () => {
    const q1 = makeAnchor("iq:overlay-1", {
      anchorText: NonBlankString.make("WAL mode with SHA-256"),
      anchorStart: NonNegativeInt.make(0),
      anchorEnd: NonNegativeInt.make(21),
    });
    const onSubmit = vi.fn(async () => true);
    const onDeleteQuestion = vi.fn(async () => {});
    const onSetResolved = vi.fn(async () => {});
    const onAddToMainChat = vi.fn();
    const onPromoteToSideChat = vi.fn(async () => true);

    const cardRect = { top: 40, bottom: 520, left: 40, right: 380 };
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
                fallbackCitation: makeCitation(q1),
              }}
              detail={{
                question: q1,
                entries: [makeEntry(q1)],
              }}
              submitting={false}
              canPromoteToSideChat
              submitError={null}
              onSubmit={onSubmit}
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

    const composer = dialog.getByRole("textbox");
    const input = composer.element();
    const singleLine = input.clientHeight;
    await composer.fill(
      "Can readers still access the database while a writer is committing changes?",
    );
    expect(input.clientHeight).toBeGreaterThan(singleLine);
    expect(input.scrollHeight).toBe(input.clientHeight);
    await composer.fill("One\nTwo\nThree\nFour\nFive\nSix");
    expect(input.clientHeight).toBe(singleLine * 4);
    expect(input.scrollHeight).toBeGreaterThan(input.clientHeight);
    await vi.waitFor(() =>
      expect(dialog.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(anchorRect.top),
    );
    await composer.fill("Why?");
    expect(input.clientHeight).toBe(singleLine);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(input.clientHeight).toBe(singleLine * 2);
    await userEvent.keyboard("{Enter}");
    await expect.element(composer).toHaveValue("");
    expect(input.clientHeight).toBe(singleLine);

    await userEvent.click(dialog.getByRole("button", { name: "Reply to this response" }));
    await expect.element(composer).toHaveFocus();
    await composer.fill("How?");
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenLastCalledWith("> Concurrent readers do not block writers.\n\nHow?");
    await expect
      .element(dialog.getByRole("button", { name: "Cancel reply" }))
      .not.toBeInTheDocument();

    // Promotion stays in the header while destructive actions require confirmation in the menu.
    await expect.element(dialog.getByTestId("inline-question-action-side-chat")).toBeVisible();
    await userEvent.click(screen.getByTestId("inline-question-more-trigger"));
    await expect.element(page.getByTestId("inline-question-action-add-main")).toBeVisible();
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
