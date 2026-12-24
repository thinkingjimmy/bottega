/**
 * [INPUT]: Shared client-runtime action-card helpers, HAST markdown elements, and shared action link parser.
 * [OUTPUT]: Re-exported shared client-runtime helpers plus Web-specific HAST standalone-action detectors and timeline run-index lookup.
 * [POS]: Web/Desktop pure logic module for In-Place Action Cards (`apps/web/src/bottega/actions/*`).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RunId } from "@t3tools/contracts/baseSchemas";
import { parseBottegaActionHref } from "@t3tools/shared/bottega/actionLinks";
import type { Element as HastElement, ElementContent as HastElementContent } from "hast";

import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

export {
  actionScopeKey,
  applyActionModelReasoningValue,
  bottegaActionComposerResetKey,
  buildDefaultActionModelSelection,
  capInitialLaunchRuntimeMode,
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  formatActionEffortLabel,
  formatActionMarkdownCopy,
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

export interface ExtractedHastActionLink {
  readonly actionId: string;
  readonly href: string;
  readonly fallbackLabel: string;
}

export function hastActionPlainText(node: HastElementContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  if (node.type === "element") {
    return node.children.map(hastActionPlainText).join("");
  }
  return "";
}

/**
 * Checks whether a `<p>` or `<li>` HAST element consists solely of 1-2 Bottega action anchors
 * separated only by whitespace or light punctuation. Mixed sentences return `null` so they stay inline.
 */
export function extractStandaloneActionLinksFromHast(
  node: HastElement | undefined,
): ReadonlyArray<ExtractedHastActionLink> | null {
  if (!node || (node.tagName !== "p" && node.tagName !== "li")) return null;
  const found: ExtractedHastActionLink[] = [];
  let pendingText = "";
  for (const child of node.children) {
    if (child.type === "text") {
      if (found.length === 0) {
        if (child.value.trim().length > 0) return null;
      } else {
        pendingText += child.value;
      }
      continue;
    }
    if (child.type === "element" && child.tagName === "a") {
      if (found.length > 0 && !/^[\s·•|,/]*$/.test(pendingText)) return null;
      pendingText = "";
      const href = typeof child.properties?.href === "string" ? child.properties.href : "";
      const parsed = parseBottegaActionHref(href);
      if (!parsed) return null;
      const fallbackLabel = hastActionPlainText(child).trim() || parsed.actionId;
      found.push({
        actionId: parsed.actionId,
        href,
        fallbackLabel,
      });
      continue;
    }
    return null;
  }
  if (pendingText.trim().length > 0) return null;
  if (found.length === 0 || found.length > 2) return null;
  return found;
}

export function isStandaloneActionHastElement(node: HastElement): boolean {
  return extractStandaloneActionLinksFromHast(node) !== null;
}

/**
 * Locates the timeline row index for a follow-up action's `targetRunId`, preferring the run's
 * latest assistant message and falling back to any row tagged with that run.
 */
export function findTimelineRowIndexForRun(
  rows: ReadonlyArray<MessagesTimelineRow>,
  runId: RunId | null | undefined,
): number {
  if (!runId) return -1;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.kind === "message" && row.message.role === "assistant" && row.message.runId === runId) {
      return index;
    }
  }
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.kind === "message" && row.message.runId === runId) return index;
    if ((row.kind === "turn-fold" || row.kind === "attempt-fold") && row.runId === runId) {
      return index;
    }
    if (row.kind === "work-toggle" && row.runId === runId) return index;
  }
  return -1;
}
