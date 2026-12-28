/**
 * [INPUT]: Minimap inline-question click targets (`question`, optional loaded `turnItem`), timeline viewport/scroll/history hooks, and `locateInlineQuestionAnchorRect`.
 * [OUTPUT]: `openInlineQuestionFromMinimap` helper that scrolls or loads older history (`onLoadEarlier`), polls across animation frames for the mounted highlight range, and opens the Scheme B overlay at the resolved rect or safe viewport fallback.
 * [POS]: Bottega navigation & positioning helper extracted out of inherited `MessagesTimeline.tsx` (F14/F20).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { InlineQuestionAnchorSummary, InlineQuestionId } from "@t3tools/contracts/bottega";

import type { TimelineMinimapItem } from "~/components/chat/timelineMinimapItems";

import { locateInlineQuestionAnchorRect } from "./InlineQuestionHighlights";
import type { InlineQuestionAnchorRect } from "./useInlineQuestions";

export interface OpenInlineQuestionFromMinimapInput {
  readonly question: InlineQuestionAnchorSummary;
  readonly turnItem: TimelineMinimapItem | null;
  readonly viewport: HTMLElement | null;
  readonly threadRef: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
  } | null;
  readonly scrollToMinimapRow: (rowIndex: number) => void;
  readonly historyControls?:
    | {
        readonly hasMoreHistory: boolean;
        readonly onLoadEarlier: (messageId?: MessageId) => void;
      }
    | null
    | undefined;
  readonly onOpenQuestion: (
    questionId: InlineQuestionId,
    anchorRect: InlineQuestionAnchorRect,
  ) => void;
}

const LOADED_MAX_ATTEMPTS = 4;
const UNLOADED_MAX_ATTEMPTS = 12;

export function openInlineQuestionFromMinimap(input: OpenInlineQuestionFromMinimapInput): void {
  const {
    question,
    turnItem,
    viewport,
    threadRef,
    scrollToMinimapRow,
    historyControls,
    onOpenQuestion,
  } = input;

  let triggeredHistoryLoad = false;
  if (turnItem !== null) {
    scrollToMinimapRow(turnItem.rowIndex);
  } else if (historyControls?.hasMoreHistory) {
    triggeredHistoryLoad = true;
    historyControls.onLoadEarlier(question.messageId);
  }

  const maxAttempts = triggeredHistoryLoad ? UNLOADED_MAX_ATTEMPTS : LOADED_MAX_ATTEMPTS;
  const view = viewport?.ownerDocument.defaultView;

  const openAtLocatedRect = (attempt: number) => {
    if (threadRef !== null) {
      const located = locateInlineQuestionAnchorRect({
        viewport,
        environmentId: threadRef.environmentId,
        threadId: threadRef.threadId,
        question,
        scrollIntoView: true,
      });
      if (located.rect !== null) {
        onOpenQuestion(question.id, located.rect);
        return;
      }
    }
    if (attempt < maxAttempts && view !== null && view !== undefined) {
      view.requestAnimationFrame(() => openAtLocatedRect(attempt + 1));
      return;
    }
    const box = viewport?.getBoundingClientRect();
    onOpenQuestion(
      question.id,
      box && viewport
        ? {
            viewport,
            top: box.top + 120,
            bottom: box.top + 144,
            left: box.left + 80,
            right: box.left + 320,
          }
        : { top: 160, bottom: 184, left: 240, right: 480 },
    );
  };

  if (view !== null && view !== undefined) {
    view.requestAnimationFrame(() => openAtLocatedRect(0));
  } else {
    openAtLocatedRect(maxAttempts);
  }
}
