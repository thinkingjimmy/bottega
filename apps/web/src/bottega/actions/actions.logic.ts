/**
 * [INPUT]: Bottega action card contracts, HAST markdown elements, and shared action link parser.
 * [OUTPUT]: Pure state reducers, HAST standalone-action detectors, scope verification, copy-text formatters, and PREVIEW_REQUIRED error extractors.
 * [POS]: Unit-testable pure logic module for Web/Desktop In-Place Action Cards (`apps/web/src/bottega/actions/*`).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionStreamEvent, BottegaActionView } from "@t3tools/contracts/bottega";
import { parseBottegaActionHref } from "@t3tools/shared/bottega/actionLinks";
import * as Cause from "effect/Cause";
import type { Element as HastElement, ElementContent as HastElementContent } from "hast";

export interface ReducedThreadActionState {
  readonly loaded: boolean;
  readonly actionsById: Readonly<Record<string, BottegaActionView>>;
}

export const EMPTY_REDUCED_THREAD_ACTION_STATE: ReducedThreadActionState = {
  loaded: false,
  actionsById: {},
};

export function actionScopeKey(environmentId: EnvironmentId, threadId: ThreadId): string {
  return `${environmentId}\u0000${threadId}`;
}

export function reduceBottegaActionStreamEvent(
  state: ReducedThreadActionState,
  event: BottegaActionStreamEvent,
): ReducedThreadActionState {
  if (event.kind === "snapshot") {
    const next: Record<string, BottegaActionView> = {};
    for (const action of event.actions) {
      next[action.actionId] = action;
    }
    return { loaded: true, actionsById: next };
  }
  if (event.kind === "upsert") {
    return {
      loaded: true,
      actionsById: {
        ...state.actionsById,
        [event.action.actionId]: event.action,
      },
    };
  }
  if (event.actionIds.length === 0) return state;
  const next = { ...state.actionsById };
  let changed = false;
  for (const id of event.actionIds) {
    if (id in next) {
      delete next[id];
      changed = true;
    }
  }
  return changed ? { ...state, actionsById: next } : state;
}

export function isActionScopedToThread(
  action: BottegaActionView | null | undefined,
  currentThreadId: ThreadId | null | undefined,
): action is BottegaActionView {
  if (!action || !currentThreadId) return false;
  return action.sourceThreadId === currentThreadId;
}

export function isFallbackLaunchAction(action: BottegaActionView): boolean {
  return (
    action.kind === "send_to_thread" &&
    action.staleness.kind === "hard" &&
    typeof action.staleness.fallbackProjectId === "string" &&
    action.staleness.fallbackProjectId.length > 0
  );
}

export function isLaunchLikeAction(action: BottegaActionView): boolean {
  return action.kind === "launch_thread" || isFallbackLaunchAction(action);
}

export function defaultActionMessageText(action: BottegaActionView): string {
  switch (action.payload.kind) {
    case "followup_prompt":
      return action.payload.prompt;
    case "send_to_thread":
    case "launch_thread":
      return action.payload.message;
    case "open_target":
      return "";
  }
}

export function defaultActionLaunchTitle(action: BottegaActionView): string {
  if (action.payload.kind === "launch_thread") {
    return action.payload.title;
  }
  return action.label;
}

export function formatActionMarkdownCopy(action: BottegaActionView): string {
  const parts: string[] = [];
  if (action.resolvedTarget.projectName) {
    parts.push(action.resolvedTarget.projectName);
  }
  const secondary =
    action.resolvedTarget.threadTitle ??
    action.resolvedTarget.artifactTitle ??
    action.resolvedTarget.tableName ??
    null;
  if (secondary) {
    parts.push(secondary);
  }
  if (parts.length === 0) return action.label;
  return `${action.label} (${parts.join(" · ")})`;
}

export function readActionEffortOption(
  modelSelection: BottegaActionView["targetModelSelection"],
): string | null {
  const options = modelSelection?.options;
  if (!Array.isArray(options)) return null;
  const entry = options.find(
    (opt) => opt.id === "reasoningEffort" || opt.id === "effort" || opt.id === "thought_level",
  );
  return typeof entry?.value === "string" && entry.value.trim().length > 0
    ? entry.value.trim()
    : null;
}

export function formatActionEffortLabel(
  modelSelection: BottegaActionView["targetModelSelection"],
): string | null {
  const trimmed = readActionEffortOption(modelSelection);
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "xhigh") return "XHigh";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export interface ExtractedHastActionLink {
  readonly actionId: string;
  readonly href: string;
  readonly fallbackLabel: string;
}

function hastPlainText(node: HastElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type === "element") {
    return node.children.map(hastPlainText).join("");
  }
  return "";
}

/**
 * Checks whether a `<p>` or `<li>` HAST element consists solely of 1-2 Bottega action anchors
 * separated only by whitespace. Mixed sentences return `null` so they stay inline.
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
      const fallbackLabel = hastPlainText(child).trim() || parsed.actionId;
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

export interface ParsedActionRpcError {
  readonly code: string;
  readonly message: string;
  readonly action?: BottegaActionView | undefined;
}

function inspectErrorObject(candidate: unknown): ParsedActionRpcError | null {
  if (typeof candidate !== "object" || candidate === null) return null;
  const record = candidate as Record<string, unknown>;
  if (
    record._tag === "BottegaActionError" &&
    typeof record.code === "string" &&
    typeof record.message === "string"
  ) {
    return {
      code: record.code,
      message: record.message,
      action:
        typeof record.action === "object" && record.action !== null
          ? (record.action as BottegaActionView)
          : undefined,
    };
  }
  if (typeof record.code === "string" && typeof record.message === "string") {
    if (
      record.code === "PREVIEW_REQUIRED" ||
      record.code === "PAYLOAD_DIGEST_MISMATCH" ||
      record.code === "TARGET_UNAVAILABLE" ||
      record.code === "TARGET_FENCED" ||
      record.code === "FORBIDDEN" ||
      record.code === "ALREADY_EXECUTING" ||
      record.code === "ALREADY_DONE" ||
      record.code === "NOT_FOUND" ||
      record.code === "INVALID_REQUEST"
    ) {
      return {
        code: record.code,
        message: record.message,
        action:
          typeof record.action === "object" && record.action !== null
            ? (record.action as BottegaActionView)
            : undefined,
      };
    }
  }
  return null;
}

/**
 * Extracts a structured `BottegaActionError` (including `PREVIEW_REQUIRED` + authoritative `action`
 * payload) from an Effect/RPC failure or wrapped cause.
 */
export function extractBottegaActionRpcError(error: unknown): ParsedActionRpcError | null {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === null || current === undefined || seen.has(current)) continue;
    seen.add(current);
    const direct = inspectErrorObject(current);
    if (direct) return direct;
    if (Cause.isCause(current)) {
      queue.push(Cause.squash(current));
    }
    if (typeof current === "object") {
      const obj = current as Record<string, unknown>;
      if (Array.isArray(obj.reasons)) queue.push(...obj.reasons);
      if ("error" in obj) queue.push(obj.error);
      if ("cause" in obj) queue.push(obj.cause);
      if ("failure" in obj) queue.push(obj.failure);
      if ("defect" in obj) queue.push(obj.defect);
    }
  }
  return null;
}
