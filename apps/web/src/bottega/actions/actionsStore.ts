/**
 * [INPUT]: Live stream-reduced action scopes (`actionsRpc.ts`), Effect Atom registry, timeline revealers, and user execution commands.
 * [OUTPUT]: Reactive store hooks for scoped action cards, H1 dialog modal state, per-pane timeline run revealers, optimistic/TOCTOU cache updates, and unified activation/execution/navigation actions.
 * [POS]: Shared reactive state layer connecting `ChatInlineActionCard`, `ActionComposerDialog`, and `MessagesTimeline`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type BottegaActionExecuteInput,
  type BottegaActionExecutionResult,
  type BottegaActionLaunchOptions,
  type BottegaActionView,
} from "@t3tools/contracts/bottega";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { useEffect, type RefObject } from "react";

import {
  TIMELINE_MINIMAP_TARGET_OFFSET,
  type MessagesTimelineRow,
} from "~/components/chat/MessagesTimeline.logic";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";

import {
  actionScopeKey,
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  findTimelineRowIndexForRun,
  initialMessageForAction,
  initialTitleForAction,
  isActionScopedToThread,
  resolveBottegaActionActivationPlan,
  type ReducedThreadActionState,
} from "./actions.logic";
import { actionsExecute, actionsSubscribe } from "./actionsRpc";

export interface ActionCardsStoreSnapshot {
  readonly scopes: Readonly<Record<string, ReducedThreadActionState>>;
}

const EMPTY_ACTION_CARDS_STORE: ActionCardsStoreSnapshot = {
  scopes: {},
};

export interface ActiveActionComposerState {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly actionId: string;
  readonly draftMessage: string;
  readonly draftTitle: string;
  readonly previewReason?: string | undefined;
  readonly reviewedTargetRuntimeMode: RuntimeMode | null;
  readonly confirmationRevision: number;
}

export const actionCardsStoreAtom = Atom.make<ActionCardsStoreSnapshot>(
  EMPTY_ACTION_CARDS_STORE,
).pipe(Atom.keepAlive, Atom.withLabel("bottega:actions:store"));

export const activeActionComposerAtom = Atom.make<ActiveActionComposerState | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("bottega:actions:active-composer"),
);

/** Remembers unsent user edits when retrying a failed action so text is never lost. */
const preservedDraftsByActionKey = new Map<
  string,
  { readonly draftMessage: string; readonly draftTitle: string }
>();

let nextConfirmationRevision = 1;

/** Per-pane timeline run revealers keyed by `routeThreadKey` (`${environmentId}:${threadId}`). */
const runRevealersByThreadKey = new Map<
  string,
  Set<(runId: RunId | null | undefined) => boolean>
>();

function registerBottegaActionRunRevealer(
  routeThreadKey: string,
  reveal: (runId: RunId | null | undefined) => boolean,
): () => void {
  let set = runRevealersByThreadKey.get(routeThreadKey);
  if (!set) {
    set = new Set();
    runRevealersByThreadKey.set(routeThreadKey, set);
  }
  set.add(reveal);
  return () => {
    const current = runRevealersByThreadKey.get(routeThreadKey);
    if (!current) return;
    current.delete(reveal);
    if (current.size === 0) {
      runRevealersByThreadKey.delete(routeThreadKey);
    }
  };
}

function revealBottegaActionRun(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  runId: RunId | null | undefined,
): boolean {
  const key = scopedThreadKey(scopeThreadRef(environmentId, threadId));
  const revealers = runRevealersByThreadKey.get(key);
  if (!revealers || revealers.size === 0) return false;
  let revealed = false;
  for (const reveal of revealers) {
    if (reveal(runId)) {
      revealed = true;
    }
  }
  return revealed;
}

/**
 * Registers the mounted `MessagesTimeline` instance so `"View reply"` scrolls the source thread's
 * own virtualized list to `result.targetRunId` (even across split panes).
 */
