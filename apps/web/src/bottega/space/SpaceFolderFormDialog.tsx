/**
 * [INPUT]: Create or edit mode, target project/parent context, writable destinations, and save callbacks.
 * [OUTPUT]: Native Bottega Dialog for creating a new Space folder (with Project selector from Space Home) or editing a folder's name and description.
 * [POS]: Shared folder form dialog invoked from SpaceCreateMenu, empty folder states, and folder ••• menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
  type EnvironmentId,
  type ProjectId,
  type SpaceFolderId,
  type SpaceFolderSummary,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useContext, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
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
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { runAppCommand } from "../apps/appRpc";
import { spaceProjectFilterKey } from "./spaceFeed.logic";
import { createSpaceFolder, updateSpaceFolder } from "./spaceFolderRpc";
import type { ScopedSpaceFolder } from "./spaceFolders.logic";

export type SpaceFolderFormState =
  | {
      readonly mode: "create";
      readonly fromHome: boolean;
      readonly pickerKeys?: ReadonlySet<string>;
      readonly environmentId?: EnvironmentId | undefined;
      readonly projectId?: ProjectId | null | undefined;
      readonly parentId?: SpaceFolderId | null | undefined;
      readonly locationLabel?: string | undefined;
      readonly defaultProjectKey?: string | undefined;
    }
  | {
      readonly mode: "edit";
      readonly folder: ScopedSpaceFolder;
      readonly locationLabel: string;
    };

function useWritableFolderDestinations() {
  const gt = useGT();
  const projects = useProjects();
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const hosts = environments
    .filter((host) => host.connection.phase === "connected" && writable.has(host.environmentId))
    .toSorted((a, b) => Number(b.environmentId === primary) - Number(a.environmentId === primary));
  const writableConnectedEnvIds = new Set(hosts.map((host) => host.environmentId));

  const destinations = hosts.flatMap(({ environmentId, label }) => {
    const withHost = (name: string) => (environments.length > 1 ? `${name} · ${label}` : name);
    const projectOptions = projects
      .filter((project) => project.environmentId === environmentId && !project.isScratch)
      .map((project) => ({
        value: spaceProjectFilterKey(environmentId, project.id),
        label: withHost(project.title),
        shortLabel: project.title,
        environmentId,
        projectId: project.id as ProjectId | null,
      }));
    return [
      ...projectOptions,
      {
        value: `personal:${environmentId}`,
        label: withHost(gt`Uncategorized`),
        shortLabel: gt`Uncategorized`,
        environmentId,
        projectId: null as ProjectId | null,
      },
    ];
  });

  return { destinations, writableConnectedEnvIds };
}

export function SpaceFolderFormDialog({
  state,
  onClose,
  onSaved,
}: {
  readonly state: SpaceFolderFormState;
  readonly onClose: () => void;
  readonly onSaved?: (
    folder: SpaceFolderSummary,
    context: { readonly environmentId: EnvironmentId; readonly projectKey: string },
  ) => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const { destinations: available, writableConnectedEnvIds } = useWritableFolderDestinations();
  const destinations =
    state.mode === "create" && state.pickerKeys
      ? available.filter((option) => state.pickerKeys?.has(option.value))
      : available;
  const isEdit = state.mode === "edit";
  const showProjectPicker =
    state.mode === "create" && (state.fromHome || state.pickerKeys !== undefined);

  const initialKey = (() => {
    if (!showProjectPicker) return null;
    if (state.defaultProjectKey) {
      const matched = destinations.find((d) => d.value === state.defaultProjectKey);
      if (matched) return matched.value;
    }
    return destinations[0]?.value ?? null;
  })();

  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(initialKey);
  const [name, setName] = useState(() => (isEdit ? state.folder.name : ""));
  const [description, setDescription] = useState(() =>
    isEdit ? (state.folder.description ?? "") : "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const selectedDestination = showProjectPicker
    ? destinations.find((option) => option.value === selectedProjectKey)
    : undefined;
  const targetEnvironmentAvailable = showProjectPicker
    ? selectedDestination !== undefined
    : state.mode === "edit"
      ? writableConnectedEnvIds.has(state.folder.environmentId)
      : state.environmentId !== undefined && writableConnectedEnvIds.has(state.environmentId);
  const selectedHostUnavailable = showProjectPicker
    ? selectedProjectKey !== null && selectedDestination === undefined
    : !targetEnvironmentAvailable;

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !submitting && targetEnvironmentAvailable;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    const trimmedDesc = description.trim();
    try {
      if (state.mode === "edit") {
        const updated = await runAppCommand(registry, updateSpaceFolder, {
          environmentId: state.folder.environmentId,
          input: {
            id: state.folder.id,
            name: trimmedName,
            description: trimmedDesc.length > 0 ? trimmedDesc : null,
          },
        });
        onSaved?.(updated, {
          environmentId: state.folder.environmentId,
          projectKey:
            state.folder.projectId === null
              ? `personal:${state.folder.environmentId}`
              : spaceProjectFilterKey(state.folder.environmentId, state.folder.projectId),
        });
        onClose();
        return;
      }

      const targetEnvId = showProjectPicker
        ? selectedDestination!.environmentId
        : state.environmentId!;
      const targetProjectId = showProjectPicker
        ? selectedDestination!.projectId
        : (state.projectId ?? null);
      const targetParentId = showProjectPicker ? null : (state.parentId ?? null);
      const targetProjectLabel = showProjectPicker
        ? selectedDestination!.shortLabel
        : (state.locationLabel ?? gt`Uncategorized`);
      const rememberedKey =
        targetProjectId === null
          ? `personal:${targetEnvId}`
          : spaceProjectFilterKey(targetEnvId, targetProjectId);

      const created = await runAppCommand(registry, createSpaceFolder, {
        environmentId: targetEnvId,
        input: {
          projectId: targetProjectId,
          name: trimmedName,
          ...(trimmedDesc.length > 0 ? { description: trimmedDesc } : {}),
          ...(targetParentId !== null ? { parentId: targetParentId } : {}),
        },
      });
      toastManager.add({
        type: "info",
        title: gt`Created folder "${{ name: created.name }}" in ${{ project: targetProjectLabel }}`,
      });
      onSaved?.(created, { environmentId: targetEnvId, projectKey: rememberedKey });
      onClose();
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : isEdit
            ? gt`Could not update this folder.`
            : gt`Could not create this folder.`,
      );
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogPopup className="max-w-md" initialFocus={nameInputRef} showCloseButton={!submitting}>
        <form className="flex min-h-0 flex-col" onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>{isEdit ? <T>Edit folder</T> : <T>New folder</T>}</DialogTitle>
            {!showProjectPicker && state.locationLabel ? (
              <p className="truncate text-xs text-muted-foreground">{state.locationLabel}</p>
            ) : null}
          </DialogHeader>

          <DialogPanel>
            {showProjectPicker ? (
              <div className="space-y-1.5">
                <Label htmlFor="space-folder-project">
                  <T>Project</T>
                </Label>
                <Select
                  items={destinations}
                  value={selectedDestination?.value ?? null}
                  onValueChange={(value, details) => {
                    // Base UI tries to restore the initial project when the chosen host disconnects.
                    if (!selectedDestination && details.reason === "none") {
                      details.cancel();
                      return;
                    }
                    setSelectedProjectKey(value);
                  }}
                  disabled={destinations.length === 0 || submitting}
                >
                  <SelectTrigger id="space-folder-project">
                    <SelectValue
                      placeholder={
                        selectedHostUnavailable
                          ? gt`Selected host unavailable`
                          : destinations.length > 0
                            ? gt`Select a project`
                            : gt`Connect to a host to create a folder.`
                      }
                    />
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {destinations.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        <span className="block truncate">{option.label}</span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                {state.fromHome ? (
                  <p className="text-2xs leading-snug text-muted-foreground">
                    <T>
                      Defaults to your last-used project. Inside a project folder, folders are
                      created directly in place.
                    </T>
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="space-folder-name">
                <T>Folder name</T>
              </Label>
              <Input
                ref={nameInputRef}
                id="space-folder-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={gt`e.g. Website Redesign`}
                maxLength={SPACE_FOLDER_NAME_MAX_LENGTH}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="space-folder-description">
                <T>Short description (optional)</T>
              </Label>
              <Input
                id="space-folder-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={gt`Describe what belongs in this folder…`}
                maxLength={SPACE_FOLDER_DESCRIPTION_MAX_LENGTH}
                disabled={submitting}
              />
            </div>

            {selectedHostUnavailable && !showProjectPicker ? (
              <p role="status" className="text-xs text-muted-foreground">
                <T>This host is currently unavailable.</T>
              </p>
            ) : null}

            {error ? (
              <p role="alert" className="text-xs text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </DialogPanel>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? <Spinner size="sm" /> : null}
              {isEdit ? <T>Save</T> : <T>Create</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
