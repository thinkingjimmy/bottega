/**
 * [INPUT]: Live stream-reduced mobile action scopes (`mobileActionsRpc.ts`), Effect Atom registry, mobile navigation, feed revealers, and Space artifact adapters.
 * [OUTPUT]: Reactive hooks for scoped mobile action cards, inline-link subscriptions, native Sheet composer state, per-feed run revealers, TOCTOU `PREVIEW_REQUIRED` handling, and unified activation/execution/navigation helpers.
 * [POS]: Shared reactive store connecting `MobileInlineActionCard`, `MobileActionComposerSheet`, and `ThreadFeed.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react-native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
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
import {
  markdownHasBottegaActionLink,
  parseBottegaActionHref,
} from "@t3tools/shared/bottega/actionLinks";
import { useNavigation } from "@react-navigation/native";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useEffect, type RefObject } from "react";
import { Keyboard } from "react-native";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { uuidv4 } from "../../../lib/uuid";
import { appAtomRegistry } from "../../../state/atom-registry";
import { readEnvironmentScope } from "../../../state/session";
import type { GroupedThreadFeedRow } from "../../threads/pending-thread-feed";
import { useOpenThreadLink } from "../../threads/useOpenThreadLink";
import { openSpaceArtifact } from "../space/spaceAdapter";
import { spaceArtifactItemKey } from "../space/spaceScreen.logic";
import {
  actionScopeKey,
  EMPTY_REDUCED_THREAD_ACTION_STATE,
  extractBottegaActionRpcError,
  findMobileFeedRowIndexForRun,
  initialMessageForAction,
  initialTitleForAction,
  isActionScopedToThread,
  resolveBottegaActionActivationPlan,
  type ReducedThreadActionState,
} from "./mobileActions.logic";
import { aiSharing } from "../privacy/aiSharing";
import { mobileActionsExecute, mobileActionsSubscribe } from "./mobileActionsRpc";

export interface MobileActionCardsStoreSnapshot {
  readonly scopes: Readonly<Record<string, ReducedThreadActionState>>;
}

const EMPTY_MOBILE_ACTION_CARDS_STORE: MobileActionCardsStoreSnapshot = {
  scopes: {},
};

export interface MobileActiveActionComposerState {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly actionId: string;
  readonly draftMessage: string;
  readonly draftTitle: string;
  readonly previewReason?: string | undefined;
  readonly reviewedTargetRuntimeMode: RuntimeMode | null;
  readonly confirmationRevision: number;
}

export const mobileActionCardsStoreAtom = Atom.make<MobileActionCardsStoreSnapshot>(
  EMPTY_MOBILE_ACTION_CARDS_STORE,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:actions:store"));

export const mobileActiveActionSheetAtom = Atom.make<MobileActiveActionComposerState | null>(
  null,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:actions:active-sheet"));

const preservedMobileDraftsByKey = new Map<
  string,
  { readonly draftMessage: string; readonly draftTitle: string }
>();

let nextMobileConfirmationRevision = 1;

/** Per-feed run revealers keyed by `feedThreadKey` (`${environmentId}:${threadId}`). */
const mobileRunRevealersByThreadKey = new Map<
  string,
  Set<(runId: RunId | null | undefined) => boolean>
>();

export function registerMobileBottegaActionRunRevealer(
  feedThreadKey: string,
  reveal: (runId: RunId | null | undefined) => boolean,
): () => void {
  let set = mobileRunRevealersByThreadKey.get(feedThreadKey);
  if (!set) {
    set = new Set();
    mobileRunRevealersByThreadKey.set(feedThreadKey, set);
  }
  set.add(reveal);
  return () => {
    const current = mobileRunRevealersByThreadKey.get(feedThreadKey);
    if (!current) return;
    current.delete(reveal);
    if (current.size === 0) {
      mobileRunRevealersByThreadKey.delete(feedThreadKey);
    }
  };
}