export function useBottegaActionRunRevealer(
  routeThreadKey: string,
  rows: ReadonlyArray<MessagesTimelineRow>,
  listRef: RefObject<LegendListRef | null>,
): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this pane's virtualized timeline so follow-up receipts reveal their reply row
  useEffect(() => {
    return registerBottegaActionRunRevealer(routeThreadKey, (runId) => {
      const list = listRef.current;
      if (!list || rows.length === 0) return false;
      const runIndex = findTimelineRowIndexForRun(rows, runId);
      const targetIndex = runIndex >= 0 ? runIndex : rows.length - 1;
      void list.scrollToIndex({
        index: targetIndex,
        animated: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        viewOffset: TIMELINE_MINIMAP_TARGET_OFFSET,
      });
      return true;
    });
  }, [routeThreadKey, rows, listRef]);
}

export function syncThreadActionsScope(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  reduced: ReducedThreadActionState,
): void {
  const key = actionScopeKey(environmentId, threadId);
  const current = appAtomRegistry.get(actionCardsStoreAtom);
  appAtomRegistry.set(actionCardsStoreAtom, {
    scopes: {
      ...current.scopes,
      [key]: reduced,
    },
  });
}

function upsertActionCardInStore(environmentId: EnvironmentId, action: BottegaActionView): void {
  const key = actionScopeKey(environmentId, action.sourceThreadId);
  const current = appAtomRegistry.get(actionCardsStoreAtom);
  const existing = current.scopes[key] ?? EMPTY_REDUCED_THREAD_ACTION_STATE;
  appAtomRegistry.set(actionCardsStoreAtom, {
    scopes: {
      ...current.scopes,
      [key]: {
        loaded: true,
        actionsById: {
          ...existing.actionsById,
          [action.actionId]: action,
        },
      },
    },
  });
}

export function openActionComposerDialog(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly action: BottegaActionView;
  readonly previewReason?: string | undefined;
}): void {
  const draftKey = `${input.environmentId}:${input.action.actionId}`;
  const preserved = preservedDraftsByActionKey.get(draftKey);
  nextConfirmationRevision += 1;
  appAtomRegistry.set(activeActionComposerAtom, {
    environmentId: input.environmentId,
    threadId: input.threadId,
    actionId: input.action.actionId,
    draftMessage: preserved?.draftMessage ?? initialMessageForAction(input.action),
    draftTitle: preserved?.draftTitle ?? initialTitleForAction(input.action),
    ...(input.previewReason ? { previewReason: input.previewReason } : {}),
    reviewedTargetRuntimeMode: input.action.targetRuntimeMode,
    confirmationRevision: nextConfirmationRevision,
  });
}

export function acknowledgeActiveActionComposerPermissions(nextMode: RuntimeMode | null): void {
  const current = appAtomRegistry.get(activeActionComposerAtom);
  if (!current) return;
  nextConfirmationRevision += 1;
  appAtomRegistry.set(activeActionComposerAtom, {
    ...current,
    reviewedTargetRuntimeMode: nextMode,
    previewReason: undefined,
    confirmationRevision: nextConfirmationRevision,
  });
}

export function closeActionComposerDialog(): void {
  appAtomRegistry.set(activeActionComposerAtom, null);
}

export function updateActiveActionComposerDraft(patch: {
  readonly draftMessage?: string | undefined;
  readonly draftTitle?: string | undefined;
}): void {
  const current = appAtomRegistry.get(activeActionComposerAtom);
  if (!current) return;
  const next: ActiveActionComposerState = {
    ...current,
    ...(patch.draftMessage !== undefined ? { draftMessage: patch.draftMessage } : {}),
    ...(patch.draftTitle !== undefined ? { draftTitle: patch.draftTitle } : {}),
  };
  preservedDraftsByActionKey.set(`${current.environmentId}:${current.actionId}`, {
    draftMessage: next.draftMessage,
    draftTitle: next.draftTitle,
  });
  appAtomRegistry.set(activeActionComposerAtom, next);
}

function clearPreservedActionDraft(environmentId: EnvironmentId, actionId: string): void {
  preservedDraftsByActionKey.delete(`${environmentId}:${actionId}`);
}

