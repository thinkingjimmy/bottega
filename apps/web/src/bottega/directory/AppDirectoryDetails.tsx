/**
 * [INPUT]: Directory route, project App summaries, and built-in listings.
 * [OUTPUT]: Entry details, App links, and sidebar controls.
 * [POS]: The directory's detail surface. App data loads only in the full App page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { Link, Navigate } from "@tanstack/react-router";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import { T } from "gt-react";
import { AppWindow } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, type ButtonSize } from "~/components/ui/button";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentQuery } from "~/state/query";
import { useAppSidebarToggle } from "../apps/appNavigation";
import { appList } from "../apps/appRpc";
import { AppOptions, type AppOption } from "../apps/authoring/AppOptions";
import { useEditApp } from "../apps/authoring/useEditApp";
import { DirectoryLayout } from "./AppDirectory";
import { DeveloperAppListing } from "./DeveloperAppListing";
import { SpaceAppListing } from "./space/SpaceAppListing";
import { useDirectorySidebarEntry, type DevEntry } from "./directorySettings";

function Intro({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof AppWindow;
  title: ReactNode;
  description: ReactNode;
}) {
  return (
    <div className="flex items-start gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-border bg-card">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <h1 className="break-words text-xl font-semibold">{title}</h1>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function SidebarToggleButton({
  added,
  available = true,
  size = "sm",
  toggle,
}: {
  added: boolean;
  available?: boolean;
  size?: ButtonSize;
  toggle: () => void | Promise<void>;
}) {
  return (
    <Button
      type="button"
      size={size}
      variant="outline"
      disabled={!available}
      onClick={() => void toggle()}
    >
      {added ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
    </Button>
  );
}

function AppSidebarToggle({
  app,
  environmentId,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
}) {
  const pin = useAppSidebarToggle(app, environmentId);
  return <SidebarToggleButton {...pin} />;
}

function DevDetails({ entry }: { entry: DevEntry }) {
  const [added, setAdded] = useDirectorySidebarEntry(entry);
  return (
    <DeveloperAppListing
      entry={entry}
      sidebarAction={
        <SidebarToggleButton added={added} size="xl" toggle={() => setAdded((value) => !value)} />
      }
    />
  );
}

function SpaceDetails() {
  const [added, setAdded] = useDirectorySidebarEntry("space");
  return (
    <SpaceAppListing
      sidebarAction={
        <SidebarToggleButton added={added} size="xl" toggle={() => setAdded((value) => !value)} />
      }
    />
  );
}

function PublishedActions({
  app,
  environmentId,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
}) {
  const edit = useEditApp(app, environmentId);
  const [option, setOption] = useState<AppOption | null>(null);
  return (
    <>
      <Intro icon={AppWindow} title={app.name} description={app.description} />
      <div className="space-y-3 rounded-lg border border-border p-3">
        <p className="text-sm text-muted-foreground">{app.projectName}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            render={
              <Link
                to="/apps/$projectId/$appId"
                params={{ projectId: app.projectId, appId: app.appId }}
                search={{ environmentId }}
              />
            }
          >
            <T>Open app</T>
          </Button>
          <Button size="sm" variant="outline" disabled={!edit.available} onClick={edit.edit}>
            <T>Edit app</T>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setOption("versions")}>
            <T>Versions</T>
          </Button>
          <AppSidebarToggle app={app} environmentId={environmentId} />
        </div>
      </div>
      <AppOptions
        app={app}
        environmentId={environmentId}
        option={option}
        close={() => setOption(null)}
      />
    </>
  );
}

function PublishedDetails({
  entry,
  projectId,
  environmentId,
}: {
  entry: string;
  projectId: ProjectId;
  environmentId: EnvironmentId;
}) {
  const apps = useEnvironmentQuery(appList({ environmentId, input: { projectId } }));
  const app = apps.data?.find(({ appId }) => appId === entry);
  return app ? (
    <PublishedActions app={app} environmentId={environmentId} />
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      {apps.isPending ? <T>Loading app…</T> : <T>This app is unavailable.</T>}
    </p>
  );
}

export function AppDirectoryDetails({
  entry,
  projectId,
  environmentId,
}: {
  entry: string;
  projectId?: ProjectId;
  environmentId?: EnvironmentId;
}) {
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const host = environmentId ?? primary;
  return (
    <DirectoryLayout detail>
      {projectId ? (
        host ? (
          <PublishedDetails entry={entry} projectId={projectId} environmentId={host} />
        ) : (
          <T>This app is unavailable.</T>
        )
      ) : entry === "space" ? (
        <SpaceDetails />
      ) : entry === BOTTEGA_BASE_APP_ID ? (
        <Navigate to="/apps/catalog/$entry" params={{ entry: "space" }} replace />
      ) : entry === "pull-requests" || entry === "issues" ? (
        <DevDetails entry={entry} />
      ) : (
        <T>This app is unavailable.</T>
      )}
    </DirectoryLayout>
  );
}
