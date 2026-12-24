/**
 * [INPUT]: BottegaActionView, BottegaActionStreamEvent, ModelSelection, ServerProvider catalogs, and shared model option descriptor helpers.
 * [OUTPUT]: Shared cross-client reducer, scope/activation helpers, Effect RPC error extractor, safe launch mode cap, composer reset key, and provider-agnostic reasoning option helpers for Web and Mobile action cards.
 * [POS]: Shared client-runtime logic module for Bottega In-Place Action Cards (`@t3tools/client-runtime/bottega/action-cards`).
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  BottegaActionErrorCode,
  BottegaActionStreamEvent,
  BottegaActionView,
} from "@t3tools/contracts/bottega";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  buildProviderOptionSelectionsFromDescriptors,
  getProviderOptionCurrentLabel,
  getProviderOptionDescriptors,
  withImplicitFastModeDefault,
} from "@t3tools/shared/model";
import * as Cause from "effect/Cause";

import {
  getDescriptorStringValue,
  isReasoningSelect,
  replaceDescriptorCurrentValue,
} from "../modelTraits.ts";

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

export function isActionScopedToThread(
  action: BottegaActionView | null | undefined,
  currentThreadId: ThreadId | null | undefined,
): action is BottegaActionView {
  if (!action || !currentThreadId) return false;
  return action.sourceThreadId === currentThreadId;
}

export interface ExtractedBottegaActionError {
  readonly code: BottegaActionErrorCode;
  readonly message: string;
  readonly action?: BottegaActionView | undefined;
}

const KNOWN_ACTION_ERROR_CODES = new Set<BottegaActionErrorCode>([
  "PREVIEW_REQUIRED",
  "NOT_FOUND",
  "FORBIDDEN",
  "INVALID_REQUEST",
  "PAYLOAD_DIGEST_MISMATCH",
  "ALREADY_EXECUTING",
  "ALREADY_DONE",
  "TARGET_UNAVAILABLE",
  "TARGET_FENCED",
  "INTERNAL_ERROR",
]);

function isBottegaActionErrorLike(value: unknown): value is {
  readonly _tag?: string;
  readonly code: BottegaActionErrorCode;
  readonly message: string;
  readonly action?: BottegaActionView | undefined;
} {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    KNOWN_ACTION_ERROR_CODES.has(candidate.code as BottegaActionErrorCode) &&
    typeof candidate.message === "string"
  );
}

/**
 * Unwraps a `BottegaActionError` from Effect RPC `Cause` / wrapped error structures so Web and
 * Mobile can react to `PREVIEW_REQUIRED` (with fresh target metadata) and typed failure codes.
 */
export function extractBottegaActionRpcError(error: unknown): ExtractedBottegaActionError | null {
  const queue: unknown[] = [error];
  const visited = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === null || current === undefined || visited.has(current)) continue;
    visited.add(current);
    if (isBottegaActionErrorLike(current)) {
      return {
        code: current.code,
        message: current.message,
        ...(current.action !== undefined ? { action: current.action } : {}),
      };
    }
    if (Cause.isCause(current)) {
      queue.push(Cause.squash(current));
    }
    if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (Array.isArray(record.reasons)) {
        for (const reason of record.reasons) {
          queue.push(reason);
        }
      }
      for (const key of ["error", "cause", "defect", "failure", "reason", "data"] as const) {
        if (record[key] !== undefined) {
          queue.push(record[key]);
        }
      }
    }
  }
  return null;
}

/**
 * Pure reducer for `bottega.actions.subscribe` stream events shared by Web and Mobile stores.
 */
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

export function isFallbackLaunchCandidate(action: BottegaActionView): boolean {
  return (
    action.kind === "send_to_thread" &&
    action.staleness.kind === "hard" &&
    typeof action.staleness.fallbackProjectId === "string" &&
    action.staleness.fallbackProjectId.length > 0
  );
}

export function isLaunchLikeAction(action: BottegaActionView): boolean {
  return action.kind === "launch_thread" || isFallbackLaunchCandidate(action);
}

/**
 * Returns true when an action cannot be executed or recovered via fallback launch, including
 * hard-stale `open_target` actions whose destination thread, artifact, or project is unavailable.
 */
export function isBottegaActionHardUnrecoverable(action: BottegaActionView): boolean {
  return action.staleness.kind === "hard" && !isFallbackLaunchCandidate(action);
}

export type BottegaActionActivationPlan =
  | "noop"
  | "navigate_receipt"
  | "navigate_local"
  | "open_preview"
  | "execute_direct";

/**
 * Shared activation plan for standalone cards and inline links: completed actions open receipts,
 * hard-stale unrecoverable actions no-op, and read-only `open_target` navigates locally.
 */
export function resolveBottegaActionActivationPlan(
  action: BottegaActionView | null | undefined,
  canOperateHost: boolean,
): BottegaActionActivationPlan {
  if (!action) return "noop";
  if (action.status === "done") return "navigate_receipt";
  if (action.status === "executing") return "noop";
  if (isBottegaActionHardUnrecoverable(action)) return "noop";
  if (action.kind === "open_target") {
    return canOperateHost ? "execute_direct" : "navigate_local";
  }
  if (!canOperateHost) return "noop";
  if (action.requiresPreview || action.status === "failed") {
    return "open_preview";
  }
  return "execute_direct";
}

/**
 * Never default a newly created or fallback-launched thread to `auto` or `full-access` unless
 * the human explicitly raises the permission control in H1.
 */
