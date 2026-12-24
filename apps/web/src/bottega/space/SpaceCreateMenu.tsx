/**
 * [INPUT]: Space type metadata, active project or folder context, writable hosts, projects, Design Systems, and creation commands.
 * [OUTPUT]: A New menu (including New folder) and a creation form for blank Base tables and Open Artifacts with folder placement and Design System selection.
 * [POS]: Creation entry point in the Space page header.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import {
  AuthOrchestrationOperateScope,
  type BottegaDesignOptions,
  type BottegaDesignStyle,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import {
  BOTTEGA_DESIGN_PRESET_LIST,
  BOTTEGA_DESIGN_PRESET_META,
  PROJECT_DESIGN_FILENAME,
  isBottegaDesignBuiltinStyle,
  resolveBottegaDesignOptions,
  serializeBottegaDesignOptions,
  updateBottegaDesignMode,
  updateBottegaDesignStyle,
} from "@t3tools/shared/bottega/designOptions";
import {
  BOTTEGA_DESIGN_COPY,
  BOTTEGA_DESIGN_MODE_LIST,
  BOTTEGA_DESIGN_MODE_META,
  formatBottegaDesignModeLabel,
} from "@t3tools/shared/bottega/designOptionsCopy";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronDownIcon, FolderPlusIcon, PaletteIcon, PlusIcon } from "lucide-react";
import { Fragment, useContext, useRef, useState, type RefObject } from "react";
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
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentsWithScope } from "~/state/session";
import { createBlankTable, createOpenArtifact, runAppCommand } from "../apps/appRpc";
import { DesignStyleSwatch } from "../skills/DesignStyleSwatch";
import { useProjectDesignFile } from "../skills/useProjectDesignFile";
import { savePendingSpaceDesignOptions } from "./spaceDesignDefaults";
import { spaceProjectFilterKey, type SpaceItem, type SpaceOpenTarget } from "./spaceFeed.logic";
import { moveSpaceFolderItems, type SpaceFolderEnvironmentStatus } from "./spaceFolderRpc";
import {
  EMPTY_SPACE_FOLDER_INDEX,
  getCompatibleDesignSystems,
  getFolderById,
  hasFolderChainDefaultDesignSystem,
  resolveCreateItemDesignPayload,
  resolveFolderDefaultDesignSystem,
  type ScopedSpaceFolder,
  type SpaceDesignSystemSelection,
  type SpaceFolderIndex,
} from "./spaceFolders.logic";
import {
  SPACE_CREATION_GROUPS,
  SPACE_TYPE_META,
  SpaceTypeIcon,
  type SpaceCreationTypeId,
} from "./spaceTypes";

export interface SpaceCreateLocationContext {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly projectLabel: string;
  readonly pickerKeys?: ReadonlySet<string> | undefined;
  readonly baseKeys?: ReadonlySet<string> | undefined;
  readonly folder: ScopedSpaceFolder | null;
}

interface SpaceCreateProps {
  readonly projectKey: string;
  readonly disabled?: boolean | undefined;
  readonly catalogPending?: boolean | undefined;
  readonly folderEnvironmentStatusById?:
    | ReadonlyMap<EnvironmentId, SpaceFolderEnvironmentStatus>
    | undefined;
  readonly createContext?: SpaceCreateLocationContext | null | undefined;
  readonly folderIndex?: SpaceFolderIndex | undefined;
  readonly items?: ReadonlyArray<SpaceItem> | undefined;
  readonly onNewFolder?: (() => void) | undefined;
  readonly onRememberProjectKey?: ((projectKey: string) => void) | undefined;
  readonly onCreated: (item: SpaceOpenTarget) => void;
}

export function SpaceCreateMenu({
  projectKey,
  disabled = false,
  catalogPending = false,
  folderEnvironmentStatusById,
  createContext = null,
  folderIndex = EMPTY_SPACE_FOLDER_INDEX,
  items = [],
  onNewFolder,
  onRememberProjectKey,
  onCreated,
}: SpaceCreateProps) {
  const translate = useMessages();
  const [type, setType] = useState<SpaceCreationTypeId | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Menu>
        <MenuTrigger
          ref={trigger}
          disabled={disabled}
          render={
            <Button
              size="md"
              disabled={disabled}
              className="group [-webkit-app-region:no-drag] [--primary:var(--foreground)] [--primary-foreground:var(--background)]"
            />
          }
        >
          <PlusIcon aria-hidden className="size-4" />
          <T>New</T>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 opacity-80 group-aria-expanded:rotate-180"
          />
        </MenuTrigger>
        <MenuPopup surface="solid" align="end" sideOffset={6} className="min-w-44">
          {onNewFolder ? (
            <>
              <MenuItem className="min-h-10 sm:min-h-8" onClick={onNewFolder}>
                <span className="grid size-5.5 shrink-0 place-items-center rounded-md bg-muted text-foreground">
                  <FolderPlusIcon className="size-3.5" strokeWidth={1.75} />
                </span>
                <T>New folder</T>
              </MenuItem>
              <MenuSeparator />
            </>
          ) : null}
          {SPACE_CREATION_GROUPS.map((group, index) => (
            <Fragment key={group[0]}>
              {index > 0 ? <MenuSeparator /> : null}
              {group.map((id) => (
                <MenuItem
                  key={id}
                  disabled={id === "base" && createContext?.baseKeys?.size === 0}
                  className="min-h-10 sm:min-h-8"
                  onClick={() => setType(id)}
                >
                  <span
                    className={cn(
                      "grid size-5.5 shrink-0 place-items-center rounded-md",
                      SPACE_TYPE_META[id].washClass,
                    )}
                  >
                    <SpaceTypeIcon type={id} className="size-3.5" strokeWidth={1.7} />
                  </span>
                  {translate(SPACE_TYPE_META[id].label)}
                </MenuItem>
              ))}
            </Fragment>
          ))}
        </MenuPopup>
      </Menu>
      {type ? (
        <CreateSpaceItemDialog
          type={type}
          projectKey={projectKey}
          catalogPending={catalogPending}
          folderEnvironmentStatusById={folderEnvironmentStatusById}
          createContext={createContext}
          folderIndex={folderIndex}
          items={items}
          trigger={trigger}
          onClose={() => setType(null)}
          onRememberProjectKey={onRememberProjectKey}
          onCreated={(item) => {
            setType(null);
            onCreated(item);
          }}
        />
      ) : null}
    </>
  );
}

function useDestinations(type: SpaceCreationTypeId, context: SpaceCreateLocationContext | null) {
  const gt = useGT();
  const projects = useProjects();
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const hosts = environments
    .filter((host) => host.connection.phase === "connected" && writable.has(host.environmentId))
    .toSorted((a, b) => Number(b.environmentId === primary) - Number(a.environmentId === primary));

  return hosts.flatMap(({ environmentId, label }) => {
    const withHost = (name: string) => (environments.length > 1 ? `${name} · ${label}` : name);
    const options = projects
      .filter(
        (project) =>
          project.environmentId === environmentId &&
          (!project.isScratch ||
            type === "base" ||
            (context?.environmentId === environmentId && context.folder?.projectId === project.id)),
      )
      .toSorted((a, b) => Number(Boolean(a.isScratch)) - Number(Boolean(b.isScratch)))
      .map((project) => ({
        value: spaceProjectFilterKey(environmentId, project.id),
        label: withHost(project.isScratch ? gt`Uncategorized` : project.title),
        shortLabel: project.isScratch ? gt`Uncategorized` : project.title,
        environmentId,
        projectId: project.id as ProjectId | null,
      }));
    if (type === "base") return options;
    return [
      {
        value: `personal:${environmentId}`,
        label: withHost(gt`Uncategorized`),
        shortLabel: gt`Uncategorized`,
        environmentId,
        projectId: null as ProjectId | null,
      },
      ...options,
    ];
  });
}

function CreateSpaceItemDialog({
  type,
  projectKey,
  catalogPending,
  folderEnvironmentStatusById,
  createContext,
  folderIndex,
  items,
  trigger,
  onClose,
  onRememberProjectKey,
  onCreated,
}: {
  readonly type: SpaceCreationTypeId;
  readonly projectKey: string;
  readonly catalogPending: boolean;
  readonly folderEnvironmentStatusById?:
    | ReadonlyMap<EnvironmentId, SpaceFolderEnvironmentStatus>
    | undefined;
  readonly createContext: SpaceCreateLocationContext | null;
  readonly folderIndex: SpaceFolderIndex;
  readonly items: ReadonlyArray<SpaceItem>;
  readonly trigger: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
  readonly onRememberProjectKey?: ((projectKey: string) => void) | undefined;
  readonly onCreated: (item: SpaceOpenTarget) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const registry = useContext(RegistryContext);
  const isBase = type === "base";
  const [origin] = useState(createContext);
  const available = useDestinations(type, origin);
  const pickerKeys = isBase && origin?.projectId === null ? origin.baseKeys : origin?.pickerKeys;
  const destinations = pickerKeys
    ? available.filter((option) => pickerKeys.has(option.value))
    : available;
  const isDesign = type === "design";
  const supportsDesignSystem = type === "design" || type === "slides";

  // Capture the originating locked project/folder context when the dialog opens so transient
  // catalog failures or removals cannot silently downgrade an open dialog to the project root.
  const lockedContext =
    origin && !pickerKeys && (!isBase || origin.projectId !== null) ? origin : null;
  const lockedKey = lockedContext
    ? lockedContext.projectId === null
      ? `personal:${lockedContext.environmentId}`
      : spaceProjectFilterKey(lockedContext.environmentId, lockedContext.projectId)
    : null;

  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (lockedKey !== null) return lockedKey;
    return origin || projectKey === "all" || projectKey === "personal"
      ? (destinations[0]?.value ?? null)
      : projectKey;
  });
  const selected = destinations.find((option) => option.value === selectedKey);

  const lockedEnvFolderStatus =
    lockedContext && folderEnvironmentStatusById
      ? (folderEnvironmentStatusById.get(lockedContext.environmentId) ?? "pending")
      : "ready";
  const liveLockedFolder =
    lockedContext?.folder && lockedEnvFolderStatus === "ready"
      ? getFolderById(folderIndex, lockedContext.environmentId, lockedContext.folder.id)
      : null;
  const targetFolder =
    lockedContext?.folder &&
    liveLockedFolder &&
    selected &&
    liveLockedFolder.environmentId === selected.environmentId &&
    liveLockedFolder.projectId === selected.projectId
      ? liveLockedFolder
      : null;
  const lockedTargetAvailable =
    lockedContext === null
      ? true
      : lockedContext.folder === null
        ? selected !== undefined
        : targetFolder !== null;

  const resolvedFolderDs =
    supportsDesignSystem && targetFolder && selected
      ? resolveFolderDefaultDesignSystem(
          folderIndex,
          items,
          selected.environmentId,
          targetFolder.id,
        )
      : null;

  const compatibleDesignSystems =
    supportsDesignSystem && selected
      ? getCompatibleDesignSystems(items, selected.environmentId, selected.projectId)
      : [];

  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [pinToSidebar, setPinToSidebar] = useState(false);
  const [designOptions, setDesignOptions] = useState<BottegaDesignOptions | undefined>(undefined);
  const [designSystemSelection, setDesignSystemSelection] = useState<SpaceDesignSystemSelection>({
    kind: "auto",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveSelection: SpaceDesignSystemSelection =
    designSystemSelection.kind === "explicit" &&
    !compatibleDesignSystems.some((ds) => ds.artifactId === designSystemSelection.artifactId)
      ? { kind: "auto" }
      : designSystemSelection;

  const displayedDesignSystemId =
    effectiveSelection.kind === "explicit"
      ? effectiveSelection.artifactId
      : effectiveSelection.kind === "none"
        ? null
        : (resolvedFolderDs?.artifact.artifactId ?? null);

  const awaitingFolderDefaultDs =
    supportsDesignSystem &&
    targetFolder !== null &&
    effectiveSelection.kind === "auto" &&
    catalogPending &&
    resolvedFolderDs === null &&
    hasFolderChainDefaultDesignSystem(folderIndex, targetFolder.environmentId, targetFolder.id);

  const { hasProjectDesignFile } = useProjectDesignFile({
    environmentId: selected?.environmentId,
    projectId: selected?.projectId,
    enabled: isDesign && selected !== undefined && selected.projectId !== null,
  });
  const resolvedDesign = resolveBottegaDesignOptions(designOptions, hasProjectDesignFile);
  const hasSelectedDesignSystem = displayedDesignSystemId !== null;
  const styleSelectValue: BottegaDesignStyle | "design-system" = hasSelectedDesignSystem
    ? designOptions?.style !== undefined && designOptions.style !== "none"
      ? designOptions.style
      : "design-system"
    : resolvedDesign.style;
  const defaultName = isBase
    ? ""
    : artifactCardTitle({ openArtifactType: type, message: "" }, translate);
  const title = name.trim() || defaultName;
  const canCreate =
    selected !== undefined &&
    lockedTargetAvailable &&
    !awaitingFolderDefaultDs &&
    title.length > 0 &&
    !submitting;

  const locationSubtitle = lockedContext
    ? lockedContext.folder
      ? `${lockedContext.projectLabel} / ${liveLockedFolder?.name ?? lockedContext.folder.name}`
      : gt`${{ project: lockedContext.projectLabel }} (Top level)`
    : null;

  const designSystemCaption = awaitingFolderDefaultDs
    ? gt`Loading folder design system…`
    : resolvedFolderDs !== null && displayedDesignSystemId === resolvedFolderDs.artifact.artifactId
      ? resolvedFolderDs.source === "folder"
        ? gt`Pre-selected from "${{ folder: resolvedFolderDs.sourceFolder.name }}"`
        : gt`Inherited from "${{ folder: resolvedFolderDs.sourceFolder.name }}"`
      : compatibleDesignSystems.length > 0
        ? gt`Pick a design system from this project or Uncategorized`
        : gt`No design systems in this project yet`;
  const highlightDesignSystemCaption =
    resolvedFolderDs !== null && displayedDesignSystemId === resolvedFolderDs.artifact.artifactId;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canCreate) return;
    const { environmentId, projectId } = selected;
    const rememberedKey =
      projectId === null
        ? `personal:${environmentId}`
        : spaceProjectFilterKey(environmentId, projectId);
    setSubmitting(true);
    setError(null);
    try {
      if (type !== "base") {
        const designPayload = resolveCreateItemDesignPayload({
          type,
          projectId,
          folderId: targetFolder?.id ?? null,
          designOptions,
          selection: effectiveSelection,
          resolvedFolderDefaultDesignSystemId: resolvedFolderDs?.artifact.artifactId ?? null,
        });
        const artifact = await runAppCommand(registry, createOpenArtifact, {
          environmentId,
          input: {
            type,
            title,
            ...(projectId === null ? {} : { projectId }),
            ...(targetFolder ? { folderId: targetFolder.id } : {}),
            ...(designPayload.designOptions !== undefined
              ? { designOptions: designPayload.designOptions }
              : {}),
            ...(designPayload.designSystemId !== undefined
              ? { designSystemId: designPayload.designSystemId }
              : {}),
          },
        });
        if ((isDesign || type === "slides") && designPayload.pendingDesignOptions !== undefined) {
          savePendingSpaceDesignOptions(environmentId, artifact.id, {
            ...designPayload.pendingDesignOptions,
            artifactId: artifact.id,
          });
        }
        onRememberProjectKey?.(rememberedKey);
        onCreated({
          kind: "artifact",
          environmentId,
          artifactId: artifact.id,
          title: artifact.title ?? title,
          type: artifact.type ?? type,
          pinned: artifact.pinned ?? false,
        });
      } else if (projectId !== null) {
        const table = await runAppCommand(registry, createBlankTable, {
          environmentId,
          input: { projectId, name: title, pinToSidebar },
        });
        if (targetFolder) {
          try {
            await runAppCommand(registry, moveSpaceFolderItems, {
              environmentId,
              input: {
                items: [{ kind: "base", projectId, tableName: table.name }],
                folderId: targetFolder.id,
              },
            });
          } catch {
            toastManager.add({
              type: "warning",
              title: gt`Created "${{ name: table.name }}", but could not place it in the folder.`,
            });
          }
        }
        onRememberProjectKey?.(rememberedKey);
        onCreated({
          kind: "base",
          environmentId,
          projectId,
          tableName: table.name,
          route: table.route,
        });
      }
    } catch (cause) {
      setSubmitting(false);
      setError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : isBase
            ? gt`Could not create the Base table.`
            : gt`Could not create the artifact.`,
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
      <DialogPopup
        className="max-w-md"
        initialFocus={nameInput}
        finalFocus={trigger}
        showCloseButton={!submitting}
      >
        <form className="flex min-h-0 flex-col" onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-lg",
                  SPACE_TYPE_META[type].washClass,
                )}
              >
                <SpaceTypeIcon type={type} className="size-4.5" strokeWidth={1.7} />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle>
                  {isBase ? (
                    <T>New Base table</T>
                  ) : (
                    gt`New ${{ type: translate(SPACE_TYPE_META[type].label) }}`
                  )}
                </DialogTitle>
                {locationSubtitle ? (
                  <p className="truncate text-xs text-muted-foreground">{locationSubtitle}</p>
                ) : null}
              </div>
            </div>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-1.5">
              <Label htmlFor="space-create-name">{isBase ? <T>Table name</T> : <T>Name</T>}</Label>
              <Input
                ref={nameInput}
                id="space-create-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={isBase ? gt`e.g. Release checklist` : defaultName}
                maxLength={isBase ? 120 : 200}
                disabled={submitting}
              />
            </div>

            {!lockedContext ? (
              <div className="space-y-1.5">
                <Label htmlFor="space-create-project">
                  <T>Project</T>
                </Label>
                <Select
                  items={destinations}
                  value={selected?.value ?? null}
                  onValueChange={(key, details) => {
                    // Base UI tries to restore the initial project when the chosen host disconnects.
                    if (!selected && details.reason === "none") {
                      details.cancel();
                      return;
                    }
                    setSelectedKey(key);
                    const nextDestination = destinations.find((option) => option.value === key);
                    if (nextDestination && supportsDesignSystem) {
                      const nextCompatible = getCompatibleDesignSystems(
                        items,
                        nextDestination.environmentId,
                        nextDestination.projectId,
                      );
                      setDesignSystemSelection((current) =>
                        current.kind === "explicit" &&
                        nextCompatible.some((ds) => ds.artifactId === current.artifactId)
                          ? current
                          : { kind: "auto" },
                      );
                    }
                    setDesignOptions((current) => {
                      if (current?.style !== "project" && current?.style !== "none") return current;
                      const { style: _style, ...rest } = current;
                      return serializeBottegaDesignOptions(rest);
                    });
                  }}
                  disabled={destinations.length === 0 || submitting}
                >
                  <SelectTrigger id="space-create-project">
                    <SelectValue
                      placeholder={
                        destinations.length
                          ? gt`Select a project`
                          : isBase
                            ? gt`No projects available`
                            : gt`Connect to a host to create an artifact.`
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
              </div>
            ) : null}

            {supportsDesignSystem ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <Label id="space-create-design-system-label">
                    <T>Design system (optional)</T>
                  </Label>
                  <span
                    className={cn(
                      "text-2xs font-medium",
                      highlightDesignSystemCaption
                        ? "text-warning-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {designSystemCaption}
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-labelledby="space-create-design-system-label"
                  className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto pr-0.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={displayedDesignSystemId === null}
                    disabled={submitting}
                    data-space-design-system="none"
                    onClick={() => {
                      setDesignSystemSelection({ kind: "none" });
                      setDesignOptions((current) =>
                        current?.style === "project"
                          ? updateBottegaDesignStyle(current, "project", hasProjectDesignFile)
                          : current,
                      );
                    }}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors outline-none enabled:cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      displayedDesignSystemId === null
                        ? "border-foreground bg-muted/80"
                        : "border-border bg-muted/25 hover:bg-muted/50",
                    )}
                  >
                    <span className="truncate text-xs font-medium text-foreground">
                      <T>None</T>
                    </span>
                    <span className="truncate text-2xs text-muted-foreground">
                      <T>Start blank or use a style preset</T>
                    </span>
                  </button>
                  {compatibleDesignSystems.map((ds) => {
                    const checked = displayedDesignSystemId === ds.artifactId;
                    const sourceLabel =
                      ds.projectId === null
                        ? gt`Uncategorized`
                        : (selected?.shortLabel ?? ds.projectName ?? "");
                    return (
                      <button
                        key={ds.artifactId}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        disabled={submitting}
                        data-space-design-system={ds.artifactId}
                        onClick={() => {
                          setDesignSystemSelection({ kind: "explicit", artifactId: ds.artifactId });
                          setDesignOptions((current) => {
                            if (current?.style !== "none") return current;
                            const { style: _cleared, ...rest } = current;
                            return serializeBottegaDesignOptions(rest);
                          });
                        }}
                        className={cn(
                          "flex flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors outline-none enabled:cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                          checked
                            ? "border-foreground bg-muted/80"
                            : "border-border bg-muted/25 hover:bg-muted/50",
                        )}
                      >
                        <span className="truncate text-xs font-medium text-foreground">
                          {ds.title}
                        </span>
                        <span className="truncate text-2xs text-muted-foreground">
                          {sourceLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {isDesign ? (
              <>
                <div className="space-y-1.5">
                  <Label id="space-create-design-mode-label">
                    {translate(BOTTEGA_DESIGN_COPY.modeHeading)}
                  </Label>
                  <div
                    role="radiogroup"
                    aria-labelledby="space-create-design-mode-label"
                    className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/45 p-1"
                  >
                    {BOTTEGA_DESIGN_MODE_LIST.map((mode) => {
                      const active = resolvedDesign.mode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={submitting}
                          data-space-design-mode={mode.id}
                          onClick={() =>
                            setDesignOptions((current) =>
                              updateBottegaDesignMode(current, mode.id, hasProjectDesignFile),
                            )
                          }
                          className={cn(
                            "h-7 rounded-md px-2 text-xs font-medium transition-colors outline-none enabled:cursor-pointer focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset",
                            active
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <span className="block truncate">
                            {formatBottegaDesignModeLabel(mode.id, translate)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-2xs leading-snug text-muted-foreground">
                    {translate(BOTTEGA_DESIGN_MODE_META[resolvedDesign.mode].subtitle)}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="space-create-design-style">
                    {translate(BOTTEGA_DESIGN_COPY.styleHeading)}
                  </Label>
                  <Select
                    value={styleSelectValue}
                    onValueChange={(next) => {
                      if (!next) return;
                      if (next === "design-system") {
                        setDesignOptions((current) => {
                          if (!current || current.style === undefined) return current;
                          const { style: _cleared, ...rest } = current;
                          return serializeBottegaDesignOptions(rest);
                        });
                        return;
                      }
                      const style = next as BottegaDesignStyle;
                      if (style === "project" && !hasProjectDesignFile) return;
                      if (hasSelectedDesignSystem && style === "project") {
                        setDesignOptions((current) =>
                          serializeBottegaDesignOptions({ ...current, style: "project" }),
                        );
                        return;
                      }
                      setDesignOptions((current) =>
                        updateBottegaDesignStyle(current, style, hasProjectDesignFile),
                      );
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="space-create-design-style"
                      data-space-design-style-trigger=""
                    >
                      <SelectValue>
                        {() => (
                          <span className="flex min-w-0 items-center gap-2">
                            {styleSelectValue === "design-system" ? (
                              <span
                                aria-hidden
                                data-design-swatch="design-system"
                                className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-warning-surface text-warning-foreground ring-1 ring-inset ring-warning/32"
                              >
                                <PaletteIcon className="size-2.5" />
                              </span>
                            ) : (
                              <DesignStyleSwatch designStyle={styleSelectValue} />
                            )}
                            <span className="min-w-0 truncate">
                              {styleSelectValue === "design-system"
                                ? gt`Follow selected design system`
                                : styleSelectValue === "project"
                                  ? `${translate(BOTTEGA_DESIGN_COPY.projectPresetLabel)} (${PROJECT_DESIGN_FILENAME})`
                                  : styleSelectValue === "none"
                                    ? `${translate(BOTTEGA_DESIGN_COPY.noneLabel)} (${translate(BOTTEGA_DESIGN_COPY.noneSubtitle)})`
                                    : isBottegaDesignBuiltinStyle(styleSelectValue)
                                      ? BOTTEGA_DESIGN_PRESET_META[styleSelectValue].label
                                      : styleSelectValue}
                            </span>
                          </span>
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup alignItemWithTrigger={false}>
                      {hasSelectedDesignSystem ? (
                        <SelectItem value="design-system" data-space-design-style="design-system">
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden
                              data-design-swatch="design-system"
                              className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-warning-surface text-warning-foreground ring-1 ring-inset ring-warning/32"
                            >
                              <PaletteIcon className="size-2.5" />
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                              <T>Follow selected design system</T>
                            </span>
                            {styleSelectValue === "design-system" ? (
                              <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                            ) : null}
                          </span>
                        </SelectItem>
                      ) : null}
                      <SelectItem
                        value="project"
                        disabled={!hasProjectDesignFile}
                        data-space-design-style="project"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <DesignStyleSwatch designStyle="project" />
                          <span className="min-w-0 flex-1 truncate">
                            {translate(BOTTEGA_DESIGN_COPY.projectPresetLabel)}
                          </span>
                          <span className="shrink-0 text-2xs text-muted-foreground">
                            {hasProjectDesignFile
                              ? PROJECT_DESIGN_FILENAME
                              : translate(BOTTEGA_DESIGN_COPY.projectPresetNotFound)}
                          </span>
                          {styleSelectValue === "project" ? (
                            <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                          ) : null}
                        </span>
                      </SelectItem>
                      {!hasSelectedDesignSystem ? (
                        <SelectItem value="none" data-space-design-style="none">
                          <span className="flex min-w-0 items-center gap-2">
                            <DesignStyleSwatch designStyle="none" />
                            <span className="min-w-0 flex-1 truncate">
                              {translate(BOTTEGA_DESIGN_COPY.noneLabel)}
                            </span>
                            <span className="shrink-0 text-2xs text-muted-foreground">
                              {translate(BOTTEGA_DESIGN_COPY.noneSubtitle)}
                            </span>
                            {styleSelectValue === "none" ? (
                              <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                            ) : null}
                          </span>
                        </SelectItem>
                      ) : null}
                      <div role="separator" className="mx-1.5 my-1 h-px bg-border" />
                      <SelectGroup>
                        <SelectGroupLabel>
                          {translate(BOTTEGA_DESIGN_COPY.builtinPresetsHeading)}
                        </SelectGroupLabel>
                        {BOTTEGA_DESIGN_PRESET_LIST.map((preset) => (
                          <SelectItem
                            key={preset.id}
                            value={preset.id}
                            data-space-design-style={preset.id}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <DesignStyleSwatch designStyle={preset.id} />
                              <span className="min-w-0 flex-1 truncate">{preset.label}</span>
                              {styleSelectValue === preset.id ? (
                                <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                              ) : null}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectPopup>
                  </Select>
                </div>
              </>
            ) : null}
            {!lockedTargetAvailable ? (
              <p role="status" className="text-xs text-muted-foreground">
                {lockedContext?.folder ? (
                  <T>This folder is currently unavailable.</T>
                ) : (
                  <T>This host is currently unavailable.</T>
                )}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-xs text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter className="items-center">
            {isBase ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none sm:mr-auto">
                <Checkbox
                  checked={pinToSidebar}
                  onCheckedChange={setPinToSidebar}
                  disabled={submitting}
                />
                <T>Pin to sidebar</T>
              </label>
            ) : null}
            <div className="flex w-full justify-end gap-2 sm:w-auto">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" disabled={!canCreate}>
                {submitting ? <Spinner /> : null}
                <T>Create</T>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
