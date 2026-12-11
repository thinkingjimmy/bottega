/**
 * [INPUT]: Connected projects, default project selection, and the ProjectDb blank-table command.
 * [OUTPUT]: Minimal modal to create a blank Base table in a chosen project with optional sidebar pinning.
 * [POS]: Triggered from the Base creation tile inside Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { BOTTEGA_BASE_APP_ID, type EnvironmentId, type ProjectId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useContext, useState } from "react";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { createBlankTable, runAppCommand } from "../apps/appRpc";
import { SPACE_TYPE_META, SpaceTypeIcon } from "./spaceTypes";
import { recordBaseTableOpened } from "./useSpaceCatalog";

export function CreateBaseDialog({
  open,
  onOpenChange,
  defaultProjectKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultProjectKey?: string | undefined;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const projects = useProjects();
  const { environments } = useEnvironments();
  const envLabels = new Map(environments.map((env) => [env.environmentId, env.label]));
  const multiEnvironment = environments.length > 1;

  const projectOptions = projects
    .filter((project) => !project.isScratch)
    .map((project) => ({
      key: `${project.environmentId}:${project.id}`,
      environmentId: project.environmentId,
      projectId: project.id,
      label:
        multiEnvironment && envLabels.get(project.environmentId)
          ? `${project.title} · ${envLabels.get(project.environmentId)}`
          : project.title,
    }));

  const fallbackKey =
    (defaultProjectKey && projectOptions.some((item) => item.key === defaultProjectKey)
      ? defaultProjectKey
      : projectOptions[0]?.key) ?? "";

  const [selectedKey, setSelectedKey] = useState(fallbackKey);
  const [name, setName] = useState("");
  const [pinToSidebar, setPinToSidebar] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveKey = projectOptions.some((item) => item.key === selectedKey)
    ? selectedKey
    : fallbackKey;
  const selected = projectOptions.find((item) => item.key === effectiveKey) ?? null;

  function resetAndClose() {
    setName("");
    setPinToSidebar(false);
    setError(null);
    onOpenChange(false);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!selected || !trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await runAppCommand(registry, createBlankTable, {
        environmentId: selected.environmentId,
        input: {
          projectId: selected.projectId,
          name: trimmed,
          pinToSidebar,
        },
      });
      recordBaseTableOpened(selected.environmentId, selected.projectId, created.name);
      setSubmitting(false);
      resetAndClose();
      await navigate({
        to: "/apps/$projectId/$appId",
        params: {
          projectId: selected.projectId as ProjectId,
          appId: BOTTEGA_BASE_APP_ID,
        },
        search: {
          ...(selected.environmentId === primaryEnvironmentId
            ? {}
            : { environmentId: selected.environmentId as EnvironmentId }),
          route: created.route,
          from: "space",
        },
      });
    } catch (cause) {
      setSubmitting(false);
      const message =
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not create the Base table.`;
      setError(message);
      toastManager.add({ type: "error", title: message });
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          resetAndClose();
        } else {
          setSelectedKey(fallbackKey);
          setError(null);
          onOpenChange(true);
        }
      }}
    >
      <DialogPopup className="max-w-md">
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "grid size-8.5 shrink-0 place-items-center rounded-lg",
                  SPACE_TYPE_META.base.washClass,
                )}
              >
                <SpaceTypeIcon type="base" className="size-4.5" strokeWidth={1.7} />
              </span>
              <DialogTitle>
                <T>New Base table</T>
              </DialogTitle>
            </div>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="space-base-project">
                  <T>Project</T>
                </Label>
                <select
                  id="space-base-project"
                  value={effectiveKey}
                  onChange={(event) => setSelectedKey(event.target.value)}
                  disabled={projectOptions.length === 0 || submitting}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset disabled:opacity-50"
                >
                  {projectOptions.length === 0 ? (
                    <option value="">{gt`No projects available`}</option>
                  ) : (
                    projectOptions.map((option) => (
                      <option key={option.key} value={option.key}>
                        {option.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="space-base-name">
                  <T>Table name</T>
                </Label>
                <Input
                  id="space-base-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={gt`e.g. Release checklist`}
                  maxLength={120}
                  autoFocus
                  disabled={submitting}
                />
              </div>
              {error ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {error}
                </p>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter className="items-center justify-between sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
              <Checkbox
                checked={pinToSidebar}
                onCheckedChange={(checked) => setPinToSidebar(checked === true)}
                disabled={submitting}
              />
              <span>
                <T>Pin to sidebar</T>
              </span>
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={resetAndClose} disabled={submitting}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" disabled={!selected || name.trim().length === 0 || submitting}>
                <T>Create</T>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