export function revealMobileBottegaActionRun(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  runId: RunId | null | undefined,
): boolean {
  const key = scopedThreadKey(environmentId, threadId);
  const revealers = mobileRunRevealersByThreadKey.get(key);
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
 * Registers the mounted `ThreadFeed` list so `"View reply"` on a completed `followup_prompt` card
 * scrolls directly to `result.targetRunId` inside this thread's own feed.
 */
export function useMobileBottegaActionRunRevealer(
  feedThreadKey: string,
  groupedFeed: ReadonlyArray<GroupedThreadFeedRow>,
  listRef: RefObject<LegendListRef | null>,
): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this feed so follow-up receipts reveal their reply row
  useEffect(() => {
    return registerMobileBottegaActionRunRevealer(feedThreadKey, (runId) => {
      const list = listRef.current;
      if (!list || groupedFeed.length === 0) return false;
      const runIndex = findMobileFeedRowIndexForRun(groupedFeed, runId);
      const targetIndex = runIndex >= 0 ? runIndex : groupedFeed.length - 1;
      void list.scrollToIndex({
        index: targetIndex,
        viewPosition: 0.2,
        animated: true,
      });
      return true;
    });
  }, [feedThreadKey, groupedFeed, listRef]);
}

export function syncMobileThreadActionsScope(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  reduced: ReducedThreadActionState,
): void {
  const key = actionScopeKey(environmentId, threadId);
  const current = appAtomRegistry.get(mobileActionCardsStoreAtom);
  appAtomRegistry.set(mobileActionCardsStoreAtom, {
    scopes: {
      ...current.scopes,
      [key]: reduced,
    },
  });
}

