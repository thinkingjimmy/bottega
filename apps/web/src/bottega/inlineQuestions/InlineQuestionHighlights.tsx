/**
 * [INPUT]: Mounted timeline viewport, thread identity, active `InlineQuestionAnchorSummary` records, `resolveAssistantCitationRange`, and CSS Custom Highlight API.
 * [OUTPUT]: `InlineQuestionHighlights` non-invasive highlight controller (CSS Custom Highlights for active/unread/generating/read states, click-to-open hit testing, and orphaned anchor detection) plus draft selection and anchor lookup helpers.
 * [POS]: Renders inline prose underlines over `ChatMarkdown` without mutating DOM nodes or disrupting selection/copy.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { InlineQuestionAnchorSummary, InlineQuestionId } from "@t3tools/contracts/bottega";
import { useEffect } from "react";

import { resolveAssistantCitationRange } from "~/lib/assistantTextSelection";

import { type InlineQuestionAnchorRect, measureDomRangeRect } from "./inlineQuestionPlacement";

const HIGHLIGHT_NAMES = {
  read: "bottega-iq-read",
  generating: "bottega-iq-generating",
  unread: "bottega-iq-unread",
  active: "bottega-iq-active",
} as const;

type HighlightTier = keyof typeof HIGHLIGHT_NAMES;

interface ResolvedHighlightEntry {
  readonly question: InlineQuestionAnchorSummary;
  readonly range: Range;
  readonly tier: HighlightTier;
}

function findAssistantSourceElement(
  viewport: HTMLElement,
  environmentId: EnvironmentId,
  threadId: ThreadId,
  messageId: MessageId,
): HTMLElement | null {
  const candidates = viewport.querySelectorAll<HTMLElement>("[data-assistant-citation-source]");
  for (const element of candidates) {
    if (
      element.dataset.assistantCitationSource === messageId &&
      (element.dataset.assistantCitationEnvironment === undefined ||
        element.dataset.assistantCitationEnvironment === environmentId) &&
      (element.dataset.assistantCitationThread === undefined ||
        element.dataset.assistantCitationThread === threadId)
    ) {
      return element;
    }
  }
  return null;
}

function resolveQuestionRange(
  source: HTMLElement,
  question: Pick<
    InlineQuestionAnchorSummary,
    "anchorText" | "anchorStart" | "anchorEnd" | "anchorPrefix" | "anchorSuffix"
  >,
): Range | null {
  return resolveAssistantCitationRange(source, {
    text: question.anchorText,
    start: question.anchorStart,
    end: question.anchorEnd,
    prefix: question.anchorPrefix,
    suffix: question.anchorSuffix,
  });
}

function classifyHighlightTier(
  question: InlineQuestionAnchorSummary,
  activeQuestionId: InlineQuestionId | null,
): HighlightTier {
  if (question.id === activeQuestionId) return "active";
  if (question.unreadCount > 0) return "unread";
  if (question.activeGeneratingCount > 0 && question.completedCount === 0) return "generating";
  return "read";
}

function rangeContainsPoint(range: Range, x: number, y: number): boolean {
  const rects = range.getClientRects();
  for (const rect of rects) {
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      x >= rect.left - 2 &&
      x <= rect.right + 2 &&
      y >= rect.top - 2 &&
      y <= rect.bottom + 2
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Locates an inline question's live DOM highlight rectangle inside `viewport`, optionally scrolling
 * its source element into view first.
 */