export function capInitialLaunchRuntimeMode(mode: RuntimeMode | null | undefined): RuntimeMode {
  if (mode === "approval-required") return "approval-required";
  return "auto-accept-edits";
}

/**
 * Key that forces H1 / Mobile Sheet launch controls to reset whenever the action identity,
 * destination, payload digest, or fallback-launch transition changes (preventing an archived
 * full-access target from seeding a new full-access thread without explicit user selection).
 */
export function bottegaActionComposerResetKey(action: BottegaActionView): string {
  const isFallback = isFallbackLaunchCandidate(action);
  const targetId = isFallback
    ? (action.staleness.fallbackProjectId ?? "")
    : (action.resolvedTarget.threadId ?? action.resolvedTarget.projectId ?? "");
  return `${action.actionId}:${isFallback ? "fallback" : action.kind}:${targetId}:${action.payloadDigest}`;
}

export function initialMessageForAction(action: BottegaActionView): string {
  switch (action.payload.kind) {
    case "send_to_thread":
    case "launch_thread":
      return action.payload.message;
    case "followup_prompt":
      return action.payload.prompt;
    case "open_target":
      return "";
  }
}

export function initialTitleForAction(action: BottegaActionView): string {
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

export function formatActionEffortLabel(
  modelSelection: BottegaActionView["targetModelSelection"],
): string | null {
  const options = modelSelection?.options;
  if (!Array.isArray(options)) return null;
  const entry = options.find(
    (opt) => opt.id === "reasoningEffort" || opt.id === "effort" || opt.id === "thought_level",
  );
  const trimmed = typeof entry?.value === "string" ? entry.value.trim() : "";
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "xhigh") return "XHigh";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export interface ActionModelReasoningState {
  readonly descriptors: ReadonlyArray<ProviderOptionDescriptor>;
  readonly reasoningDescriptor: Extract<ProviderOptionDescriptor, { type: "select" }> | null;
  readonly selectableOptions: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly currentValue: string | null;
  readonly currentLabel: string | null;
}

/**
 * Resolves the provider-native reasoning control for a model selection using real
 * `optionDescriptors` (handling `reasoningEffort`, `effort`, `thought_level`, etc.) and hiding
 * the control when the model exposes fewer than two selectable reasoning values.
 */
export function resolveActionModelReasoningState(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection | null,
): ActionModelReasoningState {
  if (!selection) {
    return {
      descriptors: [],
      reasoningDescriptor: null,
      selectableOptions: [],
      currentValue: null,
      currentLabel: null,
    };
  }
  const provider = providers.find((entry) => entry.instanceId === selection.instanceId);
  const model = provider?.models.find((entry) => entry.slug === selection.model);
  if (!model?.capabilities) {
    return {
      descriptors: [],
      reasoningDescriptor: null,
      selectableOptions: [],
      currentValue: null,
      currentLabel: null,
    };
  }
  const descriptors = getProviderOptionDescriptors({
    caps: model.capabilities,
    selections: withImplicitFastModeDefault(model.capabilities, selection.options),
  });
  const reasoningDescriptor = descriptors.find(isReasoningSelect) ?? null;
  const filteredOptions = reasoningDescriptor
    ? reasoningDescriptor.options.filter(
        (option) => !reasoningDescriptor.promptInjectedValues?.includes(option.id),
      )
    : [];
  const selectable = reasoningDescriptor && filteredOptions.length > 1 ? reasoningDescriptor : null;
  const currentValue = getDescriptorStringValue(selectable, selection);
  const currentLabel = selectable
    ? (getProviderOptionCurrentLabel(selectable, selection) ?? null)
    : null;
  return {
    descriptors,
    reasoningDescriptor: selectable,
    selectableOptions: selectable ? filteredOptions : [],
    currentValue,
    currentLabel,
  };
}

/**
 * Builds a clean `ModelSelection` when switching to another model, resetting stale provider
 * options from the previous model and preserving the new model's provider defaults.
 */
export function buildDefaultActionModelSelection(
  providers: ReadonlyArray<ServerProvider>,
  instanceId: ModelSelection["instanceId"],
  modelSlug: string,
): ModelSelection {
  const model = providers
    .find((entry) => entry.instanceId === instanceId)
    ?.models.find((entry) => entry.slug === modelSlug);
  if (!model?.capabilities) {
    return { instanceId, model: modelSlug };
  }
  const descriptors = getProviderOptionDescriptors({
    caps: model.capabilities,
    selections: withImplicitFastModeDefault(model.capabilities, undefined),
  });
  const options = buildProviderOptionSelectionsFromDescriptors(descriptors);
  return options && options.length > 0
    ? { instanceId, model: modelSlug, options }
    : { instanceId, model: modelSlug };
}

/**
 * Applies a reasoning option choice using the model's real descriptor ID while preserving any
 * sibling provider option defaults.
 */
export function applyActionModelReasoningValue(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection,
  nextValue: string,
): ModelSelection {
  const state = resolveActionModelReasoningState(providers, selection);
  if (!state.reasoningDescriptor) return selection;
  const nextDescriptors = replaceDescriptorCurrentValue(
    state.descriptors,
    state.reasoningDescriptor.id,
    nextValue,
  );
  const options = buildProviderOptionSelectionsFromDescriptors(nextDescriptors);
  return options && options.length > 0
    ? { instanceId: selection.instanceId, model: selection.model, options }
    : { instanceId: selection.instanceId, model: selection.model };
}
