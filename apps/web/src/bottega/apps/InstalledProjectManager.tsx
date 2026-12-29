/**
 * [INPUT]: An installed project package, its owning environment and the visible project list.
 * [OUTPUT]: Native project selection and consent, with destructive actions only in management mode.
 * [POS]: Used after install, in the Apps directory, and from a project App’s host-owned switcher.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledProjectChange,
  InstalledProjectChangeResult,
  InstalledProjectSummary,
} from "@t3tools/contracts/bottega";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useContext, useState } from "react";
import { AppIcon } from "./AppIcon";
import { openCommandPalette } from "~/commandPaletteBus";
import { Button } from "~/components/ui/button";
import { environmentProjects } from "~/state/projects";
import { installedAppsChangeProject, runAppCommand } from "./appRpc";
import { useAppReleaseError } from "./useAppReleaseError";

import { AccessRules, WriteLimits } from "./WorkspaceAccess";

export function InstalledProjectManager({
  app,
  environmentId,
  onChange,
  initiallyOpen = false,
  selectionOnly = false,
}: {
  readonly app: InstalledProjectSummary;
  readonly environmentId: EnvironmentId;
  readonly onChange?: (value: InstalledProjectSummary | undefined) => void;
  readonly initiallyOpen?: boolean;
  readonly selectionOnly?: boolean;
}) {
  const gt = useGT();
  const message = useAppReleaseError();
  const registry = useContext(RegistryContext);
  const projects = useAtomValue(environmentProjects.projectsAtom).filter(
    (project) => project.environmentId === environmentId && project.archivedAt == null,
  );
  const [choose, setChoose] = useState(initiallyOpen);
  const [pending, setPending] = useState<InstalledProjectChangeResult["pending"]>();
  const [remove, setRemove] =
    useState<Extract<InstalledProjectChange, { action: "unbind" | "uninstall" | "rollback" }>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = { installationId: app.installationId, snapshotId: app.snapshotId };
  async function change(input: InstalledProjectChange) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await runAppCommand(registry, installedAppsChangeProject, {
        environmentId,
        input,
      });
      setPending(result.pending);
      setRemove(undefined);
      setChoose(input.action === "cancel");
      if (result.installation || input.action === "uninstall") onChange?.(result.installation);
    } catch (cause) {
      setError(message(cause, gt`Could not update this App.`));
      setRemove(undefined);
      setPending(undefined);
    }
    setBusy(false);
  }
  const isUpgrade =
    pending && app.bindings.some((binding) => binding.projectId === pending.projectId);
  const other = app.snapshots.find((item) => item.snapshotId !== app.snapshotId);
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <AppIcon icon={app.icon} size="card" />
        <strong dir="auto">{app.name}</strong>
        <span className="font-mono text-xs text-muted-foreground">v{app.version}</span>
        <span className="ms-auto text-xs text-muted-foreground">
          <T>Desktop only</T>
        </span>
      </div>
      {!app.canManage && !app.bindings.length ? (
        <p className="text-xs text-muted-foreground">
          <T>Manage access on a device with full permissions.</T>
        </p>
      ) : null}
      {pending && app.canManage ? (
        <div className="space-y-3">
          <p className="break-all text-xs text-muted-foreground" dir="ltr">
            {app.repo ?? app.packageId}
          </p>
          <p className="font-medium" dir="auto">
            {pending.projectName}
          </p>
          {isUpgrade ? (
            <div className="space-y-1">
              <p className="text-xs font-medium">
                <T>Current access</T>
              </p>
              {pending.currentRead.length ? (
                <AccessRules read={pending.currentRead} write={pending.currentWrite} />
              ) : (
                <T>No access</T>
              )}
            </div>
          ) : null}
          <div className="space-y-1">
            {isUpgrade ? (
              <p className="text-xs font-medium">
                <T>Additional access</T>
              </p>
            ) : null}
            <AccessRules read={pending.read} write={pending.write} />
            <WriteLimits limits={pending.writeLimits ?? []} write={pending.write} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => void change({ ...ref, action: "cancel", ticket: pending.ticket })}
            >
              <T>Choose another project</T>
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void change({
                  ...ref,
                  action: "confirm",
                  ticket: pending.ticket,
                  decision: "decline",
                })
              }
            >
              {isUpgrade ? <T>Keep current access</T> : <T>Decline</T>}
            </Button>
            {!isUpgrade && pending.read.length > 0 && pending.write.length > 0 ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void change({
                    ...ref,
                    action: "confirm",
                    ticket: pending.ticket,
                    decision: "view",
                  })
                }
              >
                <T>Allow viewing only</T>
              </Button>
            ) : null}
            <Button
              disabled={busy}
              onClick={() =>
                void change({
                  ...ref,
                  action: "confirm",
                  ticket: pending.ticket,
                  decision: "allow",
                })
              }
            >
              <T>Allow</T>
            </Button>
          </div>
        </div>
      ) : remove && app.canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-auto text-xs text-muted-foreground">
            {remove.action === "rollback" ? (
              <T>Restore the previous version?</T>
            ) : remove.action === "unbind" ? (
              <T>
                Unlinking removes read access and this project’s App entry. Files and drafts stay in
                the project.
              </T>
            ) : (
              <T>Project files and saved drafts will be kept.</T>
            )}
          </span>
          <Button variant="outline" disabled={busy} onClick={() => setRemove(undefined)}>
            <T>Cancel</T>
          </Button>
          <Button disabled={busy} onClick={() => void change(remove)}>
            {remove.action === "unbind" ? (
              <T>Unlink</T>
            ) : remove.action === "rollback" ? (
              <T>Restore</T>
            ) : (
              <T>Uninstall</T>
            )}
          </Button>
        </div>
      ) : choose && app.canManage ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            <T>Choose a project</T>
          </p>
          {projects
            .filter((project) => !app.bindings.some((b) => b.projectId === project.id))
            .map((project) => (
              <button
                key={project.id}
                type="button"
                disabled={busy}
                onClick={() => void change({ ...ref, action: "prepare", projectId: project.id })}
                className="block w-full truncate rounded-md px-2 py-2 text-start hover:bg-muted"
                dir="auto"
              >
                {project.title}
              </button>
            ))}
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => openCommandPalette({ open: "add-project" })}
            >
              <T>Add project</T>
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setChoose(false)}>
              <T>Cancel</T>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {app.bindings.map((b) => (
            <div key={b.bindingId} className="flex flex-wrap items-center gap-2">
              <span dir="auto" className="min-w-0 flex-1 truncate">
                {b.projectName}
              </span>
              {app.canManage && (b.pendingRead.length || b.pendingWrite.length) ? (
                <Button
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  onClick={() => void change({ ...ref, action: "prepare", projectId: b.projectId })}
                >
                  <T>Review access</T>
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {!b.canRead ? (
                    <T>This version needs new read access.</T>
                  ) : b.canWrite ? (
                    <T>Read and write</T>
                  ) : (
                    <T>View only</T>
                  )}
                </span>
              )}
              {(b.canRead || (app.canManage && !b.pendingRead.length)) &&
              (!app.canManage || (!b.pendingRead.length && !b.pendingWrite.length)) ? (
                <Link
                  to="/apps/installed/$installationId"
                  params={{ installationId: app.installationId }}
                  search={{ environmentId, bindingId: b.bindingId }}
                  className="rounded-md px-2 py-1 text-xs font-medium hover:bg-muted"
                >
                  <T>Open</T>
                </Link>
              ) : null}
              {app.canManage && !selectionOnly ? (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setRemove({ ...ref, action: "unbind", bindingId: b.bindingId })}
                >
                  <T>Unlink</T>
                </Button>
              ) : null}
            </div>
          ))}
          {app.canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => setChoose(true)}>
                {app.bindings.length ? <T>Link another project</T> : <T>Choose a project</T>}
              </Button>
              {!selectionOnly && other ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setRemove({ ...ref, action: "rollback", targetSnapshotId: other.snapshotId })
                  }
                >
                  <T>Restore</T> v{other.version}
                </Button>
              ) : null}
              {!selectionOnly ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setRemove({ ...ref, action: "uninstall" })}
                >
                  <T>Uninstall</T>
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
