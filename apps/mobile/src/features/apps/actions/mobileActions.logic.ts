/**
 * [INPUT]: Bottega action card contracts and stream events.
 * [OUTPUT]: Pure stream reducer, scope key helpers, fallback/launch classifiers, effort formatting, and PREVIEW_REQUIRED error extraction for Mobile In-Place Action Cards.
 * [POS]: Unit-testable pure domain logic shared by mobile action RPC, store, card view, and composer sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { BottegaActionStreamEvent, BottegaActionView } from "@t3tools/contracts/bottega";
import * as Cause from "effect/Cause";

export interface ReducedMobileThreadActionState {
  readonly loaded: boolean;
  readonly actionsById: Readonly<Record<string, BottegaActionView>>;
}

export const EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE: ReducedMobileThreadActionState = {
  loaded: false,
  actionsById: {},
};

export function mobileActionScopeKey(environmentId: EnvironmentId, threadId: ThreadId): string {
  return `${environmentId}\u0000${threadId}`;
}

export function reduceMobileBottegaActionStreamEvent(
  state: ReducedMobileThreadActionState,
  event: BottegaActionStreamEvent,
): ReducedMobileThreadActionState {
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

export function isMobileActionScopedToThread(
  action: BottegaActionView | null | undefined,
  currentThreadId: ThreadId | null | undefined,
): action is BottegaActionView {
  if (!action || !currentThreadId) return false;
  return action.sourceThreadId === currentThreadId;
}

export function isMobileFallbackLaunchAction(action: BottegaActionView): boolean {
  return (
    action.kind === "send_to_thread" &&
    action.staleness.kind === "hard" &&
    typeof action.staleness.fallbackProjectId === "string" &&
    action.staleness.fallbackProjectId.length > 0
  );
}

export function isMobileLaunchLikeAction(action: BottegaActionView): boolean {
  return action.kind === "launch_thread" || isMobileFallbackLaunchAction(action);
}

export function defaultMobileActionMessageText(action: BottegaActionView): string {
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

export function defaultMobileActionLaunchTitle(action: BottegaActionView): string {
  if (action.payload.kind === "launch_thread") {
    return action.payload.title;
  }
  return action.label;
}

export function readMobileActionEffortOption(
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

export function formatMobileActionEffortLabel(
  modelSelection: BottegaActionView["targetModelSelection"],
): string | null {
  const effort = readMobileActionEffortOption(modelSelection);
  if (!effort) return null;
  if (effort.toLowerCase() === "xhigh") return "XHigh";
  return effort.charAt(0).toUpperCase() + effort.slice(1);
}

export interface ExtractedMobileActionRpcError {
  readonly code: string;
  readonly message: string;
  readonly action?: BottegaActionView | undefined;
}

export function extractMobileActionRpcError(
  cause: Cause.Cause<unknown>,
): ExtractedMobileActionRpcError | null {
  const raw = Cause.squash(cause);
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.code === "string" && typeof record.message === "string") {
    return {
      code: record.code,
      message: record.message,
      ...(typeof record.action === "object" && record.action !== null
        ? { action: record.action as BottegaActionView }
        : {}),
    };
  }
  if (typeof record.message === "string") {
    return { code: "UNKNOWN", message: record.message };
  }
  return null;
}
