/**
 * [INPUT]: The horizontal brush wordmark mask in this directory, TanStack Router's Link and gt-react.
 * [OUTPUT]: Provides SidebarWordmarkLink, the Bottega wordmark that leads home.
 * [POS]: apps/web/src/bottega/sidebar's brand mark; SidebarThreadHeader draws it under the window controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";

import wordmarkUrl from "./wordmark.png";

export function SidebarWordmarkLink() {
  const gt = useGT();
  return (
    <Link
      aria-label={gt`Bottega home`}
      className="flex h-8 shrink-0 items-center rounded-md px-(--sidebar-row-content-inset) text-sidebar-foreground outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset"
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
