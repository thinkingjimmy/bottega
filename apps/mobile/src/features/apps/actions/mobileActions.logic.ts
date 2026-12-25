/**
 * [INPUT]: Shared client-runtime action-card helpers, Codex artifact template splitter, and Bottega action link splitter.
 * [OUTPUT]: Re-exported shared client-runtime logic plus Mobile-specific block segmentation (`splitMobileAssistantActionSegments`) and feed run-index lookup (`findMobileFeedRowIndexForRun`).
 * [POS]: Mobile pure domain logic shared by `ThreadFeed.tsx`, `assistantCitationSelection.ts`, and mobile action card components.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RunId } from "@t3tools/contracts/baseSchemas";
import {
  splitBottegaActionMarkdown,
  type BottegaActionMarkdownSegment,
} from "@t3tools/shared/bottega/actionLinks";
import type { CodexArtifactTemplate } from "@t3tools/shared/codexArtifactTemplates";
import { splitCodexArtifactTemplateMarkdown } from "@t3tools/shared/codexMarkdownDirectives";

import type { GroupedThreadFeedRow } from "../../threads/pending-thread-feed";

export {
  actionScopeKey,
  applyActionModelReasoningValue,
  bottegaActionComposerResetKey,
  buildDefaultActionModelSelection,
  capInitialLaunchRuntimeMode,
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  formatActionEffortLabel,
  initialMessageForAction,
  initialTitleForAction,
  isActionScopedToThread,
  isBottegaActionHardUnrecoverable,
  isFallbackLaunchCandidate,
  isLaunchLikeAction,
  reduceBottegaActionStreamEvent,
  resolveActionModelReasoningState,
  resolveBottegaActionActivationPlan,
  type ActionModelReasoningState,
  type BottegaActionActivationPlan,
  type ExtractedBottegaActionError,
  type ReducedThreadActionState,
} from "@t3tools/client-runtime/bottega/action-cards";

export type MobileAssistantActionSegment =
  | {
      readonly kind: "artifact-template";
      readonly sourceOffset: number;
      readonly template: CodexArtifactTemplate;
    }
  | BottegaActionMarkdownSegment;

/**
 * Shared block-level segmentation used by both `ThreadFeed.tsx` and `assistantCitationSelection.ts`
 * so standalone Bottega action cards stay identically indexed for rendering and citations.
 */
export function splitMobileAssistantActionSegments(
  markdown: string,
): ReadonlyArray<MobileAssistantActionSegment> {
  return splitCodexArtifactTemplateMarkdown(markdown).flatMap<MobileAssistantActionSegment>(
    (segment) =>
      segment.kind === "markdown"
        ? splitBottegaActionMarkdown(segment.markdown).map((part) => ({
            ...part,
            sourceOffset: segment.sourceOffset + part.sourceOffset,
          }))
        : [segment],
  );
}

/**
 * Locates the mobile feed row index for a follow-up action's `targetRunId`, preferring the run's
 * latest assistant message and falling back to any row tagged with that run.
 */
export function findMobileFeedRowIndexForRun(
  rows: ReadonlyArray<GroupedThreadFeedRow>,
  runId: RunId | null | undefined,
): number {
  if (!runId) return -1;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.type === "message" && row.message.role === "assistant" && row.message.runId === runId) {
      return index;
    }
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.type === "message" && row.message.runId === runId) return index;
    if (
      (row.type === "run-fold" ||
        row.type === "activity-group" ||
        row.type === "work-toggle" ||
        row.type === "thinking") &&
      row.runId === runId
    ) {
      return index;
    }
  }
  return -1;
}
