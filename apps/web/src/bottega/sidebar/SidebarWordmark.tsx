/**
 * [INPUT]: The horizontal brush wordmark mask in this directory, TanStack Router's Link/useRouter, isHomeDraftOpen, and gt-react.
 * [OUTPUT]: Provides SidebarWordmarkLink, the Bottega wordmark that leads home without duplicating open-draft Back stops.
 * [POS]: apps/web/src/bottega/sidebar's brand mark; SidebarThreadHeader draws it under the window controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Link, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { isHomeDraftOpen } from "~/homeDraft";
import wordmarkUrl from "./wordmark.png";

export function SidebarWordmarkLink() {
  const gt = useGT();
  const router = useRouter();
  return (
    <Link
      aria-label={gt`Bottega home`}
      className="flex h-8 shrink-0 items-center rounded-md px-(--sidebar-row-content-inset) text-sidebar-foreground outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
      onClick={(event) => {
        // Modified clicks open another tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // Home would replace itself with this same draft, leaving a duplicate Back stop.
        if (isHomeDraftOpen(router)) event.preventDefault();
      }}
      to="/"
    >
      {/* A mask, so the wordmark takes the theme's foreground color; shift up 2px so the
          lettering (not the taller brush handle) centers optically beside the header icons. */}
      <span
        aria-hidden
        className="block h-[31px] w-[83px] -translate-y-0.5 bg-current forced-color-adjust-none"
        style={{ mask: `url("${wordmarkUrl}") left center / contain no-repeat` }}
      />
    </Link>
  );
}
