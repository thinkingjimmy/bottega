/**
 * [INPUT]: The active group route and the conversation that owns keyboard focus.
 * [OUTPUT]: A transient command target for thread-specific actions outside the grid.
 * [POS]: Connects the group workspace to the command palette and global shortcuts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { create } from "zustand";

const useGroupFocus = create<{ groupId: string; key: string; reveal?: boolean } | null>(() => null);

export function requestGroupMember(groupId: string, key: string) {
  useGroupFocus.setState({ groupId, key, reveal: true }, true);
}
export function useRequestedMember(groupId: string) {
  return useGroupFocus((state) => (state?.groupId === groupId && state.reveal ? state.key : null));
}

export function focusGroupMember(groupId: string, key: string) {
  useGroupFocus.setState({ groupId, key }, true);
}

export function readGroupFocusKey(groupId: string) {
  const focus = useGroupFocus.getState();
  return focus?.groupId === groupId ? focus.key : null;
}

export function useGroupFocusTarget(groupId: string | undefined) {
  const key = useGroupFocus((state) => (state?.groupId === groupId ? state?.key : null));
  return key ? parseScopedThreadKey(key) : null;
}
