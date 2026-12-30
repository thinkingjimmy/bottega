"use client";

/**
 * [INPUT]: Receives server-rendered header navigation children and observes window scroll position.
 * [OUTPUT]: Exports SiteHeaderShell, toggling data-scrolled for the H1 floating frosted glass sticky header.
 * [POS]: Minimal client wrapper inside SiteHeader so navigation links and artwork remain server-rendered.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useSyncExternalStore, type ReactNode } from "react";

const SCROLL_THRESHOLD = 48;

function subscribeScroll(onStoreChange: () => void) {
  window.addEventListener("scroll", onStoreChange, { passive: true });
  return () => window.removeEventListener("scroll", onStoreChange);
}

function getScrolledSnapshot() {
  return window.scrollY > SCROLL_THRESHOLD;
}

function getServerScrolledSnapshot() {
  return false;
}

export function SiteHeaderShell({ children }: { children: ReactNode }) {
  const scrolled = useSyncExternalStore(
    subscribeScroll,
    getScrolledSnapshot,
    getServerScrolledSnapshot,
  );

  return (
    <header className="site-header" data-scrolled={scrolled ? "true" : undefined}>
      <div className="site-header-bar">{children}</div>
    </header>
  );
}
