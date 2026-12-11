/**
 * [INPUT]: Shared listing icon, Space visual tokens, and the Space miniature preview.
 * [OUTPUT]: The Space showcase cover card replacing Base in the /apps directory.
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
      <article
        aria-labelledby="space-cover-title"
        className="relative grid min-w-0 items-center gap-6 rounded-2xl border border-space-accent/20 bg-space-accent/6 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] sm:p-6 dark:border-space-accent/30 dark:bg-space-accent/14"
      >
        <div className="flex min-w-0 flex-col items-start gap-3.5">
          <Link
            to="/apps/catalog/$entry"
            params={{ entry: "space" }}
            className="flex flex-col items-start gap-3.5 rounded-xl outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <AppListingIcon icon={SpaceGlyph} tone={spaceListingAppearance.icon} size="md" />
            <div>
              <h3 id="space-cover-title" className="text-2xl font-semibold tracking-tight">
                <T>Space</T>
              </h3>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                <T>Create and manage your Base tables and local creations.</T>
              </p>
            </div>
          </Link>
          <div className={spaceListingAppearance.action + " relative z-10"}>
            <Button size="lg" render={<Link to="/apps/space" />}>
              <T>Open Space</T>
              <ArrowRightIcon aria-hidden />
            </Button>
          </div>
        </div>
        <div
          inert
          className="min-w-0 overflow-hidden rounded-xl border border-border bg-background shadow-sm"
        >
          <SpaceCoverPreview />
        </div>
      </article>
    </li>
  );
}
