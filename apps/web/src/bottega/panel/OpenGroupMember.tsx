/**
 * [INPUT]: An explicitly requested conversation and the current workspace mode.
 * [OUTPUT]: One-time reveal and focus of that member on the group's own route.
 * [POS]: Bridge for deep links, new members, and manual merges from a conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveDesktopWorkspaceLayout, type ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useLayoutEffect, useState } from "react";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { useClientSettings } from "~/hooks/useSettings";
import { serverEnvironment } from "~/state/server";
import { requestGroupMember } from "./groupWorkspaceFocus";
import { isHidden } from "@t3tools/shared/bottegaFeatures";

const disabled = Atom.make(false);
export function useGroupWorkspaceEnabled() {
  const layout = useClientSettings(resolveDesktopWorkspaceLayout);
  const compact = useRightPanelSheetLayout();
  return layout === "multi-column" && !compact && !isHidden("thread-groups");
}
export function useGroupDestination(thread: EnvironmentThreadShell | null) {
  const enabled = useGroupWorkspaceEnabled();
  const groups = useAtomValue(
    thread?.group && enabled
      ? serverEnvironment.threadGroupsEnabledAtom(thread.environmentId)
      : disabled,
  );
  // A live first spawn can group the open thread and create its sibling in one update.
  const key =
    enabled && thread
      ? scopedThreadKey({ environmentId: thread.environmentId, threadId: thread.id })
      : null;
  const [standalone, setStandalone] = useState<string | null>(null);
  const next = thread?.group && standalone !== key ? null : key;
  if (next !== standalone) setStandalone(next);
  return groups && thread?.group && thread.archivedAt === null
    ? { groupId: thread.group.id, fromUngrouped: standalone === key }
    : null;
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