export function upsertMobileActionCardInStore(
  environmentId: EnvironmentId,
  action: BottegaActionView,
): void {
  const key = actionScopeKey(environmentId, action.sourceThreadId);
  const current = appAtomRegistry.get(mobileActionCardsStoreAtom);
  const existing = current.scopes[key] ?? EMPTY_REDUCED_THREAD_ACTION_STATE;
  appAtomRegistry.set(mobileActionCardsStoreAtom, {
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

export function readMobileScopedAction(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  actionId: string,
): BottegaActionView | null {
  const snapshot = appAtomRegistry.get(mobileActionCardsStoreAtom);
  const scope = snapshot.scopes[actionScopeKey(environmentId, threadId)];
  const candidate = scope?.actionsById[actionId];
  return isActionScopedToThread(candidate, threadId) ? candidate : null;
}

export function openMobileActionComposerSheet(params: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly action: BottegaActionView;
  readonly previewReason?: string | undefined;
}): void {
  const draftKey = `${params.environmentId}:${params.action.actionId}`;
  const preserved = preservedMobileDraftsByKey.get(draftKey);
  nextMobileConfirmationRevision += 1;
  appAtomRegistry.set(mobileActiveActionSheetAtom, {
    environmentId: params.environmentId,
    threadId: params.threadId,
    actionId: params.action.actionId,
    draftMessage: preserved?.draftMessage ?? initialMessageForAction(params.action),
    draftTitle: preserved?.draftTitle ?? initialTitleForAction(params.action),
    previewReason: params.previewReason,
    reviewedTargetRuntimeMode: params.action.targetRuntimeMode,
    confirmationRevision: nextMobileConfirmationRevision,
  });
}

export function acknowledgeMobileActiveActionPermissions(nextMode: RuntimeMode | null): void {
  const current = appAtomRegistry.get(mobileActiveActionSheetAtom);
  if (!current) return;
  nextMobileConfirmationRevision += 1;
  appAtomRegistry.set(mobileActiveActionSheetAtom, {
    ...current,
    reviewedTargetRuntimeMode: nextMode,
    previewReason: undefined,
    confirmationRevision: nextMobileConfirmationRevision,
  });
}

export function updateMobileActiveActionDraft(patch: {
  readonly draftMessage?: string | undefined;
  readonly draftTitle?: string | undefined;
}): void {
  const current = appAtomRegistry.get(mobileActiveActionSheetAtom);
  if (!current) return;
  const next: MobileActiveActionComposerState = {
    ...current,
    ...(patch.draftMessage !== undefined ? { draftMessage: patch.draftMessage } : {}),
    ...(patch.draftTitle !== undefined ? { draftTitle: patch.draftTitle } : {}),
  };
  preservedMobileDraftsByKey.set(`${current.environmentId}:${current.actionId}`, {
    draftMessage: next.draftMessage,
    draftTitle: next.draftTitle,
  });
  appAtomRegistry.set(mobileActiveActionSheetAtom, next);
}

export function closeMobileActionComposerSheet(): void {
  appAtomRegistry.set(mobileActiveActionSheetAtom, null);
}

function clearPreservedMobileDraft(environmentId: EnvironmentId, actionId: string): void {
  preservedMobileDraftsByKey.delete(`${environmentId}:${actionId}`);
}

const activeMobileScopeSubscribers = new Map<string, { count: number; unmount: () => void }>();

export function useMobileThreadActionsSubscription(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds a ref-counted WS action subscription for this mobile thread scope while mounted
  useEffect(() => {
    if (!environmentId || !threadId) return;
    const key = actionScopeKey(environmentId, threadId);
    const existing = activeMobileScopeSubscribers.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      const atom = mobileActionsSubscribe({ environmentId, input: { threadId } });
      const unsubscribe = appAtomRegistry.subscribe(
        atom,
        (result) => {
          if (result._tag === "Success") {
            syncMobileThreadActionsScope(environmentId, threadId, result.value);
          }
        },
        { immediate: true },
      );
      activeMobileScopeSubscribers.set(key, { count: 1, unmount: unsubscribe });
    }

    return () => {
      const entry = activeMobileScopeSubscribers.get(key);
      if (!entry) return;
      entry.count -= 1;
      if (entry.count <= 0) {
        entry.unmount();
        activeMobileScopeSubscribers.delete(key);
      }
    };
  }, [environmentId, threadId]);
}

/**
 * Ensures threads containing exclusively inline Bottega action links (without any standalone card
 * mounted) still hold an active WS subscription so inline taps resolve immediately.
 */
export function useSubscribeMobileThreadActionsForMarkdown(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  markdown: string,
): void {
  const hasActionLink = markdownHasBottegaActionLink(markdown);
  useMobileThreadActionsSubscription(
    hasActionLink ? environmentId : null,
    hasActionLink ? threadId : null,
  );
}

export function useMobileScopedActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  actionId: string,
): { readonly action: BottegaActionView | null; readonly loaded: boolean } {
  useMobileThreadActionsSubscription(environmentId, threadId);
  return useAtomValue(mobileActionCardsStoreAtom, (snapshot) => {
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

export function useMobileNavigateToActionTarget(environmentId: EnvironmentId | null) {
  const navigation = useNavigation();
  const openThreadLink = useOpenThreadLink(environmentId);

  return async (action: BottegaActionView, result?: BottegaActionExecutionResult | null) => {
    if (!environmentId) return;
    Keyboard.dismiss();

    if (action.kind === "followup_prompt") {
      if (
        !revealMobileBottegaActionRun(environmentId, action.sourceThreadId, result?.targetRunId)
      ) {
        openThreadLink(
          scopeThreadRef(environmentId, action.sourceThreadId),
          action.resolvedTarget.threadTitle ?? null,
        );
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
      openThreadLink(
        scopeThreadRef(environmentId, targetThreadId),
        action.resolvedTarget.threadTitle ?? null,
      );
      return;
    }

    const targetArtifactId =
      result?.targetArtifactId ??
      (action.payload.kind === "open_target" && action.payload.target.type === "open_artifact"
        ? action.payload.target.artifactId
        : undefined);
    if (targetArtifactId) {
      const opened = await openSpaceArtifact({
        environmentId,
        artifactId: targetArtifactId,
      }).catch(() => null);
      if (opened?.ok) {
        navigation.navigate("ThreadLocalPreview", {
          environmentId,
          url: opened.value.url,
          sessionKey: spaceArtifactItemKey(environmentId, targetArtifactId),
          spaceArtifact: { artifact: opened.value.artifact, openedFrom: "space" },
        });
      }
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
      navigation.navigate("BottegaApp", {
        environmentId,
        projectId: targetProjectId,
        appId: BOTTEGA_BASE_APP_ID,
        route: baseTableRoute(targetTableName),
      });
    }
  };
}

export function useMobileExecuteActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
) {
  const gt = useGT();
  const navigateToTarget = useMobileNavigateToActionTarget(environmentId);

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
    void Haptics.selectionAsync();

    let payload: BottegaActionExecuteInput = {
      actionId: action.actionId,
      executionIntent: params.executionIntent,
      payloadDigest: action.payloadDigest,
      clientRequestId: uuidv4(),
      surface: "chat",
      ...(params.editedMessage !== undefined ? { editedMessage: params.editedMessage } : {}),
      ...(params.editedTitle !== undefined ? { editedTitle: params.editedTitle } : {}),
      ...(params.fallbackLaunch ? { fallbackLaunch: true } : {}),
      ...(params.launchOptions ? { launchOptions: params.launchOptions } : {}),
      ...(params.expectedTargetRuntimeMode !== undefined
        ? { expectedTargetRuntimeMode: params.expectedTargetRuntimeMode }
        : {}),
    };

    if (aiSharing.deferUploads && action.payload.kind !== "open_target") {
      const spec = action.payload;
      if (spec.kind === "launch_thread" || params.fallbackLaunch) {
        const projectId =
          spec.kind === "launch_thread" ? spec.projectId : action.staleness.fallbackProjectId;
        const modelSelection =
          params.launchOptions?.modelSelection ?? action.targetModelSelection ?? undefined;
        if (!projectId || !(await aiSharing.request({ environmentId, projectId, modelSelection })))
          return { ok: false };
        // Pin the displayed default instead of looking it up again after confirmation.
        if (modelSelection)
          payload = { ...payload, launchOptions: { ...payload.launchOptions, modelSelection } };
      } else {
        const target = spec.kind === "send_to_thread" ? spec.threadId : action.sourceThreadId;
        if (!(await aiSharing.request({ environmentId, threadId: target }))) return { ok: false };
      }
    }

    const result = await runAtomCommand(
      appAtomRegistry,
      mobileActionsExecute,
      { environmentId, input: payload },
      { reportFailure: false },
    );

    if (result._tag === "Success") {
      upsertMobileActionCardInStore(environmentId, result.value.action);
      clearPreservedMobileDraft(environmentId, action.actionId);
      closeMobileActionComposerSheet();
      if (action.kind === "open_target") {
        void navigateToTarget(result.value.action, result.value.result);
      }
      return { ok: true };
    }

    const parsed = extractBottegaActionRpcError(result.cause);
    if (parsed?.action) {
      upsertMobileActionCardInStore(environmentId, parsed.action);
    }
    if (parsed?.code === "PREVIEW_REQUIRED" || parsed?.code === "PAYLOAD_DIGEST_MISMATCH") {
      openMobileActionComposerSheet({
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
 * Shared mobile activation hook used by both standalone cards (`MobileInlineActionCard`) and
 * inline prose links (`useHandleMobileInlineActionHref`).
 */
export function useActivateMobileActionCard(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
) {
  const executeAction = useMobileExecuteActionCard(environmentId, threadId);
  const navigateToTarget = useMobileNavigateToActionTarget(environmentId);

  return (action: BottegaActionView, canOperateHost: boolean) => {
    if (!environmentId || !threadId) return;
    const plan = resolveBottegaActionActivationPlan(action, canOperateHost);
    switch (plan) {
      case "noop":
        return;
      case "navigate_receipt":
        void navigateToTarget(action, action.result);
        return;
      case "navigate_local":
        // Read-only local open_target always uses the current payload, never a stale prior result.
        void navigateToTarget(action, null);
        return;
      case "open_preview":
        openMobileActionComposerSheet({ environmentId, threadId, action });
        return;
      case "execute_direct":
        void executeAction({ action, executionIntent: "direct" });
        return;
    }
  };
}

/**
 * Single-call inline link handler for inherited `ThreadFeed.tsx`. Returns `true` when `href`
 * matched a Bottega action URI (even if unregistered or unrecoverable, preventing fallback opens).
 */
export function useHandleMobileInlineActionHref(environmentId: EnvironmentId, threadId: ThreadId) {
  const activateAction = useActivateMobileActionCard(environmentId, threadId);
  return (href: string): boolean => {
    const parsed = parseBottegaActionHref(href);
    if (!parsed) return false;
    const action = readMobileScopedAction(environmentId, threadId, parsed.actionId);
    if (action) {
      const canOperate = readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
      activateAction(action, canOperate);
    }
    return true;
  };
}
