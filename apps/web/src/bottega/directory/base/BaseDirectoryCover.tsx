/**
 * [INPUT]: The availability of indexed Base tables.
 * [OUTPUT]: The Base showcase card and its contextual link in Apps.
 * [POS]: The Workspace section of the App directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Link } from "@tanstack/react-router";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts";
import { T } from "gt-react";
import { ArrowRightIcon, Table2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { AppListingIcon } from "../AppListing";
import { baseListingAppearance, BaseTablePreview } from "./BaseAppPreview";

export function BaseDirectoryCover({ hasTables }: { hasTables: boolean }) {
  return (
    <li className="col-span-full">
      <article
        aria-labelledby="base-cover-title"
        className="grid min-w-0 items-center gap-5 rounded-2xl border border-info/18 bg-info/7 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:p-6 dark:border-info/28 dark:bg-info/12"
      >
        <div className="flex min-w-0 flex-col items-start gap-3">
          <AppListingIcon icon={Table2Icon} tone={baseListingAppearance.icon} size="md" />
          <div>
            <h3 id="base-cover-title" className="text-2xl font-semibold tracking-tight">
              <T>Base</T>
            </h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              <T>View and edit your project tables.</T>
            </p>
          </div>
          <div className={baseListingAppearance.action}>
            <Button
              size="lg"
              render={
                hasTables ? (
                  <Link to="/apps/base" />
                ) : (
                  <Link to="/apps/catalog/$entry" params={{ entry: BOTTEGA_BASE_APP_ID }} />
                )
              }
            >
              {hasTables ? <T>Open Base</T> : <T>View app</T>}
              <ArrowRightIcon aria-hidden />
            </Button>
          </div>
        </div>
        <div
          inert
          className="min-w-0 overflow-hidden rounded-xl border border-border bg-background shadow-sm"
        >
          <BaseTablePreview cover />
        </div>
      </article>
    </li>
  );
}