export function locateInlineQuestionAnchorRect(input: {
  readonly viewport: HTMLElement | null;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly question: Pick<
    InlineQuestionAnchorSummary,
    "messageId" | "anchorText" | "anchorStart" | "anchorEnd" | "anchorPrefix" | "anchorSuffix"
  >;
  readonly scrollIntoView?: boolean | undefined;
}): { readonly rect: InlineQuestionAnchorRect | null; readonly matched: boolean } {
  const { viewport, environmentId, threadId, question, scrollIntoView } = input;
  if (!viewport) return { rect: null, matched: false };
  const source = findAssistantSourceElement(viewport, environmentId, threadId, question.messageId);
  if (!source) return { rect: null, matched: false };

  const range = resolveQuestionRange(source, question);
  if (range !== null) {
    if (scrollIntoView) {
      const container = range.startContainer;
      const targetEl = container.nodeType === 1 ? (container as Element) : container.parentElement;
      targetEl?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    return { rect: measureDomRangeRect(range), matched: true };
  }

  if (scrollIntoView) {
    source.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const box = source.getBoundingClientRect();
  return {
    rect:
      box.width > 0 || box.height > 0
        ? {
            viewport,
            top: box.top,
            bottom: Math.min(box.bottom, box.top + 32),
            left: box.left,
            right: box.right,
          }
        : null,
    matched: false,
  };
}

const HIGHLIGHT_TIERS: ReadonlyArray<HighlightTier> = ["read", "generating", "unread", "active"];

type OwnerRangesByTier = Record<HighlightTier, ReadonlyArray<Range>>;

/**
 * Shared per-Document highlight registry so multiple open chat timelines contribute and revoke
 * only their own ranges without overwriting another pane's CSS Custom Highlights (F16).
 */
const documentHighlightOwners = new WeakMap<Document, Map<symbol, OwnerRangesByTier>>();

function syncDocumentHighlights(doc: Document): void {
  const view = doc.defaultView;
  const registry = view?.CSS?.highlights;
  const HighlightCtor = view?.Highlight;
  if (!registry || typeof HighlightCtor !== "function") return;

  const owners = documentHighlightOwners.get(doc);
  for (const tier of HIGHLIGHT_TIERS) {
    const mergedRanges: Array<Range> = [];
    if (owners) {
      for (const ownerRanges of owners.values()) {
        for (const range of ownerRanges[tier]) {
          mergedRanges.push(range);
        }
      }
    }
    const name = HIGHLIGHT_NAMES[tier];
    if (mergedRanges.length > 0) {
      registry.set(name, new HighlightCtor(...mergedRanges));
    } else {
      registry.delete(name);
    }
  }
}

function setOwnerHighlightRanges(
  doc: Document,
  ownerId: symbol,
  rangesByTier: OwnerRangesByTier | null,
): void {
  let owners = documentHighlightOwners.get(doc);
  if (rangesByTier === null) {
    if (!owners) return;
    owners.delete(ownerId);
    if (owners.size === 0) {
      documentHighlightOwners.delete(doc);
    }
  } else {
    if (!owners) {
      owners = new Map();
      documentHighlightOwners.set(doc, owners);
    }
    owners.set(ownerId, rangesByTier);
  }
  syncDocumentHighlights(doc);
}

/** Keep the selected excerpt visible while focus is in the draft, even before the first question. */
export function highlightInlineQuestionDraft(range: Range) {
  const source = range.startContainer.parentElement?.closest("[data-assistant-citation-source]");
  if (!source) return;
  const owner = Symbol("inline-question-draft");
  source.setAttribute("data-inline-question-highlights", "");
  setOwnerHighlightRanges(source.ownerDocument, owner, {
    read: [],
    generating: [],
    unread: [],
    active: [range],
  });
  return () => {
    setOwnerHighlightRanges(source.ownerDocument, owner, null);
    source.removeAttribute("data-inline-question-highlights");
  };
}

export function InlineQuestionHighlights({
  viewport,
  environmentId,
  threadId,
  questions,
  activeQuestionId,
  onOpenQuestion,
  onOrphanedChange,
}: {
  readonly viewport: HTMLElement | null;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly questions: ReadonlyArray<InlineQuestionAnchorSummary>;
  readonly activeQuestionId: InlineQuestionId | null;
  readonly onOpenQuestion: (
    questionId: InlineQuestionId,
    anchorRect: InlineQuestionAnchorRect,
  ) => void;
  readonly onOrphanedChange?: ((orphanedIds: ReadonlyArray<InlineQuestionId>) => void) | undefined;
}) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs CSS Custom Highlights and click hit-testing against live Markdown DOM nodes
  useEffect(() => {
    if (!viewport) return;
    const doc = viewport.ownerDocument;
    const view = doc.defaultView;
    const ownerId = Symbol("bottega-iq-highlights");
    const visibleQuestions = questions.filter((question) => question.resolvedAt === null);

    const clearHighlights = () => {
      setOwnerHighlightRanges(doc, ownerId, null);
      viewport.removeAttribute("data-inline-question-highlights");
    };

    if (visibleQuestions.length === 0) {
      clearHighlights();
      onOrphanedChange?.([]);
      return;
    }

    let resolvedEntries: Array<ResolvedHighlightEntry> = [];
    let rafHandle: number | null = null;

    const recompute = () => {
      rafHandle = null;
      const nextEntries: Array<ResolvedHighlightEntry> = [];
      const orphaned: Array<InlineQuestionId> = [];

      const byTier: Record<HighlightTier, Array<Range>> = {
        read: [],
        generating: [],
        unread: [],
        active: [],
      };

      for (const question of visibleQuestions) {
        const source = findAssistantSourceElement(
          viewport,
          environmentId,
          threadId,
          question.messageId,
        );
        if (!source) continue;
        const range = resolveQuestionRange(source, question);
        if (range === null) {
          orphaned.push(question.id);
          continue;
        }
        const tier = classifyHighlightTier(question, activeQuestionId);
        nextEntries.push({ question, range, tier });
        byTier[tier].push(range);
      }

      resolvedEntries = nextEntries;
      onOrphanedChange?.(orphaned);

      const anyRange = HIGHLIGHT_TIERS.some((tier) => byTier[tier].length > 0);
      setOwnerHighlightRanges(doc, ownerId, anyRange ? byTier : null);
      if (anyRange) {
        viewport.setAttribute("data-inline-question-highlights", "true");
      } else {
        viewport.removeAttribute("data-inline-question-highlights");
      }
    };

    const scheduleRecompute = () => {
      if (rafHandle !== null || !view) return;
      rafHandle = view.requestAnimationFrame(recompute);
    };

    recompute();

    const observer = new MutationObserver(scheduleRecompute);
    observer.observe(viewport, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    const onClick = (event: globalThis.MouseEvent) => {
      if (event.button !== 0 || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "button, a, input, textarea, [role=button], [data-bottega-non-citation=true]",
        )
      ) {
        return;
      }
      const selection = view?.getSelection();
      if (selection && !selection.isCollapsed) return;

      // Prefer active, then unread, then generating, then narrower spans on overlapping ranges.
      const candidates = resolvedEntries
        .filter((entry) => rangeContainsPoint(entry.range, event.clientX, event.clientY))
        .toSorted((left, right) => {
          const leftLen = left.question.anchorEnd - left.question.anchorStart;
          const rightLen = right.question.anchorEnd - right.question.anchorStart;
          return leftLen - rightLen;
        });

      const hit = candidates[0];
      if (!hit) return;
      const rect = measureDomRangeRect(hit.range);
      if (rect === null) return;
      onOpenQuestion(hit.question.id, rect);
    };

    viewport.addEventListener("click", onClick);

    return () => {
      if (rafHandle !== null && view) {
        view.cancelAnimationFrame(rafHandle);
      }
      observer.disconnect();
      viewport.removeEventListener("click", onClick);
      clearHighlights();
    };
  }, [
    activeQuestionId,
    environmentId,
    onOpenQuestion,
    onOrphanedChange,
    questions,
    threadId,
    viewport,
  ]);

  return null;
}