const activeScopeSubscribers = new Map<string, { count: number; unmount: () => void }>();

/**
 * Reference-counted live subscription per `(environmentId, threadId)` so multiple cards in the
 * same message share one WebSocket subscription and update in real time across devices/tabs.
 */
function useThreadActionsSubscription(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds a ref-counted WS action subscription for this thread scope while mounted
  useEffect(() => {
    if (!environmentId || !threadId) return;
    const key = actionScopeKey(environmentId, threadId);
    const existing = activeScopeSubscribers.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      const atom = actionsSubscribe({ environmentId, input: { threadId } });
      const unsubscribe = appAtomRegistry.subscribe(
        atom,
        (result) => {
          if (result._tag === "Success") {
            syncThreadActionsScope(environmentId, threadId, result.value);
          }
        },
        { immediate: true },
      );
      activeScopeSubscribers.set(key, { count: 1, unmount: unsubscribe });
    }

    return () => {
      const entry = activeScopeSubscribers.get(key);
      if (!entry) return;
      entry.count -= 1;
      if (entry.count <= 0) {
        entry.unmount();
        activeScopeSubscribers.delete(key);
      }
    };
  }, [environmentId, threadId]);
}

export function useScopedActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  actionId: string,
): { readonly action: BottegaActionView | null; readonly loaded: boolean } {
  useThreadActionsSubscription(environmentId, threadId);
  return useAtomValue(actionCardsStoreAtom, (snapshot) => {
    if (!environmentId || !threadId) {
      return { action: null, loaded: false };
    }
    const scope = snapshot.scopes[actionScopeKey(environmentId, threadId)];
    if (!scope) return { action: null, loaded: false };
    const candidate = scope.actionsById[actionId];
    return {
      action: isActionScopedToThread(candidate, threadId) ? candidate : null,
      loaded: scope.loaded,
    };
  });
}

function makeClientRequestId(): string {
  return randomUUID();
}

export function useNavigateToActionTarget(environmentId: EnvironmentId | null) {
  const navigate = useNavigate();
  return (action: BottegaActionView, result?: BottegaActionExecutionResult | null) => {
    if (!environmentId) return;
    const primaryEnvironmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
    const envSearch = environmentId === primaryEnvironmentId ? {} : { environmentId };

    if (action.kind === "followup_prompt") {
      if (!revealBottegaActionRun(environmentId, action.sourceThreadId, result?.targetRunId)) {
        void navigate({
          to: "/$environmentId/$threadId",
          params: { environmentId, threadId: action.sourceThreadId },
        });
      }
      return;
    }

    const targetThreadId =
      result?.targetThreadId ??
      (action.payload.kind === "open_target" && action.payload.target.type === "thread"
        ? action.payload.target.threadId
        : action.payload.kind === "send_to_thread"
          ? action.payload.threadId
          : undefined);
    if (targetThreadId) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId: targetThreadId },
      });
      return;
    }

    const targetArtifactId =
      result?.targetArtifactId ??
      (action.payload.kind === "open_target" && action.payload.target.type === "open_artifact"
        ? action.payload.target.artifactId
        : undefined);
    if (targetArtifactId) {
      void navigate({
        to: "/apps/space/artifact/$artifactId",
        params: { artifactId: targetArtifactId },
        search: envSearch,
      });
      return;
    }

    const targetProjectId =
      result?.targetProjectId ??
      (action.payload.kind === "open_target" && action.payload.target.type === "base_table"
        ? action.payload.target.projectId
        : undefined);
    const targetTableName =
      result?.targetTableName ??
      (action.payload.kind === "open_target" && action.payload.target.type === "base_table"
        ? action.payload.target.table
        : undefined);
    if (targetProjectId && targetTableName) {
      void navigate({
        to: "/apps/$projectId/$appId",
        params: { projectId: targetProjectId, appId: BOTTEGA_BASE_APP_ID },
        search: {
          ...envSearch,
          route: baseTableRoute(targetTableName),
        },
      });
    }
  };
}

