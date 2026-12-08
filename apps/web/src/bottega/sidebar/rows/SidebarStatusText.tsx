/**
 * [INPUT]: The text next to a sidebar thread status icon.
 * [OUTPUT]: SidebarStatusText, shared by thread rows and the sidebar settings preview.
 * [POS]: Centers Chinese status text against its icon using the font's cap height and baseline.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ReactNode } from "react";

export function SidebarStatusText({ children }: { children: ReactNode }) {
  return (
    <span className="empty:hidden [&:lang(zh)]:[text-box:trim-both_cap_alphabetic]">
      {children}
    </span>
  );
}
