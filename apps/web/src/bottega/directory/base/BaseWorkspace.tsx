/**
 * [INPUT]: The directory's Base table indexes and the existing App pin actions.
 * [OUTPUT]: The Base workspace with tables grouped by project.
 * [POS]: Opens from the Base showcase and links to each project's Base App.
 * [PROTOCOL]: Update this header when making changes.
 */

import { baseTableRoute, type AppSummary, type EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, FolderIcon, PinIcon, Table2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { useEnvironments } from "~/state/environments";
import { useAppSidebarToggle } from "../../apps/appNavigation";
import { DirectoryLayout, useDirectoryCatalog } from "../AppDirectory";

function BaseTableRow({
  app,
  environmentId,
  name,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
  name: string;
}) {
  const gt = useGT();
  const route = baseTableRoute(name);
  const { added, available, toggle } = useAppSidebarToggle(app, environmentId, route);
  return (
    <li className="relative flex min-h-13 items-center gap-0.5 px-3 hover:bg-accent/40">
      <Link
        to="/apps/$projectId/$appId"
        params={{ projectId: app.projectId, appId: app.appId }}
        search={{ environmentId, route }}
        className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        <Table2Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{name}</span>
      </Link>
      <div className="relative z-10 mr-2 shrink-0">
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={gt("Pin {table} to sidebar", { table: name })}
          aria-pressed={added}
          title={added ? gt("Remove from sidebar") : gt("Add to sidebar")}
          disabled={!available}
          onClick={() => void toggle()}
        >
          <PinIcon aria-hidden fill={added ? "currentColor" : "none"} />
        </Button>
      </div>
      <ChevronRightIcon aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground" />
    </li>
  );
}

function BaseProjectTables({
  app,
  tables,
  environmentId,
  environmentLabel,
}: {
  app: AppSummary;
  tables: NonNullable<AppSummary["baseTables"]>;
  environmentId: EnvironmentId;
  environmentLabel: string | undefined;
}) {
  const title = environmentLabel ? app.projectName + " · " + environmentLabel : app.projectName;
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
        <FolderIcon aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{title}</span>
      </h3>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {tables.map(({ name }) => (
          <BaseTableRow key={name} app={app} environmentId={environmentId} name={name} />
        ))}
      </ul>
    </section>
  );
}

export function BaseWorkspace() {
  const { groups, hasBaseTables } = useDirectoryCatalog();
  const { environments } = useEnvironments();
  const names = new Map(environments.map(({ environmentId, label }) => [environmentId, label]));
  const pending = groups.some((group) => group.pending);
  const failed = groups.some((group) => group.failed);
  return (
    <DirectoryLayout
      detail
      appTitle={
        <>
          <span className="grid size-6 place-items-center rounded-md bg-info/12 text-info-foreground">
            <Table2Icon aria-hidden className="size-4" />
          </span>
          <T>Base</T>
        </>
      }
    >
      <section aria-labelledby="all-base-title" className="space-y-5">
        <h2 id="all-base-title" className="text-2xl font-semibold tracking-tight">
          <T>All Base</T>
        </h2>
        {groups.flatMap(({ baseProjects, environmentId }) =>
          baseProjects.map(({ app, tables }) => (
            <BaseProjectTables
              key={JSON.stringify([environmentId, app.projectId])}
              app={app}
              tables={tables}
              environmentId={environmentId}
              environmentLabel={groups.length > 1 ? names.get(environmentId) : undefined}
            />
          )),
        )}
        {pending || failed || !hasBaseTables ? (
          <p role="status" className="text-sm text-muted-foreground">
            {pending ? (
              <T>Loading tables…</T>
            ) : failed ? (
              <T>Could not load tables.</T>
            ) : groups.length === 0 ? (
              <T>Connect to a host to see its tables.</T>
            ) : (
              <T>No Base tables yet.</T>
            )}
          </p>
        ) : null}
      </section>
    </DirectoryLayout>
  );
}