export function useExecuteActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
) {
  const gt = useGT();
  const navigateToTarget = useNavigateToActionTarget(environmentId);

  return async (params: {
    readonly action: BottegaActionView;
    readonly executionIntent: BottegaActionExecuteInput["executionIntent"];
    readonly editedMessage?: string | undefined;
    readonly editedTitle?: string | undefined;
    readonly fallbackLaunch?: boolean | undefined;
    readonly launchOptions?: BottegaActionLaunchOptions | undefined;
    readonly expectedTargetRuntimeMode?: RuntimeMode | null | undefined;
  }): Promise<{
    readonly ok: boolean;
    readonly previewRequired?: boolean;
    readonly errorMessage?: string;
  }> => {
    if (!environmentId || !threadId) {
      return { ok: false, errorMessage: gt`No connected environment.` };
    }
    const { action } = params;

    const payload: BottegaActionExecuteInput = {
      actionId: action.actionId,
      executionIntent: params.executionIntent,
      payloadDigest: action.payloadDigest,
      clientRequestId: makeClientRequestId(),
      surface: "chat",
      ...(params.editedMessage !== undefined ? { editedMessage: params.editedMessage } : {}),
      ...(params.editedTitle !== undefined ? { editedTitle: params.editedTitle } : {}),
      ...(params.fallbackLaunch ? { fallbackLaunch: true } : {}),
      ...(params.launchOptions ? { launchOptions: params.launchOptions } : {}),
      ...(params.expectedTargetRuntimeMode !== undefined
        ? { expectedTargetRuntimeMode: params.expectedTargetRuntimeMode }
        : {}),
    };

    const result = await runAtomCommand(
      appAtomRegistry,
      actionsExecute,
      { environmentId, input: payload },
      { reportFailure: false },
    );

    if (result._tag === "Success") {
      upsertActionCardInStore(environmentId, result.value.action);
      clearPreservedActionDraft(environmentId, action.actionId);
      closeActionComposerDialog();
      if (action.kind === "open_target") {
        navigateToTarget(result.value.action, result.value.result);
      }
      return { ok: true };
    }

    const parsed = extractBottegaActionRpcError(result.cause);
    if (parsed?.action) {
      upsertActionCardInStore(environmentId, parsed.action);
    }
    if (parsed?.code === "PREVIEW_REQUIRED" || parsed?.code === "PAYLOAD_DIGEST_MISMATCH") {
      // Smooth TOCTOU upgrade: reopen/refresh H1 dialog immediately with authoritative target metadata.
      openActionComposerDialog({
        environmentId,
        threadId,
        action: parsed.action ?? action,
        previewReason: parsed.message,
      });
      return { ok: false, previewRequired: true, errorMessage: parsed.message };
    }

    return {
      ok: false,
      errorMessage: parsed?.message ?? gt`Could not execute action.`,
    };
  };
}

/**
 * Shared activation hook used by both standalone cards (`ChatInlineActionCard`) and inline
 * prose capsules (`ChatInlineActionPill`) so read-only `open_target` navigation, completed
 * receipts, hard-stale guards, preview confirmation, and direct execution behave identically.
 */
export function useActivateActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  canOperateHost: boolean,
) {
  const executeAction = useExecuteActionCard(environmentId, threadId);
  const navigateToTarget = useNavigateToActionTarget(environmentId);

  return (action: BottegaActionView) => {
    if (!environmentId || !threadId) return;
    const plan = resolveBottegaActionActivationPlan(action, canOperateHost);
    switch (plan) {
      case "noop":
        return;
      case "navigate_receipt":
        navigateToTarget(action, action.result);
        return;
      case "navigate_local":
        // Read-only local open_target always uses the current payload, never a stale prior result.
        navigateToTarget(action, null);
        return;
      case "open_preview":
        openActionComposerDialog({ environmentId, threadId, action });
        return;
      case "execute_direct":
        void executeAction({ action, executionIntent: "direct" });
        return;
    }
  };
}
