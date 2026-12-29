/**
 * [INPUT]: The mounted feed's directory action and the existing thread title menu.
 * [OUTPUT]: A second way to open the directory without adding any toolbar controls.
 * [POS]: Scopes the action to one thread outlet, including when two workspaces are visible.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import type { AppBarMenuItem } from "../../../components/ui/AppBar.types";

type OpenDirectory = () => void;
const Open = createContext<OpenDirectory | null>(null);
const Register = createContext<((open: (() => OpenDirectory) | null) => void) | null>(null);

export function ThreadDirectoryProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<OpenDirectory | null>(null);
  return (
    <Register value={setOpen}>
      <Open value={open}>{children}</Open>
    </Register>
  );
}

export function useRegisterDirectory(open: OpenDirectory | null) {
  const register = use(Register);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish the focused feed's action to its sibling header
  useEffect(() => {
    if (!register || !open) return;
    register(() => open);
    return () => register(null);
  }, [register, open]);
}

export function useThreadDirectoryMenu(
  items: readonly AppBarMenuItem[],
): readonly AppBarMenuItem[] {
  const open = use(Open);
  const gt = useGT();
  return open
    ? [
        { id: "thread-directory", title: gt`Thread outline`, icon: "list.number", onPress: open },
        ...items,
      ]
    : items;
}
