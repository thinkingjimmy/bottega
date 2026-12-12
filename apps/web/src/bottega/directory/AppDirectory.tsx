/**
 * [INPUT]: Shared listing icons, built-in App glyphs, and App and Base table indexes from connected environments.
 * [OUTPUT]: The App directory, built-in App metadata, shared catalog state, and page layout.
 * [POS]: The main entry point at /apps.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { AppSummary, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AppWindow, ChevronLeft } from "lucide-react";
import { T } from "gt-react";
import type { ReactNode } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { IssueGlyph } from "~/components/issue/issuePresentation";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { SidebarInset } from "~/components/ui/sidebar";
import { isElectron } from "~/env";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useConnectedEnvironmentIds } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { appList } from "../apps/appRpc";
import { SpaceGlyph } from "../space/spaceTypes";
import { directoryCatalogGroups, directoryEnvironmentIds } from "./AppDirectory.logic";
import { AppListingIcon } from "./AppListing";
import { DEVELOPER_APP_ENTRIES } from "./directorySettings";

const directoryCatalog = environmentAtomList("bottega:directory:catalog", (environmentId) =>
  appList({ environmentId, input: { baseCatalog: true } }),
);

export function useDirectoryCatalog() {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const connected = useConnectedEnvironmentIds();
  const environments = directoryEnvironmentIds(primary, connected);
  const results = useAtomValue(directoryCatalog(environmentIdsKey(environments)));
  return directoryCatalogGroups(environments, results);
}

export const builtinEntries = {
  space: {
    icon: SpaceGlyph,
    iconTone: "border-[#254ba3] bg-[#2d55b2]",
    actionTone: "[--primary:#2d55b2]",
    title: <T>Space</T>,
    description: <T>Create and manage your Base tables and local creations.</T>,
  },
  "pull-requests": {
    icon: PullRequestGlyph.pullRequest,
    iconTone: "border-[#413293] bg-[#5241b6]",
    actionTone: "[--primary:#5241b6]",
    title: <T>Pull Requests</T>,
    description: <T>Review pull requests across your projects.</T>,
  },
  issues: {
    icon: IssueGlyph.issue,
    iconTone: "border-[#0c5b51] bg-[#126f62]",
    actionTone: "[--primary:#126f62]",
    title: <T>Issues</T>,
    description: <T>Find and track issues across your projects.</T>,
  },
};

export function DirectoryLayout({
  children,
  detail,
  appTitle,
}: {
  children: ReactNode;
  detail?: boolean;
  appTitle?: ReactNode;
}) {
  return (
    <SidebarInset>
      <WorkspacePageHeader electron={isElectron}>
        {detail ? (
          <Link
            to="/apps"
            className="[-webkit-app-region:no-drag] flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
            <T>Apps</T>
          </Link>
        ) : (
          <h1 className="text-sm font-medium">
            <T>Apps</T>
          </h1>
        )}
        {appTitle ? (
          <h1 className="flex items-center gap-1.5 text-sm font-medium">{appTitle}</h1>
        ) : null}
      </WorkspacePageHeader>
      <main className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-7">{children}</div>
      </main>
    </SidebarInset>
  );
}

function Card({
  entry,
  environmentId,
  projectId,
  label,
  description,
  icon,
  project,
}: {
  entry: string;
  environmentId?: EnvironmentId;
  projectId?: ProjectId;
  label: ReactNode;
  description: ReactNode;
  project?: string;
  icon?: ReactNode;
}) {
  return (
    <li className="min-w-0">
      <Link
        to="/apps/catalog/$entry"
        params={{ entry }}
        search={{
          ...(environmentId ? { environmentId } : {}),
          ...(projectId ? { projectId } : {}),
        }}
        className="flex h-full min-w-0 items-start gap-3 rounded-lg border border-border bg-card p-3 hover:bg-muted"
      >
        {icon ?? (
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
            <AppWindow className="size-4" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{label}</span>
          {project ? (
            <span className="block truncate text-xs text-muted-foreground">{project}</span>
          ) : null}
          {description ? (
            <span className="mt-1 block break-words text-xs text-muted-foreground">
              {description}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function BuiltinCard({ entry }: { entry: keyof typeof builtinEntries }) {
  const { title, description, icon, iconTone } = builtinEntries[entry];
  return (
    <Card
      entry={entry}
      label={title}
      description={description}
      icon={<AppListingIcon icon={icon} tone={iconTone} size="sm" />}
    />
  );
}

function ProjectCards({
  environmentId,
  publishedApps,
  failed,
}: {
  environmentId: EnvironmentId;
  publishedApps: ReadonlyArray<AppSummary>;
  failed: boolean;
}) {
  return (
    <>
      {publishedApps.map((app) => (
        <Card
          key={JSON.stringify([app.projectId, app.appId])}
          entry={app.appId}
          projectId={app.projectId}
          environmentId={environmentId}
          label={app.name}
          project={app.projectName}
          description={app.description}
        />
      ))}
      {failed ? (
        <li className="text-sm text-muted-foreground">
          <T>Could not load apps.</T>
        </li>
      ) : null}
    </>
  );
}

export function AppDirectory() {
  const { groups } = useDirectoryCatalog();
  return (
    <DirectoryLayout>
      <section aria-labelledby="directory-project-apps">
        <h2 id="directory-project-apps" className="mb-2 text-sm font-medium">
          <T>Workspace</T>
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          <BuiltinCard entry="space" />
          {groups.map((group) => (
            <ProjectCards key={group.environmentId} {...group} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="directory-dev">
        <h2 id="directory-dev" className="mb-2 text-sm font-medium">
          <T>Dev</T>
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {DEVELOPER_APP_ENTRIES.map((entry) => (
            <BuiltinCard key={entry} entry={entry} />
          ))}
        </ul>
      </section>
    </DirectoryLayout>
  );
}
