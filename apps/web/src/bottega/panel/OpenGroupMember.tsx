/**
 * [INPUT]: An explicitly requested conversation, its listability in a group workspace, and the current workspace mode.
 * [OUTPUT]: One-time reveal and focus of a listable member on the group's own route.
 * [POS]: Bridge for deep links, new members, and manual merges from a conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  environmentTurnedOff,
  type EnvironmentCatalogState,
} from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isShownUnderParent } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { resolveDesktopWorkspaceLayout } from "@t3tools/contracts/settings";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useLayoutEffect, useState } from "react";
import { environmentCatalog } from "~/connection/catalog";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { useClientSettings } from "~/hooks/useSettings";
import { serverEnvironment } from "~/state/server";
import { environmentShell, expectsPrimaryEnvironment } from "~/state/shell";
import { environmentThreadShells } from "~/state/threads";
import { requestGroupMember } from "./groupWorkspaceFocus";

const disabled = Atom.make(false);
const ready = Atom.make(true);
const emptyKeys: Atom.Atom<ReadonlySet<string>> = Atom.make(new Set<string>());
const emptyCatalog: Atom.Atom<EnvironmentCatalogState> = Atom.make({
  isReady: false,
  entries: new Map(),
});
const delegatedParentReadyAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const catalog = get(environmentCatalog.catalogValueAtom);
    if (
      !catalog.isReady ||
      (expectsPrimaryEnvironment() &&
        !Array.from(catalog.entries.values()).some(
          (entry) => entry.target._tag === "PrimaryConnectionTarget",
        ))
    ) {
      return false;
    }
    const entry = catalog.entries.get(environmentId);
    if (!entry?.enabled) return true;
    const shell = get(environmentShell.stateValueAtom(environmentId));
    if (shell.status === "live" && Option.isSome(shell.snapshot)) return true;
    const state = AsyncResult.value(get(environmentCatalog.stateAtom(environmentId)));
    if (Option.isNone(state)) return false;
    const connection = state.value;
    return (
      connection.phase === "offline" ||
      connection.phase === "blocked" ||
      (connection.phase === "backoff" && connection.attempt > 2)
    );
  }).pipe(Atom.setIdleTTL(0)),
);
export function useGroupWorkspaceEnabled() {
  const layout = useClientSettings(resolveDesktopWorkspaceLayout);
  const compact = useRightPanelSheetLayout();
  return layout === "multi-column" && !compact && !isHidden("thread-groups");
}
export function useGroupDestination(thread: EnvironmentThreadShell | null) {
  const enabled = useGroupWorkspaceEnabled();
  const groups = useAtomValue(
    thread && enabled ? serverEnvironment.threadGroupsEnabledAtom(thread.environmentId) : disabled,
  );
  const delegatedFrom = groups && thread?.group ? (thread.delegatedFrom ?? null) : null;
  // GroupWorkspaceRoute lists only top-level visible members; subagents, side chats, app threads,
  // delegated tasks under a listed parent, and departed handoffs that follow their move must open
  // on their own route instead of bouncing into a group that filters them out.
  const delegatedUnderParent = useAtomValue(
    delegatedFrom !== null ? environmentThreadShells.delegatedUnderParentAtom : emptyKeys,
  );
  const delegatedParentReady = useAtomValue(
    delegatedFrom !== null ? delegatedParentReadyAtom(delegatedFrom.environmentId) : ready,
  );
  const catalog = useAtomValue(
    groups && thread?.group && thread.handoff?.state === "departed"
      ? environmentCatalog.catalogValueAtom
      : emptyCatalog,
  );
  // Until the environment enables groups, the shell hides existing memberships.
  const key =
    groups && thread
      ? scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id })
      : null;
  const [standalone, setStandalone] = useState<string | null>(null);
  const next = thread?.group && standalone !== key ? null : key;
  if (next !== standalone) setStandalone(next);
  const listableInGroup =
    groups &&
    thread !== null &&
    thread.group != null &&
    thread.archivedAt === null &&
    thread.origin?.kind !== "app" &&
    delegatedParentReady &&
    !isShownUnderParent(
      { environmentId: thread.environmentId, threadId: thread.id },
      thread.lineage,
      delegatedUnderParent,
    ) &&
    (thread.handoff?.state !== "departed" ||
      environmentTurnedOff(catalog, thread.handoff.environmentId));
  return listableInGroup ? { groupId: thread.group.id, fromUngrouped: standalone === key } : null;
}

export function OpenGroupMember({
  groupId,
  fromUngrouped,
  threadRef,
}: {
  groupId: string;
  fromUngrouped: boolean;
  threadRef: ScopedThreadRef;
}) {
  const navigate = useNavigate();
  const { environmentId, threadId } = threadRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolve the requested column before the group route mounts
  useLayoutEffect(() => {
    const ref = { environmentId, threadId };
    requestGroupMember(groupId, scopedThreadKey(ref), fromUngrouped);
    void navigate({
      to: "/groups/$groupId",
      params: { groupId },
      hash: true,
      resetScroll: false,
      replace: true,
    });
  }, [groupId, environmentId, threadId, fromUngrouped, navigate]);
  return null;
}
