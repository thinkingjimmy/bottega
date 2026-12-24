/**
 * [INPUT]: Live stream-reduced mobile action scopes (`mobileActionsRpc.ts`), Effect Atom registry, mobile navigation, and Space artifact adapters.
 * [OUTPUT]: Reactive hooks for scoped mobile action cards, native Sheet composer state, TOCTOU `PREVIEW_REQUIRED` handling, and unified execution/navigation helpers.
 * [POS]: Shared reactive store connecting `MobileInlineActionCard`, `MobileActionComposerSheet`, and `ThreadFeed.tsx`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type BottegaActionExecuteInput,
  type BottegaActionExecutionResult,
  type BottegaActionLaunchOptions,
  type BottegaActionView,
} from "@t3tools/contracts/bottega";
import { useNavigation } from "@react-navigation/native";
import * as Atom from "effect/reactivity/Atom";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useEffect } from "react";
import { Keyboard } from "react-native";

import { uuidv4 } from "../../../lib/uuid";
import { appAtomRegistry } from "../../../state/atom-registry";
import { useOpenThreadLink } from "../../threads/useOpenThreadLink";
import { openSpaceArtifact } from "../space/spaceAdapter";
import { spaceArtifactItemKey } from "../space/spaceScreen.logic";
import {
  defaultMobileActionLaunchTitle,
  defaultMobileActionMessageText,
  EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE,
  extractMobileActionRpcError,
  isMobileActionScopedToThread,
  mobileActionScopeKey,
  type ReducedMobileThreadActionState,
} from "./mobileActions.logic";
import { mobileActionsExecute, mobileActionsSubscribe } from "./mobileActionsRpc";

export interface MobileActionCardsStoreSnapshot {
  readonly scopes: Readonly<Record<string, ReducedMobileThreadActionState>>;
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

export function syncMobileThreadActionsScope(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  reduced: ReducedMobileThreadActionState,
): void {
  const key = mobileActionScopeKey(environmentId, threadId);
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
  const key = mobileActionScopeKey(environmentId, action.sourceThreadId);
  const current = appAtomRegistry.get(mobileActionCardsStoreAtom);
  const existing = current.scopes[key] ?? EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE;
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
  const scope = snapshot.scopes[mobileActionScopeKey(environmentId, threadId)];
  const candidate = scope?.actionsById[actionId];
  return isMobileActionScopedToThread(candidate, threadId) ? candidate : null;
}

export function openMobileActionComposerSheet(params: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly action: BottegaActionView;
  readonly previewReason?: string | undefined;
}): void {
  const draftKey = `${params.environmentId}:${params.action.actionId}`;
  const preserved = preservedMobileDraftsByKey.get(draftKey);
  appAtomRegistry.set(mobileActiveActionSheetAtom, {
    environmentId: params.environmentId,
    threadId: params.threadId,
    actionId: params.action.actionId,
    draftMessage: preserved?.draftMessage ?? defaultMobileActionMessageText(params.action),
    draftTitle: preserved?.draftTitle ?? defaultMobileActionLaunchTitle(params.action),
    previewReason: params.previewReason,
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
    const key = mobileActionScopeKey(environmentId, threadId);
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
    const scope = snapshot.scopes[mobileActionScopeKey(environmentId, threadId)];
    if (!scope) return { action: null, loaded: false };
    const candidate = scope.actionsById[actionId];
    return {
      action: isMobileActionScopedToThread(candidate, threadId) ? candidate : null,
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

    const payload: BottegaActionExecuteInput = {
      actionId: action.actionId,
      executionIntent: params.executionIntent,
      payloadDigest: action.payloadDigest,
      clientRequestId: uuidv4(),
      surface: "chat",
      ...(params.editedMessage !== undefined ? { editedMessage: params.editedMessage } : {}),
      ...(params.editedTitle !== undefined ? { editedTitle: params.editedTitle } : {}),
      ...(params.fallbackLaunch ? { fallbackLaunch: true } : {}),
      ...(params.launchOptions ? { launchOptions: params.launchOptions } : {}),
    };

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

    const parsed = extractMobileActionRpcError(result.cause);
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
