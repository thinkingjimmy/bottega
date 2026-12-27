/**
 * [INPUT]: Target environmentId, dataId, visible table names, and optional injectable commands for tests.
 * [OUTPUT]: Space dialog allowing users to grant or revoke per-project read-only agent access to selected visible tables of an isolated appData dataset.
 * [POS]: Opened from SpaceAppDataPage so projects (for example Second Brain) can explicitly read specific App datasets via MCP without leaking private tables.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataGrantSummary,
  AppDataId,
  AppDataListGrantsResult,
  AppDataRevokeProjectResult,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import { T, Var, useGT } from "gt-react";
import { ShieldCheckIcon, Trash2Icon } from "lucide-react";
import { useContext, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { environmentProjects } from "~/state/projects";
import {
  appDataGrantProject,
  appDataListGrants,
  appDataRevokeProject,
  runAppCommand,
} from "../apps/appRpc";

export interface AppDataGrantsCommands {
  readonly grantsAtom: Atom.Atom<AsyncResult.AsyncResult<AppDataListGrantsResult, unknown>>;
  readonly grantProject: (
    environmentId: EnvironmentId,
    input: {
      readonly dataId: AppDataId;
      readonly projectId: ProjectId;
      readonly allowedTables: ReadonlyArray<string>;
    },
  ) => Promise<AppDataGrantSummary>;
  readonly revokeProject: (
    environmentId: EnvironmentId,
    input: { readonly dataId: AppDataId; readonly projectId: ProjectId },
  ) => Promise<AppDataRevokeProjectResult>;
}

export function AppDataGrantsDialog({
  environmentId,
  dataId,
  datasetName,
  visibleTableNames,
  commands,
  onClose,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly dataId: AppDataId;
  readonly datasetName: string;
  readonly visibleTableNames: ReadonlyArray<string>;
  readonly commands?: AppDataGrantsCommands | undefined;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const allProjects = useAtomValue(environmentProjects.projectsAtom);
  const envProjects = allProjects.filter((project) => project.environmentId === environmentId);
  const projectNameById = new Map(envProjects.map((project) => [project.id, project.title]));

  const liveGrantsAtom = appDataListGrants({ environmentId, input: { dataId } });
  const grantsResult = useAtomValue(commands?.grantsAtom ?? liveGrantsAtom);
  const loading = grantsResult._tag === "Initial" || grantsResult.waiting;
  const grants: ReadonlyArray<AppDataGrantSummary> = AsyncResult.isSuccess(grantsResult)
    ? grantsResult.value.grants
    : [];
  const loadError =
    grantsResult._tag === "Failure" && !grantsResult.waiting
      ? gt`Could not load project grants.`
      : null;

  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [tableOverrides, setTableOverrides] = useState<{
    readonly projectId: string;
    readonly tables: ReadonlyArray<string>;
  } | null>(null);

  const effectiveProjectId = selectedProjectId || envProjects[0]?.id || "";
  const existingGrantForProject = grants.find((grant) => grant.projectId === effectiveProjectId);
  const activeSelection =
    tableOverrides?.projectId === effectiveProjectId
      ? tableOverrides.tables
      : (existingGrantForProject?.allowedTables ?? []);
  const effectiveTables = activeSelection.filter((name) => visibleTableNames.includes(name));
  const error = actionError ?? loadError;

  function toggleTable(tableName: string) {
    if (!effectiveProjectId) return;
    const next = effectiveTables.includes(tableName)
      ? effectiveTables.filter((name) => name !== tableName)
      : [...effectiveTables, tableName];
    setTableOverrides({ projectId: effectiveProjectId, tables: next });
  }

  async function handleGrant() {
    if (!effectiveProjectId || effectiveTables.length === 0 || saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const payload = {
        dataId,
        projectId: effectiveProjectId as ProjectId,
        allowedTables: effectiveTables,
      };
      if (commands) {
        await commands.grantProject(environmentId, payload);
      } else {
        await runAppCommand(registry, appDataGrantProject, {
          environmentId,
          input: payload,
        });
        registry.refresh(liveGrantsAtom);
      }
      setTableOverrides(null);
      toastManager.add({
        type: "success",
        title: gt`Updated read-only access for ${projectNameById.get(effectiveProjectId as ProjectId) ?? effectiveProjectId}`,
      });
      onChanged();
    } catch (cause) {
      setActionError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not grant project access.`,
      );
    }
    setSaving(false);
  }

  async function handleRevoke(projectId: ProjectId) {
    if (saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const payload = { dataId, projectId };
      if (commands) {
        await commands.revokeProject(environmentId, payload);
      } else {
        await runAppCommand(registry, appDataRevokeProject, {
          environmentId,
          input: payload,
        });
        registry.refresh(liveGrantsAtom);
      }
      setTableOverrides(null);
      toastManager.add({
        type: "info",
        title: gt`Revoked access for ${projectNameById.get(projectId) ?? projectId}`,
      });
      onChanged();
    } catch (cause) {
      setActionError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not revoke project access.`,
      );
    }
    setSaving(false);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <span className="inline-flex items-center gap-2">
              <ShieldCheckIcon className="size-4 text-muted-foreground" />
              <T>Project read-only access</T>
            </span>
          </DialogTitle>
          <DialogDescription>
            <T>
              Choose which projects can query visible tables in <Var>{datasetName}</Var> through
              read-only agent tools. Hidden tables are never shared.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-4">
            {loading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Spinner size="sm" />
                <T>Loading authorized projects…</T>
              </div>
            ) : grants.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-foreground">
                  <T>Authorized projects</T>
                </h3>
                <ul className="space-y-1.5">
                  {grants.map((grant) => (
                    <li
                      key={grant.projectId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">
                          {projectNameById.get(grant.projectId) ?? grant.projectId}
                        </div>
                        <div className="truncate text-muted-foreground">
                          {grant.allowedTables.join(", ")}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost-muted"
                        disabled={saving}
                        aria-label={gt`Revoke access`}
                        onClick={() => void handleRevoke(grant.projectId)}
                      >
                        <Trash2Icon className="size-3.5" />
                        <T>Revoke</T>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                <T>No projects currently have access to this dataset.</T>
              </p>
            )}

            <div className="space-y-3 border-t border-border/70 pt-3">
              <h3 className="text-xs font-medium text-foreground">
                <T>Grant or update project access</T>
              </h3>
              {envProjects.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>No projects are available on this computer.</T>
                </p>
              ) : visibleTableNames.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>This dataset has no visible tables to share yet.</T>
                </p>
              ) : (
                <>
                  <label className="block space-y-1 text-xs">
                    <span className="text-muted-foreground">
                      <T>Project</T>
                    </span>
                    <select
                      value={effectiveProjectId}
                      onChange={(event) => {
                        setSelectedProjectId(event.target.value);
                        setTableOverrides(null);
                      }}
                      className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring"
                    >
                      {envProjects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.title}
                        </option>
                      ))}
                    </select>
                  </label>

                  <fieldset className="space-y-1.5">
                    <legend className="text-xs text-muted-foreground">
                      <T>Allowed visible tables</T>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {visibleTableNames.map((tableName) => {
                        const checked = effectiveTables.includes(tableName);
                        return (
                          <label
                            key={tableName}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTable(tableName)}
                            />
                            <span className="font-mono">{tableName}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <Button
                    type="button"
                    size="sm"
                    disabled={saving || !effectiveProjectId || effectiveTables.length === 0}
                    onClick={() => void handleGrant()}
                  >
                    {saving ? <Spinner size="sm" /> : null}
                    <T>Save access</T>
                  </Button>
                </>
              )}
            </div>

            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose disabled={saving} render={<Button variant="outline" disabled={saving} />}>
            <T>Done</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
