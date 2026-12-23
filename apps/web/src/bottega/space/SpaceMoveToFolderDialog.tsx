/**
 * [INPUT]: Target artifact, Base table, or folder to move, the SpaceFolderIndex, and project metadata.
 * [OUTPUT]: Project-scoped Move to folder dialog with folder search, cycle-prevention disabled rows, and inline + New folder creation.
 * [POS]: Shared organizing dialog launched from Space cards/rows, folder ••• menus, and full-screen Open Artifact / Base topbars.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  SPACE_FOLDER_NAME_MAX_LENGTH,
  type OpenArtifactId,
  type SpaceFolderId,
} from "@t3tools/contracts/bottega";
import { T, useGT } from "gt-react";
import { CheckIcon, FolderIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useContext, useState } from "react";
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
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { runAppCommand } from "../apps/appRpc";
import {
  createSpaceFolder,
  moveSpaceFolderItems,
  updateSpaceFolder,
  type SpaceFolderEnvironmentStatus,
} from "./spaceFolderRpc";
import {
  buildFlatProjectFolderTree,
  getFolderById,
  getFolderForItem,
  isFolderSelfOrDescendant,
  type ScopedSpaceFolder,
  type SpaceFolderIndex,
} from "./spaceFolders.logic";
import { SpaceProjectIcon } from "./SpaceProjectIcon";

export type SpaceMoveTarget =
  | {
      readonly kind: "artifact";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId | null;
      readonly projectName: string | null;
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly title: string;
    }
  | {
      readonly kind: "base";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly projectName: string;
      readonly tableId?: string | undefined;
      readonly tableName: string;
      readonly title: string;
    }
  | {
      readonly kind: "folder";
      readonly folder: ScopedSpaceFolder;
      readonly projectName: string | null;
    };

export function SpaceMoveToFolderDialog({
  target,
  folderIndex,
  catalogStatus,
  onClose,
}: {
  readonly target: SpaceMoveTarget;
  readonly folderIndex: SpaceFolderIndex;
  readonly catalogStatus: SpaceFolderEnvironmentStatus;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const projects = useProjects();

  const environmentId =
    target.kind === "folder" ? target.folder.environmentId : target.environmentId;
  const projectId = target.kind === "folder" ? target.folder.projectId : target.projectId;
  const targetTitle = target.kind === "folder" ? target.folder.name : target.title;
  const projectRecord =
    projectId !== null
      ? (projects.find(
          (project) => project.environmentId === environmentId && project.id === projectId,
        ) ?? null)
      : null;
  const projectLabel =
    projectId === null || projectRecord?.isScratch
      ? gt`Uncategorized`
      : (projectRecord?.title ?? target.projectName ?? projectId);

  const catalogReady = catalogStatus === "ready";

  const [pickedDestId, setPickedDestId] = useState<SpaceFolderId | null | undefined>(undefined);
  const [filterQuery, setFilterQuery] = useState("");
  const [creatingInline, setCreatingInline] = useState(false);
  const [inlineFolderName, setInlineFolderName] = useState("");
  const [createdInlineFolders, setCreatedInlineFolders] = useState<
    ReadonlyArray<ScopedSpaceFolder>
  >([]);
  const [creatingFolderBusy, setCreatingFolderBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mergedIndex: SpaceFolderIndex =
    createdInlineFolders.length === 0
      ? folderIndex
      : (() => {
          const folderByKey = new Map(folderIndex.folderByKey);
          const folders = [...folderIndex.folders];
          for (const created of createdInlineFolders) {
            const key = `${created.environmentId}\0${created.id}`;
            if (!folderByKey.has(key)) {
              folderByKey.set(key, created);
              folders.push(created);
            }
          }
          return {
            folders,
            folderByKey,
            folderIdByItemKey: folderIndex.folderIdByItemKey,
          };
        })();

  const liveTargetFolder =
    target.kind === "folder" ? getFolderById(mergedIndex, environmentId, target.folder.id) : null;
  const targetFolderMissing = target.kind === "folder" && catalogReady && liveTargetFolder === null;
  const currentParentId: SpaceFolderId | null =
    target.kind === "folder"
      ? (liveTargetFolder?.parentId ?? null)
      : (getFolderForItem(mergedIndex, target)?.id ?? null);

  const selectedDestId =
    pickedDestId !== undefined ? pickedDestId : catalogReady ? currentParentId : undefined;
  const selectedDestExists =
    selectedDestId === null ||
    (selectedDestId !== undefined &&
      getFolderById(mergedIndex, environmentId, selectedDestId) !== null);

  const flatTree = buildFlatProjectFolderTree(mergedIndex, environmentId, projectId);
  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleTree = normalizedQuery
    ? flatTree.filter(({ folder }) => folder.name.toLowerCase().includes(normalizedQuery))
    : flatTree;

  const isUnchangedDestination = catalogReady && selectedDestId === currentParentId;
  const isMoveDisabled =
    !catalogReady ||
    targetFolderMissing ||
    selectedDestId === undefined ||
    !selectedDestExists ||
    isUnchangedDestination ||
    submitting ||
    creatingFolderBusy ||
    (target.kind === "folder" &&
      selectedDestId !== null &&
      isFolderSelfOrDescendant(mergedIndex, environmentId, selectedDestId, target.folder.id));

  async function handleCreateInlineFolder() {
    const trimmed = inlineFolderName.trim();
    if (!trimmed || creatingFolderBusy || !catalogReady) return;
    setCreatingFolderBusy(true);
    setError(null);
    try {
      const created = await runAppCommand(registry, createSpaceFolder, {
        environmentId,
        input: {
          projectId,
          name: trimmed,
          parentId: null,
        },
      });
      const scoped: ScopedSpaceFolder = { ...created, environmentId };
      setCreatedInlineFolders((prev) => [...prev, scoped]);
      setPickedDestId(created.id);
      setCreatingInline(false);
      setInlineFolderName("");
      setFilterQuery("");
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not create this folder.`,
      );
    }
    setCreatingFolderBusy(false);
  }

  async function handleConfirmMove() {
    if (isMoveDisabled || selectedDestId === undefined) return;
    setSubmitting(true);
    setError(null);
    try {
      const destLabel =
        selectedDestId === null
          ? gt`${{ project: projectLabel }} (Top level)`
          : (getFolderById(mergedIndex, environmentId, selectedDestId)?.name ?? projectLabel);

      if (target.kind === "folder") {
        await runAppCommand(registry, updateSpaceFolder, {
          environmentId,
          input: {
            id: target.folder.id,
            parentId: selectedDestId,
          },
        });
      } else {
        const ref =
          target.kind === "artifact"
            ? ({ kind: "artifact", artifactId: target.artifactId } as const)
            : ({
                kind: "base",
                projectId: target.projectId,
                ...(target.tableId?.trim()
                  ? { tableId: target.tableId.trim() }
                  : { tableName: target.tableName }),
              } as const);
        await runAppCommand(registry, moveSpaceFolderItems, {
          environmentId,
          input: {
            items: [ref],
            folderId: selectedDestId,
          },
        });
      }

      toastManager.add({
        type: "info",
        title: gt`Moved "${{ name: targetTitle }}" to "${{ destination: destLabel }}"`,
      });
      onClose();
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not move "${{ name: targetTitle }}".`,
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
      <DialogPopup className="max-w-md" showCloseButton={!submitting}>
        <DialogHeader>
          <DialogTitle>
            <T>Move to folder</T>
          </DialogTitle>
          <p className="truncate text-xs text-muted-foreground">
            {targetTitle} · {projectLabel}
          </p>
        </DialogHeader>

        <DialogPanel>
          <InputGroup variant="subtle">
            <InputGroupAddon>
              <SearchIcon aria-hidden className="size-3.5 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={filterQuery}
              onChange={(event) => setFilterQuery(event.target.value)}
              placeholder={gt`Filter folders in this project…`}
              aria-label={gt`Filter folders in this project`}
              disabled={submitting || !catalogReady}
            />
          </InputGroup>

          <div
            role="listbox"
            aria-label={gt`Destination folder`}
            className="flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-lg border border-border bg-muted/20 p-1"
          >
            {!catalogReady ? (
              catalogStatus === "failed" ? (
                <p
                  role="alert"
                  className="px-3 py-6 text-center text-xs text-destructive-foreground"
                >
                  <T>Could not load folders.</T>
                </p>
              ) : (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2 px-3 py-6 text-xs text-muted-foreground"
                >
                  <Spinner size="sm" />
                  <T>Loading folders…</T>
                </div>
              )
            ) : targetFolderMissing ? (
              <p role="alert" className="px-3 py-6 text-center text-xs text-destructive-foreground">
                <T>This folder is no longer available.</T>
              </p>
            ) : (
              <>
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedDestId === null}
                  onClick={() => setPickedDestId(null)}
                  disabled={submitting}
                  className={cn(
                    "flex min-h-9.5 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    selectedDestId === null
                      ? "bg-accent font-medium text-foreground"
                      : "text-foreground hover:bg-muted/70",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <SpaceProjectIcon
                      project={projectRecord}
                      projectId={projectRecord?.isScratch ? null : projectId}
                      environmentId={environmentId}
                      fallbackTitle={projectLabel}
                      size="sm"
                    />
                    <span className="truncate">{gt`${{ project: projectLabel }} (Top level)`}</span>
                    {currentParentId === null ? (
                      <span className="shrink-0 text-2xs font-normal text-muted-foreground">
                        (<T>Current</T>)
                      </span>
                    ) : null}
                  </span>
                  {selectedDestId === null ? (
                    <CheckIcon aria-hidden className="size-4 shrink-0" />
                  ) : null}
                </button>

                {visibleTree.map(({ folder, depth }) => {
                  const disabled =
                    target.kind === "folder" &&
                    isFolderSelfOrDescendant(
                      mergedIndex,
                      environmentId,
                      folder.id,
                      target.folder.id,
                    );
                  const selected = !disabled && selectedDestId === folder.id;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={disabled || submitting}
                      onClick={() => setPickedDestId(folder.id)}
                      style={{ paddingLeft: `${12 + (depth + 1) * 18}px` }}
                      className={cn(
                        "flex min-h-9.5 w-full items-center justify-between gap-2 rounded-md pr-2.5 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        disabled
                          ? "cursor-not-allowed opacity-45"
                          : selected
                            ? "cursor-pointer bg-accent font-medium text-foreground"
                            : "cursor-pointer text-foreground hover:bg-muted/70",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{folder.name}</span>
                        {currentParentId === folder.id ? (
                          <span className="shrink-0 text-2xs font-normal text-muted-foreground">
                            (<T>Current</T>)
                          </span>
                        ) : null}
                        {disabled ? (
                          <span className="shrink-0 text-2xs font-normal text-muted-foreground">
                            (<T>Can't move a folder inside itself</T>)
                          </span>
                        ) : null}
                      </span>
                      {selected ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
                    </button>
                  );
                })}

                {normalizedQuery && visibleTree.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                    <T>No matching folders.</T>
                  </p>
                ) : null}
              </>
            )}
          </div>

          {creatingInline ? (
            <div className="flex items-center gap-2">
              <Input
                value={inlineFolderName}
                onChange={(event) => setInlineFolderName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleCreateInlineFolder();
                  }
                }}
                placeholder={gt`e.g. Website Redesign`}
                aria-label={gt`New folder name`}
                maxLength={SPACE_FOLDER_NAME_MAX_LENGTH}
                autoFocus
                disabled={creatingFolderBusy}
              />
              <Button
                type="button"
                size="sm"
                disabled={inlineFolderName.trim().length === 0 || creatingFolderBusy}
                onClick={() => void handleCreateInlineFolder()}
              >
                {creatingFolderBusy ? <Spinner size="sm" /> : null}
                <T>Create</T>
              </Button>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </DialogPanel>

        <DialogFooter className="items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="sm:mr-auto"
            disabled={!catalogReady || targetFolderMissing || submitting || creatingFolderBusy}
            onClick={() => setCreatingInline((prev) => !prev)}
          >
            <PlusIcon className="size-3.5" />
            <T>New folder</T>
          </Button>
          <div className="flex w-full justify-end gap-2 sm:w-auto">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <T>Cancel</T>
            </Button>
            <Button
              type="button"
              disabled={isMoveDisabled}
              onClick={() => void handleConfirmMove()}
            >
              {submitting ? <Spinner size="sm" /> : null}
              <T>Move here</T>
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
