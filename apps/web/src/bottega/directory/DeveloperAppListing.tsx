/**
 * [INPUT]: Built-in App metadata, shared listing layout, list and settings links, and host Git discovery.
 * [OUTPUT]: Developer App detail pages with an App preview, actions, and requirements.
 * [POS]: PR and Issue listings in the App directory.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { ArrowRightIcon, ArrowUpRightIcon, SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentQuery } from "~/state/query";
import { sourceControlEnvironment } from "~/state/sourceControl";
import { isVisibleSettingsPath } from "../featureVisibility";
import { builtinEntries } from "./AppDirectory";
import { AppListingHeader, AppListingIcon } from "./AppListing";
import { DeveloperAppPreview } from "./DeveloperAppPreview";
import { developerAppLinks, developerAppSettingsLinks, type DevEntry } from "./directorySettings";

function Requirements({ entry }: { entry: DevEntry }) {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const isPullRequests = entry === "pull-requests";
  const { data } = useEnvironmentQuery(
    isPullRequests && environmentId
      ? sourceControlEnvironment.discovery({ environmentId, input: {} })
      : null,
  );
  const gitMissing =
    data?.versionControlSystems.some(
      (system) => system.kind === "git" && system.status === "available",
    ) === false;

  return (
    <section
      aria-labelledby="developer-app-requirements"
      className="space-y-2 border-t border-border pt-5"
    >
      <h2 id="developer-app-requirements" className="text-base font-semibold">
        <T>Requirements</T>
      </h2>
      <p className="max-w-xl text-sm text-muted-foreground">
        {isPullRequests ? (
          <T>Git on the host and a project with a remote repository on a supported platform.</T>
        ) : (
          <T>A project with a remote repository on a supported issue tracker.</T>
        )}
      </p>
      {gitMissing ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            <T>Git is missing on this host.</T>
          </span>
          <a
            href="https://git-scm.com/install/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-foreground underline underline-offset-2"
          >
            <T>Install Git</T>
            <ArrowUpRightIcon aria-hidden className="size-3.5" />
          </a>
        </p>
      ) : null}
    </section>
  );
}

export function DeveloperAppListing({
  entry,
  sidebarAction,
}: {
  entry: DevEntry;
  sidebarAction: ReactNode;
}) {
  const { icon, iconTone, actionTone, title, description } = builtinEntries[entry];
  const settings = developerAppSettingsLinks[entry];

  return (
    <>
      <AppListingHeader
        icon={<AppListingIcon icon={icon} tone={iconTone} />}
        title={title}
        description={description}
        actions={
          <>
            <div className={cn("[--primary-foreground:#fff]", actionTone)}>
              <Button size="xl" render={<Link {...developerAppLinks[entry]} />}>
                <T>Open</T>
                <ArrowRightIcon aria-hidden />
              </Button>
            </div>
            {sidebarAction}
            {isVisibleSettingsPath(settings.to) ? (
              <Button size="xl" variant="outline" render={<Link {...settings} />}>
                <SettingsIcon aria-hidden />
                <T>Settings</T>
              </Button>
            ) : null}
          </>
        }
      />
      <DeveloperAppPreview entry={entry} />
      <Requirements entry={entry} />
    </>
  );
}
