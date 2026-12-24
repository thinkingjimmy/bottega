/**
 * [INPUT]: The active group route and the conversation that owns keyboard focus.
 * [OUTPUT]: A command target for actions outside the grid and a return target after dissolution.
 * [POS]: Connects the group workspace to the command palette and global shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { AnyRouter } from "@tanstack/react-router";
import { resolveThreadRouteTarget } from "~/threadRoutes";
import { create } from "zustand";

interface GroupFocus {
  readonly groupId: string;
  readonly key: string;
  readonly request?: { readonly key: string; readonly fromUngrouped: boolean } | undefined;
}
const useGroupFocus = create<GroupFocus | null>(() => null);

export function requestGroupMember(groupId: string, key: string, fromUngrouped = false) {
  useGroupFocus.setState({ groupId, key, request: { key, fromUngrouped } }, true);
}
export function useRequestedMember(groupId: string) {
  return useGroupFocus((state) => (state?.groupId === groupId ? state.request : undefined));
}

export function focusGroupMember(groupId: string, key: string, layoutReady = true) {
  // The focused column can change while other environments are still loading the saved layout.
  useGroupFocus.setState(
    (state) => ({
      groupId,
      key,
      request: !layoutReady && state?.groupId === groupId ? state.request : undefined,
    }),
    true,
  );
}

export function readThreadCommandTarget(router: AnyRouter) {
  const params: Record<string, string | undefined> = router.state.matches.at(-1)?.params ?? {};
  const focus = useGroupFocus.getState();
  if (focus && params.groupId === focus.groupId) {
    const threadRef = parseScopedThreadKey(focus.key);
    if (threadRef) return { kind: "server" as const, threadRef };
  }
  return resolveThreadRouteTarget(params);
}

export function focusRemainingGroupMember(groupId: string, key: string) {
  if (useGroupFocus.getState()?.groupId === groupId) focusGroupMember(groupId, key);
}

export function useGroupFocusTarget(groupId: string | undefined) {
  const key = useGroupFocus((state) => (state?.groupId === groupId ? state?.key : null));
  return key ? parseScopedThreadKey(key) : null;
}
