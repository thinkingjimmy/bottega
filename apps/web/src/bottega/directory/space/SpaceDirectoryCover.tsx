/**
 * [INPUT]: Shared listing icon, Space visual tokens, and the Space miniature preview.
 * [OUTPUT]: A single link to the Space listing across the entire cover, including its preview.
 * [POS]: The Workspace section of the App directory (/apps).
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { SpaceGlyph, spaceListingAppearance } from "../../space/spaceTypes";
import { AppListingIcon } from "../AppListing";
import { SpaceCoverPreview } from "./SpaceAppPreview";

export function SpaceDirectoryCover() {
  return (
    <li className="col-span-full">
      <Link
        to="/apps/catalog/$entry"
        params={{ entry: "space" }}
        aria-labelledby="space-cover-title space-cover-action"
        aria-describedby="space-cover-description"
        className="grid min-w-0 items-center gap-6 rounded-2xl border border-space-accent/20 bg-space-accent/6 p-4 outline-none transition-colors hover:border-space-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] sm:p-6 dark:border-space-accent/30 dark:bg-space-accent/14 dark:hover:border-space-accent/60"
      >
        <div className="flex min-w-0 flex-col items-start gap-3.5">
          <AppListingIcon icon={SpaceGlyph} tone={spaceListingAppearance.icon} size="md" />
          <div>
            <h3 id="space-cover-title" className="text-2xl font-semibold tracking-tight">
              <T>Space</T>
            </h3>
            <p id="space-cover-description" className="mt-1 max-w-sm text-sm text-muted-foreground">
              <T>Create and manage your Base tables and local creations.</T>
            </p>
          </div>
          <Button
            id="space-cover-action"
            size="lg"
            className={spaceListingAppearance.action}
            render={<span />}
          >
            <T>View details</T>
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
        <div
          inert
          className="min-w-0 overflow-hidden rounded-xl border border-border bg-background shadow-sm"
        >
          <SpaceCoverPreview />
        </div>
      </Link>
    </li>
  );
}
