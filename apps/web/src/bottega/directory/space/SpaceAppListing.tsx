/**
 * [INPUT]: Shared App listing header/icon, Space previews, and the sidebar pin action.
 * [OUTPUT]: The Space App detail page (/apps/catalog/space) mirroring DeveloperAppListing (Pull Requests).
 * [POS]: Built-in Space listing inside AppDirectoryDetails.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { SpaceGlyph, spaceListingAppearance } from "../../space/spaceTypes";
import { AppListingHeader, AppListingIcon } from "../AppListing";
import { SpaceAppPreview } from "./SpaceAppPreview";

export function SpaceAppListing({ sidebarAction }: { sidebarAction: ReactNode }) {
  return (
    <>
      <AppListingHeader
        icon={<AppListingIcon icon={SpaceGlyph} tone={spaceListingAppearance.icon} />}
        title={<T>Space</T>}
        description={
          <T>Create and manage your Base tables and Open Artifact creations across projects.</T>
        }
        actions={
          <>
            <div className={cn("[--primary-foreground:#fff]", spaceListingAppearance.action)}>
              <Button size="xl" render={<Link to="/apps/space" />}>
                <T>Open</T>
                <ArrowRightIcon aria-hidden />
              </Button>
            </div>
            {sidebarAction}
          </>
        }
      />
      <SpaceAppPreview />
      <section
        aria-labelledby="space-app-requirements"
        className="space-y-2 border-t border-border pt-5"
      >
        <h2 id="space-app-requirements" className="text-base font-semibold">
          <T>Requirements</T>
        </h2>
        <p className="max-w-xl text-sm text-muted-foreground">
          <T>
            Connect to a local or remote Bottega host to use Space. Base tables are saved per
            project in local SQLite databases and Open Artifact creations are saved locally; deleted
            items move to trash and can be undone.
          </T>
        </p>
      </section>
    </>
  );
}
