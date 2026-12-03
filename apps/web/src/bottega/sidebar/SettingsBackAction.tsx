/**
 * [INPUT]: The active settings page's optional return action.
 * [OUTPUT]: A scoped action for the Settings sidebar's Back control and Escape shortcut.
 * [POS]: Shares the active subpage's return action with the sidebar in the same app shell.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";

type BackAction = () => void;

export const SettingsBackActionContext = createContext<RefObject<BackAction | null> | null>(null);

export function SettingsBackActionProvider({ children }: { readonly children: ReactNode }) {
  const actionRef = useRef<BackAction | null>(null);
  return <SettingsBackActionContext value={actionRef}>{children}</SettingsBackActionContext>;
}

export function useSettingsBackAction(action: BackAction | null) {
  const actionRef = useContext(SettingsBackActionContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The sidebar lives outside the routed settings page.
  useEffect(() => {
    if (!actionRef || !action) return;
    actionRef.current = action;
    return () => {
      if (actionRef.current === action) actionRef.current = null;
    };
  }, [actionRef, action]);
}
