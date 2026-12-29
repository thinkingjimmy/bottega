/**
 * [INPUT]: Aggregated Space catalog, Space folder snapshots, project metadata, signed artwork previews, folder/creation/rename/move/delete dialogs, and Base/Open Artifact commands.
 * [OUTPUT]: The Space (/apps/space) workspace with Project 1st-level folders, subfolder drill-down, optional folder Design System defaults, unified sort/filter toolbar, and gallery/list feed.
 * [POS]: Main creation workspace surface in Bottega Web & Desktop.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  buildSpaceProjects,
  spaceDeviceLabels,
  resolveSpaceProjectView,
  spaceRootKey,
  type SpaceProject,
} from "./spaceProjectCatalog";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, part, plural, useGT, useLocale, useMessages } from "gt-react";
import {
  ChevronRightIcon,
  EllipsisIcon,
  FolderIcon,
  FolderInputIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  ListIcon,
  PaletteIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { tableDrag } from "../baseAccess/SpacePicker";
import { BaseDialog } from "../baseAccess/BaseDialog";
import { AuthAccessWriteScope } from "@t3tools/contracts/auth";
import { useEnvironmentScope, useEnvironmentSessionId } from "~/state/session";
import { useEnvironmentMachines, useEnvironments } from "~/state/environments";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import {
  deleteOpenArtifact,
  pinApp,
  renameTable,
  restoreOpenArtifact,
  restoreTable,
  runAppCommand,
  trashTable,
  updateOpenArtifact,
} from "../apps/appRpc";
import { AppDataDeleteDialog } from "./AppDataDeleteDialog";
import { RenameItemDialog } from "./RenameItemDialog";
import { SpaceCardThumbnail } from "./SpaceCardThumbnail";
import { SpaceCreateMenu, type SpaceCreateLocationContext } from "./SpaceCreateMenu";
import { SpaceDeleteFolderDialog } from "./SpaceDeleteFolderDialog";
import { SpaceFolderDesignSystemPicker } from "./SpaceFolderDesignSystemPicker";
import { SpaceFolderFormDialog, type SpaceFolderFormState } from "./SpaceFolderFormDialog";
import { SpaceMoveToFolderDialog, type SpaceMoveTarget } from "./SpaceMoveToFolderDialog";
import { SpaceProjectHeader, SpaceProjectShelf } from "./SpaceProjects";
import { SpaceProjectIcon } from "./SpaceProjectIcon";
import { SpaceSortFilterMenu, useSpaceOpenedWindowOptions } from "./SpaceSortFilterMenu";
import { rememberOpenArtifactSeed } from "./spaceArtifactSummaryCache.logic";
import { warmRemotePreviewTunnel } from "./warmRemotePreviewTunnel";
import {
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  DEFAULT_SPACE_FILTERS,
  type SpaceFilterState,
  type SpaceItem,
  type SpaceOpenTarget,
} from "./spaceFeed.logic";
import { updateSpaceFolder, useSpaceFolderCatalog } from "./spaceFolderRpc";
import {
  countFolderItemsRecursive,
  filterSpaceItemsForLocation,
  getChildFolders,
  getFolderAncestorChain,
  getFolderById,
  getFolderForItem,
  resolveFolderDefaultDesignSystem,
  type ScopedSpaceFolder,
  type SpaceLocation,
} from "./spaceFolders.logic";
import { spaceLocationToReturnParams, type SpaceRouteLocation } from "./spaceReturnLocation";
import { SPACE_TYPE_META, SpaceTypeIcon } from "./spaceTypes";
import { useSpaceTemplatesUpdateIndicator } from "./templates/useSpaceTemplates";
import { recordAppDataOpened, recordBaseTableOpened, useSpaceCatalog } from "./useSpaceCatalog";

const SpaceLayoutSchema = Schema.Literals(["grid", "list"]);

function formatRelativeTime(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return null;
  const diffSeconds = Math.round((timestamp - Date.now()) / 1_000);
  const absSeconds = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (absSeconds < 60) return rtf.format(0, "second");
  if (absSeconds < 3_600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (absSeconds < 86_400) return rtf.format(Math.round(diffSeconds / 3_600), "hour");
  if (absSeconds < 2_592_000) return rtf.format(Math.round(diffSeconds / 86_400), "day");
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
    new Date(timestamp),
  );
}

function SpaceItemMenu({
  onAccess,
  item,
  canMove,
  folderDefaultAction,
  onTogglePin,
  onMoveToFolder,
  onToggleFolderDefault,
  onRename,
  onDelete,
}: {
  readonly item: SpaceItem;
  readonly onAccess: () => void;
  readonly canMove: boolean;
  readonly folderDefaultAction: "set" | "remove" | null;
  readonly onTogglePin: () => void;
  readonly onMoveToFolder: () => void;
  readonly onToggleFolderDefault?: (() => void) | undefined;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}) {
  const manageAccess = useEnvironmentScope(item.environmentId, AuthAccessWriteScope);
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={gt`More options for ${{ name: item.title }}`}
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup surface="solid" align="end">
        {manageAccess && (item.kind === "base" || item.kind === "appData") ? (
          <MenuItem
            onClick={(e) => {
              e.stopPropagation();
              onAccess();
            }}
          >
            <T>Access permissions</T>
          </MenuItem>
        ) : null}
        {item.kind === "appData" ? (
          <MenuItem
            variant="destructive"
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
          >
            <Trash2Icon />
            <T>Delete dataset…</T>
          </MenuItem>
        ) : (
          <>
            <MenuItem
              onClick={(event) => {
                event.stopPropagation();
                onTogglePin();
              }}
            >
              {item.pinned ? <PinOffIcon /> : <PinIcon />}
              {item.pinned ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
            </MenuItem>
            {canMove ? (
              <MenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  onMoveToFolder();
                }}
              >
                <FolderInputIcon />
                <T>Move to folder…</T>
              </MenuItem>
            ) : null}
            {folderDefaultAction !== null && onToggleFolderDefault ? (
              <MenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleFolderDefault();
                }}
              >
                <PaletteIcon />
                {folderDefaultAction === "remove" ? (
                  <T>Remove folder default</T>
                ) : (
                  <T>Set as folder default</T>
                )}
              </MenuItem>
            ) : null}
            <MenuItem
              onClick={(event) => {
                event.stopPropagation();
                onRename();
              }}
            >
              <PencilIcon />
              <T>Rename</T>
            </MenuItem>
            <MenuItem
              variant="destructive"
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
            >
              <Trash2Icon />
              <T>Delete</T>
            </MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

function SpaceFolderActionsMenu({
  folder,
  onEdit,
  onMove,
  onDelete,
}: {
  readonly folder: ScopedSpaceFolder;
  readonly onEdit: () => void;
  readonly onMove: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={gt`Folder actions for ${{ name: folder.name }}`}
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup surface="solid" align="end">
        <MenuItem
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
        >
          <PencilIcon />
          <T>Edit name and description</T>
        </MenuItem>
        <MenuItem
          onClick={(event) => {
            event.stopPropagation();
            onMove();
          }}
        >
          <FolderInputIcon />
          <T>Move to folder…</T>
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          variant="destructive"
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
        >
          <Trash2Icon />
          <T>Delete folder…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export interface SpacePageProps {
  readonly location: SpaceRouteLocation;
  readonly onLocationChange: (
    next: SpaceLocation,
    options?: { readonly replace?: boolean },
  ) => void;
}

// Keep table round trips private to this window and login, outside shareable URLs.
const returningFromTable = new WeakMap<
  object,
  {
    scope: string;
    filters: SpaceFilterState;
    searchProjectScope: boolean;
    scrollTop: number;
  }
>();

export function SpacePage({ location: rawLocation, onLocationChange }: SpacePageProps) {
  const gt = useGT();
  const translate = useMessages();
  const locale = useLocale();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const projects = useProjects();
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const { environments } = useEnvironments();
  const { items, multiEnvironment, pending, failed, connected } = useSpaceCatalog();
  const hasTemplateUpdates = useSpaceTemplatesUpdateIndicator();
  const {
    index: folderIndex,
    readableEnvironmentIds,
    writableEnvironmentIds,
    environmentStatusById,
    waitingEnvironmentIds,
    pending: foldersPending,
  } = useSpaceFolderCatalog();

  const pane = useRef<HTMLElement>(null);
  const session = useEnvironmentSessionId(primaryEnvironmentId);
  const returnScope = JSON.stringify([primaryEnvironmentId, session, rawLocation]);
  const [previous] = useState(() => {
    const remembered = returningFromTable.get(registry);
    return remembered?.scope === returnScope ? remembered : undefined;
  });
  const [filters, setFilters] = useState<SpaceFilterState>(
    previous?.filters ?? DEFAULT_SPACE_FILTERS,
  );
  const [searchProjectScope, setSearchProjectScope] = useState(
    previous?.searchProjectScope ?? false,
  );
  const restored = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Restore the scroll offset only after the returning catalog can fill the viewport.
  useLayoutEffect(() => {
    returningFromTable.delete(registry);
    if (
      !previous ||
      restored.current ||
      previous.scope !== returnScope ||
      pending ||
      foldersPending ||
      !pane.current
    )
      return;
    pane.current.scrollTop = previous.scrollTop;
    restored.current = true;
  }, [registry, previous, returnScope, pending, foldersPending]);
  const [layout, setLayout] = useLocalStorage("bottega.space.layout", "grid", SpaceLayoutSchema);
  const [lastUsedProjectKey, setLastUsedProjectKey] = useLocalStorage(
    "bottega.space.lastProjectKey",
    "",
    Schema.String,
  );
  const [renamingItem, setRenamingItem] = useState<SpaceItem | null>(null);
  const [folderForm, setFolderForm] = useState<SpaceFolderFormState | null>(null);
  const [moveTarget, setMoveTarget] = useState<SpaceMoveTarget | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<ScopedSpaceFolder | null>(null);
  const [access, setAccess] = useState<SpaceItem>();
  const [deletingAppData, setDeletingAppData] = useState<Extract<
    SpaceItem,
    { kind: "appData" }
  > | null>(null);
  const [nowMs] = useState(() => Date.now());

  const remoteReadableEnvKey = readableEnvironmentIds
    .filter((id) => id !== primaryEnvironmentId)
    .join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pre-warms Desktop's remote preview tunnel ticket and persistent mux socket while the user browses Space.
  useEffect(() => {
    if (!remoteReadableEnvKey) return;
    for (const envId of remoteReadableEnvKey.split(",")) {
      warmRemotePreviewTunnel(envId as EnvironmentId);
    }
  }, [remoteReadableEnvKey]);

  function setLocation(next: SpaceLocation, options?: { readonly replace?: boolean }) {
    onLocationChange(next, options);
    setSearchProjectScope(false);
    setFilters((prev) => (prev.query ? { ...prev, query: "" } : prev));
    if (next.kind === "project" || next.kind === "folder") {
      setLastUsedProjectKey(spaceRootKey(next));
    }
  }

  // Resolve active folder per environment so pending or failed catalog fetches never silently fall back
  // to the project root, and mismatched or omitted folder URLs canonicalize to the folder's own project.
  const folderEnvStatus =
    rawLocation.kind === "folder"
      ? environmentStatusById.get(rawLocation.environmentId)
      : undefined;
  const folderEnvWaiting =
    rawLocation.kind === "folder" && waitingEnvironmentIds.has(rawLocation.environmentId);
  const matchedFolder =
    rawLocation.kind === "folder"
      ? getFolderById(folderIndex, rawLocation.environmentId, rawLocation.folderId)
      : null;
  const folderLookupConfirmedMissing =
    rawLocation.kind === "folder" &&
    matchedFolder === null &&
    folderEnvStatus === "ready" &&
    !folderEnvWaiting;
  const unresolvedFolderStatus: "pending" | "failed" | null =
    rawLocation.kind === "folder" && matchedFolder === null && !folderLookupConfirmedMissing
      ? folderEnvWaiting
        ? "pending"
        : folderEnvStatus === "failed" || (!foldersPending && folderEnvStatus === undefined)
          ? "failed"
          : "pending"
      : null;
  const isUnresolvedFolder = unresolvedFolderStatus !== null;

  const parentScope =
    rawLocation.kind !== "home" && rawLocation.projectGroup
      ? { projectGroup: rawLocation.projectGroup }
      : {};
  const location: SpaceLocation =
    rawLocation.kind === "folder"
      ? matchedFolder !== null
        ? {
            kind: "folder",
            ...parentScope,
            environmentId: matchedFolder.environmentId,
            projectId: matchedFolder.projectId,
            folderId: matchedFolder.id,
          }
        : folderLookupConfirmedMissing
          ? rawLocation.projectId !== undefined
            ? {
                kind: "project",
                ...parentScope,
                environmentId: rawLocation.environmentId,
                projectId: rawLocation.projectId,
              }
            : { kind: "home" }
          : { kind: "home" }
      : rawLocation;

  const syncCanonicalLocation = useEffectEvent(() => {
    onLocationChange(location, { replace: true });
  });
  const needsFolderProjectCanonicalization =
    rawLocation.kind === "folder" &&
    matchedFolder !== null &&
    rawLocation.projectId !== matchedFolder.projectId;
  const canonicalLocationSyncKey = needsFolderProjectCanonicalization
    ? `folder:${matchedFolder.environmentId}:${matchedFolder.projectId ?? ""}:${matchedFolder.id}`
    : folderLookupConfirmedMissing
      ? location.kind === "project"
        ? `project:${location.environmentId}:${location.projectId ?? ""}`
        : "home"
      : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Canonicalizes mismatched, project-omitted, or confirmed-missing folder URLs to the resolved location.
  useEffect(() => {
    if (canonicalLocationSyncKey === null) return;
    syncCanonicalLocation();
  }, [canonicalLocationSyncKey]);

  const currentFolder = !isUnresolvedFolder ? matchedFolder : null;
  const isHome = !isUnresolvedFolder && location.kind === "home";
  const isProjectRoot = !isUnresolvedFolder && location.kind === "project";
  const currentEnvironmentId: EnvironmentId | null =
    isUnresolvedFolder || location.kind === "home" ? null : location.environmentId;
  const currentProjectId: ProjectId | null =
    isUnresolvedFolder || location.kind === "home" ? null : location.projectId;
  const canMutateCurrentEnv =
    currentEnvironmentId !== null && writableEnvironmentIds.has(currentEnvironmentId);

  const catalog = buildSpaceProjects({
    projects,
    settings: groupingSettings,
    environmentIds: readableEnvironmentIds,
    preferredEnvironmentId: primaryEnvironmentId,
    items,
    folders: folderIndex.folders,
  });
  const deviceLabels = spaceDeviceLabels(environments);
  const fullLabels = new Map(environments.map((env) => [env.environmentId, env.label]));
  const deviceMachines = useEnvironmentMachines();
  const {
    currentProject,
    currentDevice,
    selectedProject,
    projectScope,
    showDevice,
    creationRoots,
    personalBaseRoots,
  } = resolveSpaceProjectView(catalog, location, filters.projectKey);
  const currentProjectRecord = currentProject?.project;
  const creationProjectKey =
    isHome && selectedProject?.projectId ? spaceRootKey(selectedProject) : filters.projectKey;
  const pickerKeys =
    creationRoots.length > 1 ? new Set(creationRoots.map(spaceRootKey)) : undefined;
  const creationRoot = creationRoots[0];
  const creationProjectId = creationRoot ? creationRoot.projectId : currentProjectId;

  function resolveProjectLabel(environmentId: EnvironmentId, projectId: ProjectId | null): string {
    const entry = catalog.byRoot.get(spaceRootKey({ environmentId, projectId }));
    return entry ? (entry.title ?? gt`Uncategorized`) : (projectId ?? gt`Uncategorized`);
  }
  const currentProjectLabel = currentProject
    ? (currentProject.title ?? gt`Uncategorized`)
    : currentEnvironmentId
      ? resolveProjectLabel(currentEnvironmentId, currentProjectId)
      : "";

  function openProject(project: SpaceProject, device: EnvironmentId | null) {
    const root = device ? project.roots.find((entry) => entry.environmentId === device) : project;
    if (!root) return;
    const next = {
      kind: "project" as const,
      environmentId: root.environmentId,
      projectId: root.projectId,
      ...(device === null ? { projectGroup: project.key } : {}),
    };
    if (isProjectRoot) {
      onLocationChange(next, { replace: true });
      setLastUsedProjectKey(spaceRootKey(root));
    } else {
      setLocation(next);
    }
  }

  const ancestorChain = currentFolder
    ? getFolderAncestorChain(folderIndex, currentFolder.environmentId, currentFolder.id)
    : [];

  const childFolders = currentFolder
    ? getChildFolders(
        folderIndex,
        currentFolder.environmentId,
        currentFolder.projectId,
        currentFolder.id,
      )
    : isProjectRoot && currentEnvironmentId !== null
      ? getChildFolders(folderIndex, currentEnvironmentId, currentProjectId, null, projectScope)
      : [];

  const projectOptions = collectSpaceProjectOptions(items, multiEnvironment, catalog.byRoot);
  const visibleItems = filterSpaceItemsForLocation({
    items,
    folderIndex,
    location,
    projectScope,
    filters,
    searchProjectScope,
    nowMs,
  });
  const effectiveFiltersForCount: SpaceFilterState = isHome
    ? filters
    : { ...filters, projectKey: "all" };
  const activeFilterCount = countActiveSpaceFilters(effectiveFiltersForCount);
  const isSearching = filters.query.trim().length > 0;
  const showFolderPathInMeta = isHome || isSearching;

  const openedWindowOptions = useSpaceOpenedWindowOptions();

  const activeSummaryParts: string[] = [];
  if (isHome && filters.projectKey !== "all") {
    const projectLabel =
      filters.projectKey === "personal"
        ? gt`Uncategorized`
        : (projectOptions.find((option) => option.key === filters.projectKey)?.label ??
          gt({ context: "filter option" })`Unavailable`);
    activeSummaryParts.push(projectLabel);
  }
  if (filters.type !== "all") {
    activeSummaryParts.push(translate(SPACE_TYPE_META[filters.type].label));
  }
  if (filters.openedWindow !== "all") {
    const label = openedWindowOptions.find((option) => option.id === filters.openedWindow)?.label;
    if (label) activeSummaryParts.push(label);
  }
  if (filters.pinnedOnly) {
    activeSummaryParts.push(gt`Pinned`);
  }

  function clearFilters() {
    setFilters((prev) => ({
      ...DEFAULT_SPACE_FILTERS,
      query: prev.query,
      sort: prev.sort,
    }));
  }

  function clearFiltersAndSearch() {
    setFilters(DEFAULT_SPACE_FILTERS);
    setSearchProjectScope(false);
  }

  function handleOpenItem(item: SpaceOpenTarget) {
    if (item.kind === "base" || item.kind === "appData") {
      returningFromTable.set(registry, {
        scope: returnScope,
        filters,
        searchProjectScope,
        scrollTop: pane.current?.scrollTop ?? 0,
      });
    }
    const returnParams = spaceLocationToReturnParams(
      isUnresolvedFolder ? { kind: "home" } : location,
      primaryEnvironmentId,
    );
    if (item.kind === "base") {
      recordBaseTableOpened(item.environmentId, item.projectId, item.tableName);
      void navigate({
        to: "/apps/$projectId/$appId",
        params: { projectId: item.projectId, appId: BOTTEGA_BASE_APP_ID },
        search: {
          ...(item.environmentId === primaryEnvironmentId
            ? {}
            : { environmentId: item.environmentId }),
          route: item.route,
          from: "space",
          ...returnParams,
        },
      });
      return;
    }
    if (item.kind === "appData") {
      recordAppDataOpened(item.environmentId, item.dataId, item.tableId);
      void navigate({
        to: "/apps/space/data/$dataId",
        params: { dataId: item.dataId },
        search: {
          ...(item.tableId ? { tableId: item.tableId } : {}),
          ...(item.environmentId === primaryEnvironmentId
            ? {}
            : { environmentId: item.environmentId }),
          from: "space",
          ...returnParams,
        },
      });
      return;
    }
    rememberOpenArtifactSeed(item.environmentId, {
      id: item.artifactId,
      title: item.title,
      type: item.type,
      pinned: item.pinned,
    });
    void navigate({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: item.artifactId },
      search: {
        ...(item.environmentId === primaryEnvironmentId
          ? {}
          : { environmentId: item.environmentId }),
        from: "space",
        ...returnParams,
      },
    });
  }

  async function handleTogglePin(item: SpaceItem) {
    if (item.kind === "appData") return;
    try {
      if (item.kind === "base") {
        await runAppCommand(registry, pinApp, {
          environmentId: item.environmentId,
          input: {
            projectId: item.projectId,
            appId: BOTTEGA_BASE_APP_ID,
            pinned: !item.pinned,
            route: item.route,
          },
        });
      } else {
        await runAppCommand(registry, updateOpenArtifact, {
          environmentId: item.environmentId,
          input: { id: item.artifactId, pinned: !item.pinned },
        });
      }
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }

  async function handleRenameConfirm(item: SpaceItem, nextTitle: string) {
    if (item.kind === "appData") return;
    if (item.kind === "base") {
      await runAppCommand(registry, renameTable, {
        environmentId: item.environmentId,
        input: {
          projectId: item.projectId,
          from: item.tableName,
          to: nextTitle,
        },
      });
    } else {
      await runAppCommand(registry, updateOpenArtifact, {
        environmentId: item.environmentId,
        input: { id: item.artifactId, title: nextTitle },
      });
    }
  }

  async function handleDelete(item: SpaceItem) {
    if (item.kind === "appData") {
      setDeletingAppData(item);
      return;
    }
    try {
      if (item.kind === "base") {
        const trashed = await runAppCommand(registry, trashTable, {
          environmentId: item.environmentId,
          input: {
            projectId: item.projectId,
            name: item.tableName,
          },
        });
        toastManager.add({
          type: "info",
          title: gt`Moved "${{ name: item.title }}" to trash`,
          actionProps: {
            children: gt`Undo`,
            onClick: () => {
              void runAppCommand(registry, restoreTable, {
                environmentId: item.environmentId,
                input: {
                  projectId: item.projectId,
                  trashId: trashed.trashId,
                },
              }).catch(() => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not restore "${{ name: item.title }}".`,
                });
              });
            },
          },
        });
      } else {
        await runAppCommand(registry, deleteOpenArtifact, {
          environmentId: item.environmentId,
          input: { id: item.artifactId },
        });
        toastManager.add({
          type: "info",
          title: gt`Moved "${{ name: item.title }}" to trash`,
          actionProps: {
            children: gt`Undo`,
            onClick: () => {
              void runAppCommand(registry, restoreOpenArtifact, {
                environmentId: item.environmentId,
                input: { id: item.artifactId },
              }).catch(() => {
                toastManager.add({
                  type: "error",
                  title: gt`Could not restore "${{ name: item.title }}".`,
                });
              });
            },
          },
        });
      }
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not delete "${{ name: item.title }}".`,
      });
    }
  }

  async function handleToggleItemFolderDefault(
    item: Extract<SpaceItem, { kind: "artifact" }>,
    folder: ScopedSpaceFolder,
  ) {
    const isAlreadyDefault = folder.defaultDesignSystemId === item.artifactId;
    try {
      await runAppCommand(registry, updateSpaceFolder, {
        environmentId: folder.environmentId,
        input: {
          id: folder.id,
          defaultDesignSystemId: isAlreadyDefault ? null : item.artifactId,
        },
      });
    } catch (cause) {
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not update the folder design system.`,
      });
    }
  }

  function openNewFolderDialog() {
    if (pickerKeys) {
      setFolderForm({ mode: "create", fromHome: false, pickerKeys });
      return;
    }
    if (isHome) {
      const defaultKey =
        filters.projectKey !== "all"
          ? filters.projectKey === "personal" && primaryEnvironmentId
            ? `personal:${primaryEnvironmentId}`
            : creationProjectKey
          : lastUsedProjectKey || undefined;
      setFolderForm({
        mode: "create",
        fromHome: true,
        defaultProjectKey: defaultKey,
      });
      return;
    }
    if (currentEnvironmentId === null) return;
    setFolderForm({
      mode: "create",
      fromHome: false,
      environmentId: creationRoot?.environmentId ?? currentEnvironmentId,
      projectId: creationProjectId,
      parentId: currentFolder?.id ?? null,
      locationLabel: currentFolder
        ? `${currentProjectLabel} / ${currentFolder.name}`
        : currentProjectLabel,
    });
  }

  function openEditFolderDialog(folder: ScopedSpaceFolder) {
    const projectLabel = resolveProjectLabel(folder.environmentId, folder.projectId);
    const parent = folder.parentId
      ? getFolderById(folderIndex, folder.environmentId, folder.parentId)
      : null;
    setFolderForm({
      mode: "edit",
      folder,
      locationLabel: parent ? `${projectLabel} / ${parent.name}` : projectLabel,
    });
  }

  function openMoveItemDialog(item: SpaceItem) {
    if (item.kind === "appData") return;
    if (item.kind === "base") {
      setMoveTarget({
        kind: "base",
        environmentId: item.environmentId,
        projectId: item.projectId,
        projectName: item.projectName,
        ...(item.tableId ? { tableId: item.tableId } : {}),
        tableName: item.tableName,
        title: item.title,
      });
      return;
    }
    setMoveTarget({
      kind: "artifact",
      environmentId: item.environmentId,
      projectId: item.projectId,
      projectName: item.projectName,
      artifactId: item.artifactId,
      title: item.title,
    });
  }

  function itemMetaText(item: SpaceItem): string {
    if (item.kind === "appData") {
      const device = deviceLabels.get(item.environmentId) ?? item.environmentLabel;
      const envPart = (showDevice || (isHome && multiEnvironment)) && device ? ` (${device})` : "";
      const rowPart = gt`${plural(
        { count: item.totalVisibleRows },
        {
          one: part`${{ count: item.totalVisibleRows }} row`,
          other: part`${{ count: item.totalVisibleRows }} rows`,
        },
      )}`;
      const timeLabel = formatRelativeTime(
        item.openedAt ?? item.updatedAt ?? item.createdAt,
        locale,
      );
      const baseLabel = `${item.datasetName ?? gt`App data`}${envPart} · ${rowPart}`;
      return timeLabel ? `${baseLabel} · ${timeLabel}` : baseLabel;
    }
    const group = catalog.byRoot.get(spaceRootKey(item));
    const projectLabel =
      group?.projectId === null
        ? isHome || item.kind === "base"
          ? gt`Uncategorized`
          : item.threadId || item.projectId !== null
            ? gt`From chat`
            : gt`Created here`
        : (group?.title ?? item.projectName ?? gt`Uncategorized`);
    const device = deviceLabels.get(item.environmentId) ?? item.environmentLabel;
    const envPart = (showDevice || (isHome && multiEnvironment)) && device ? ` (${device})` : "";
    const folder = showFolderPathInMeta ? getFolderForItem(folderIndex, item) : null;
    const locationText = folder
      ? `${projectLabel}${envPart} / ${folder.name}`
      : `${projectLabel}${envPart}`;
    const timeLabel = formatRelativeTime(item.openedAt ?? item.updatedAt ?? item.createdAt, locale);
    return timeLabel ? `${locationText} · ${timeLabel}` : locationText;
  }

  const createContext: SpaceCreateLocationContext | null =
    !isUnresolvedFolder && !isHome && currentEnvironmentId !== null
      ? {
          environmentId: creationRoot?.environmentId ?? currentEnvironmentId,
          projectId: creationProjectId,
          pickerKeys,
          baseKeys:
            creationProjectId === null
              ? new Set(
                  personalBaseRoots
                    .filter((root) => writableEnvironmentIds.has(root.environmentId))
                    .map(spaceRootKey),
                )
              : undefined,
          projectLabel: currentProjectLabel,
          folder: currentFolder,
        }
      : null;

  const canCreateFolderHere =
    !isUnresolvedFolder &&
    (isHome
      ? writableEnvironmentIds.size > 0
      : creationRoots.length
        ? creationRoots.some((root) => writableEnvironmentIds.has(root.environmentId))
        : canMutateCurrentEnv);

  const creationsHeading = isHome ? (
    <T>Recent creations</T>
  ) : currentFolder ? (
    <T>Items in this folder</T>
  ) : (
    <T>Unfiled creations</T>
  );

  const searchPlaceholder = isHome
    ? gt`Search creations or Base tables`
    : currentFolder
      ? gt`Search in "${{ folder: currentFolder.name }}"`
      : gt`Search in ${{ project: currentProjectLabel }}`;

  const currentFolderDirectDs = currentFolder
    ? resolveFolderDefaultDesignSystem(
        folderIndex,
        items,
        currentFolder.environmentId,
        currentFolder.id,
      )
    : null;
  const currentFolderHasDirectDs = currentFolderDirectDs?.source === "folder";

  const isEmptyFolderView =
    currentFolder !== null &&
    !isSearching &&
    activeFilterCount === 0 &&
    childFolders.length === 0 &&
    visibleItems.length === 0;
  const isEmptyProjectView =
    isProjectRoot &&
    !isSearching &&
    activeFilterCount === 0 &&
    childFolders.length === 0 &&
    visibleItems.length === 0;

  return (
    <SidebarInset>
      <WorkspacePageHeader electron={isElectron} className="border-b-0">
        {isHome ? (
          <h1 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">
            <T>Space</T>
          </h1>
        ) : isUnresolvedFolder ? (
          <nav
            aria-label={gt`Breadcrumb`}
            className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setLocation({ kind: "home" })}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <T>Space</T>
            </button>
            <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/70" />
            <span className="min-w-0 truncate px-1 text-sm font-semibold text-foreground">
              {unresolvedFolderStatus === "pending" ? (
                <T>Loading folder…</T>
              ) : (
                <T>Folder unavailable</T>
              )}
            </span>
          </nav>
        ) : (
          <nav
            aria-label={gt`Breadcrumb`}
            className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setLocation({ kind: "home" })}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <T>Space</T>
            </button>
            <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/70" />
            {isProjectRoot ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 px-1 text-sm font-semibold text-foreground">
                {currentEnvironmentId ? (
                  <SpaceProjectIcon
                    project={currentProjectRecord}
                    projectId={currentProject?.projectId === null ? null : currentProjectId}
                    environmentId={currentEnvironmentId}
                    fallbackTitle={currentProjectLabel}
                    size="sm"
                  />
                ) : null}
                <span className="truncate">{currentProjectLabel}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (currentEnvironmentId !== null) {
                    setLocation({
                      kind: "project",
                      ...parentScope,
                      environmentId: currentEnvironmentId,
                      projectId: currentProjectId,
                    });
                  }
                }}
                className="inline-flex min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {currentEnvironmentId ? (
                  <SpaceProjectIcon
                    project={currentProjectRecord}
                    projectId={currentProject?.projectId === null ? null : currentProjectId}
                    environmentId={currentEnvironmentId}
                    fallbackTitle={currentProjectLabel}
                    size="sm"
                  />
                ) : null}
                <span className="max-w-44 truncate">{currentProjectLabel}</span>
              </button>
            )}
            {ancestorChain.map((folder, index) => {
              const isCurrent = index === ancestorChain.length - 1;
              return (
                <Fragment key={folder.id}>
                  <ChevronRightIcon
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground/70"
                  />
                  {isCurrent ? (
                    <span className="min-w-0 truncate px-1 text-sm font-semibold text-foreground">
                      {folder.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setLocation({
                          kind: "folder",
                          ...parentScope,
                          environmentId: folder.environmentId,
                          projectId: folder.projectId,
                          folderId: folder.id,
                        })
                      }
                      className="max-w-44 shrink-0 cursor-pointer truncate rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {folder.name}
                    </button>
                  )}
                </Fragment>
              );
            })}
          </nav>
        )}

        <div className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            data-space-templates-button=""
            className="relative"
            onClick={() =>
              void navigate({
                to: "/apps/space/templates",
                search: currentEnvironmentId ? { environmentId: currentEnvironmentId } : {},
              })
            }
          >
            <LayoutTemplateIcon aria-hidden className="size-4" />
            <T>Templates</T>
            {hasTemplateUpdates ? (
              <span
                data-space-templates-update-dot=""
                aria-label={gt`Template updates available`}
                className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-info"
              />
            ) : null}
          </Button>
          <SpaceCreateMenu
            projectKey={creationProjectKey}
            disabled={isUnresolvedFolder || (isProjectRoot && !currentProject)}
            catalogPending={pending}
            folderEnvironmentStatusById={environmentStatusById}
            createContext={createContext}
            folderIndex={folderIndex}
            items={items}
            onNewFolder={canCreateFolderHere ? openNewFolderDialog : undefined}
            onRememberProjectKey={setLastUsedProjectKey}
            onCreated={handleOpenItem}
          />
        </div>
      </WorkspacePageHeader>

      <main
        ref={pane}
        className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto px-5 pt-2 pb-10 sm:px-9"
      >
        <div className="mx-auto flex max-w-6xl flex-col gap-6 [--preview-gap:1.125rem] [--preview-min:252px]">
          {isUnresolvedFolder ? (
            <section
              data-space-unresolved-folder={unresolvedFolderStatus}
              className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-16 text-center"
            >
              {unresolvedFolderStatus === "pending" ? (
                <>
                  <Spinner />
                  <p role="status" className="text-sm text-muted-foreground">
                    <T>Loading folder…</T>
                  </p>
                </>
              ) : (
                <>
                  <p role="alert" className="text-sm font-medium text-foreground">
                    <T>Could not load this folder.</T>
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setLocation({ kind: "home" })}
                  >
                    <T>Back to Space</T>
                  </Button>
                </>
              )}
            </section>
          ) : (
            <>
              {isProjectRoot && currentProject ? (
                <SpaceProjectHeader
                  project={currentProject}
                  device={currentDevice}
                  labels={deviceLabels}
                  fullLabels={fullLabels}
                  machines={deviceMachines}
                  onDeviceChange={(device) => openProject(currentProject, device)}
                />
              ) : null}

              {/* User Subfolder Hero Header */}
              {currentFolder ? (
                <section
                  data-space-folder-hero={currentFolder.id}
                  className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-10 shrink-0 items-center justify-center rounded-xl",
                        currentFolderHasDirectDs
                          ? "bg-warning-surface text-warning-foreground"
                          : "bg-muted text-foreground",
                      )}
                    >
                      <FolderIcon className="size-5" strokeWidth={1.8} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                        {currentFolder.name}
                      </h1>
                      {currentFolder.description ? (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {currentFolder.description}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <SpaceFolderDesignSystemPicker
                      folder={currentFolder}
                      folderIndex={folderIndex}
                      items={items}
                      projectLabel={currentProjectLabel}
                      canMutate={canMutateCurrentEnv}
                    />
                    {canMutateCurrentEnv ? (
                      <SpaceFolderActionsMenu
                        folder={currentFolder}
                        onEdit={() => openEditFolderDialog(currentFolder)}
                        onMove={() =>
                          setMoveTarget({
                            kind: "folder",
                            folder: currentFolder,
                            projectName: currentProjectId ? currentProjectLabel : null,
                          })
                        }
                        onDelete={() => setDeletingFolder(currentFolder)}
                      />
                    ) : null}
                  </div>
                </section>
              ) : null}

              {isHome && catalog.populated.length > 0 ? (
                <SpaceProjectShelf
                  projects={catalog}
                  onOpen={(entry) => openProject(entry, null)}
                />
              ) : null}

              {/* User Subfolders Grid (Project Root & Subfolder Views) */}
              {!isHome && childFolders.length > 0 ? (
                <section aria-labelledby="space-folders-heading" className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <h2
                      id="space-folders-heading"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {currentFolder ? <T>Subfolders</T> : <T>Folders</T>}
                    </h2>
                    <span className="text-xs tabular-nums text-muted-foreground/80">
                      {childFolders.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(252px,100%),1fr))] gap-2.5">
                    {childFolders.map((folder) => {
                      const resolvedDs = resolveFolderDefaultDesignSystem(
                        folderIndex,
                        items,
                        folder.environmentId,
                        folder.id,
                      );
                      const directDs = resolvedDs?.source === "folder" ? resolvedDs.artifact : null;
                      const recursiveCount = countFolderItemsRecursive(
                        folderIndex,
                        items,
                        folder.environmentId,
                        folder.id,
                      );
                      const subline = directDs
                        ? gt`Default for new designs: ${{ name: directDs.title }}`
                        : folder.description
                          ? folder.description
                          : recursiveCount > 0
                            ? gt`${plural(
                                { count: recursiveCount },
                                {
                                  one: part`${{ count: recursiveCount }} item`,
                                  other: part`${{ count: recursiveCount }} items`,
                                },
                              )}`
                            : gt`No items`;
                      const canMutateFolder = writableEnvironmentIds.has(folder.environmentId);

                      return (
                        <div
                          key={`${folder.environmentId}:${folder.id}`}
                          data-space-folder-card={folder.id}
                          className="group/folder relative flex min-h-15 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 transition-colors hover:border-foreground/22 hover:bg-muted/35 focus-within:border-foreground/22"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setLocation({
                                kind: "folder",
                                ...parentScope,
                                environmentId: folder.environmentId,
                                projectId: folder.projectId,
                                folderId: folder.id,
                              })
                            }
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
                                directDs
                                  ? "bg-warning-surface text-warning-foreground"
                                  : "bg-muted text-foreground",
                              )}
                            >
                              <FolderIcon className="size-4" strokeWidth={1.85} />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {folder.name}
                                </span>
                                {directDs ? (
                                  <span
                                    aria-label={gt`Has folder design system`}
                                    className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-warning-surface text-warning-foreground"
                                  >
                                    <PaletteIcon aria-hidden className="size-2.5" />
                                  </span>
                                ) : null}
                              </span>
                              <span className="truncate text-2xs text-muted-foreground">
                                {showDevice
                                  ? `${deviceLabels.get(folder.environmentId) ?? folder.environmentId} · `
                                  : null}
                                {subline}
                              </span>
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className="text-xs tabular-nums text-muted-foreground/80">
                              {recursiveCount}
                            </span>
                            {canMutateFolder ? (
                              <SpaceFolderActionsMenu
                                folder={folder}
                                onEdit={() => openEditFolderDialog(folder)}
                                onMove={() =>
                                  setMoveTarget({
                                    kind: "folder",
                                    folder,
                                    projectName:
                                      folder.projectId !== null
                                        ? resolveProjectLabel(
                                            folder.environmentId,
                                            folder.projectId,
                                          )
                                        : null,
                                  })
                                }
                                onDelete={() => setDeletingFolder(folder)}
                              />
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Empty Project / Empty Subfolder State OR Creations Section */}
              {isEmptyFolderView || isEmptyProjectView ? (
                <section className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-14 text-center">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-11 items-center justify-center rounded-xl border border-dashed border-border bg-background text-muted-foreground"
                  >
                    <FolderIcon className="size-5" strokeWidth={1.7} />
                  </span>
                  <h2 className="text-sm font-semibold text-foreground">
                    {isEmptyProjectView && currentProject?.projectId === null ? (
                      <T>No creations yet.</T>
                    ) : isEmptyProjectView ? (
                      <T>No creations in this project yet</T>
                    ) : (
                      <T>This folder is empty</T>
                    )}
                  </h2>
                  {isEmptyProjectView && currentProject?.projectId === null ? null : (
                    <p className="max-w-sm text-xs text-muted-foreground">
                      {isEmptyProjectView ? (
                        <T>
                          Create subfolders, designs, decks, or Base tables directly inside this
                          project.
                        </T>
                      ) : (
                        <T>
                          Create new items here, or use “••• → Move to folder…” on any item inside
                          this project.
                        </T>
                      )}
                    </p>
                  )}
                  {canCreateFolderHere ? (
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={openNewFolderDialog}
                      >
                        <FolderPlusIcon className="size-3.5" />
                        <T>New folder</T>
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : (
                <section
                  aria-labelledby="space-creations-heading"
                  className="flex flex-col gap-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h2
                        id="space-creations-heading"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        {creationsHeading}
                      </h2>
                      <span className="text-xs text-muted-foreground/80">
                        {gt`${plural(
                          { count: visibleItems.length },
                          {
                            one: part`${{ count: visibleItems.length }} item`,
                            other: part`${{ count: visibleItems.length }} items`,
                          },
                        )}`}
                      </span>
                      {activeFilterCount > 0 ? (
                        <>
                          <span className="inline-flex max-w-64 items-center truncate rounded-full border border-space-accent bg-space-surface px-2 py-0.5 text-2xs font-medium text-space-foreground">
                            {activeSummaryParts.join(" · ")}
                          </span>
                          <button
                            type="button"
                            onClick={clearFilters}
                            className="inline-flex h-5.5 cursor-pointer items-center rounded-md px-1.5 text-2xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <T>Clear</T>
                          </button>
                        </>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <div className="relative flex items-center">
                        <SearchIcon
                          aria-hidden
                          className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                        />
                        <input
                          type="search"
                          value={filters.query}
                          onChange={(event) =>
                            setFilters((prev) => ({ ...prev, query: event.target.value }))
                          }
                          aria-label={searchPlaceholder}
                          placeholder={searchPlaceholder}
                          className="h-7.5 w-48 rounded-lg border border-border bg-muted/40 pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground/75 outline-none focus-visible:border-ring focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-inset sm:w-64"
                        />
                        {filters.query ? (
                          <button
                            type="button"
                            aria-label={gt`Clear search`}
                            onClick={() => setFilters((prev) => ({ ...prev, query: "" }))}
                            className="absolute right-1.5 inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                          >
                            <XIcon className="size-3" />
                          </button>
                        ) : null}
                      </div>

                      {currentFolder ? (
                        <button
                          type="button"
                          data-space-search-scope-toggle=""
                          onClick={() => setSearchProjectScope((prev) => !prev)}
                          className={cn(
                            "inline-flex h-7.5 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                            searchProjectScope
                              ? "border-foreground/20 bg-muted text-foreground"
                              : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          {searchProjectScope ? (
                            <T>Only this folder</T>
                          ) : (
                            gt`Search all of ${{ project: currentProjectLabel }}`
                          )}
                        </button>
                      ) : null}

                      <SpaceSortFilterMenu
                        filters={filters}
                        activeFilterCount={activeFilterCount}
                        projectOptions={projectOptions}
                        hideProjectFilter={!isHome}
                        onFiltersChange={setFilters}
                        onClearFilters={clearFilters}
                      />

                      <button
                        type="button"
                        onClick={() => setLayout(layout === "grid" ? "list" : "grid")}
                        aria-label={
                          layout === "grid" ? gt`Switch to list view` : gt`Switch to grid view`
                        }
                        className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      >
                        {layout === "grid" ? (
                          <ListIcon aria-hidden className="size-3.5" />
                        ) : (
                          <LayoutGridIcon aria-hidden className="size-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Feed Content */}
                  {visibleItems.length > 0 ? (
                    layout === "grid" ? (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(var(--preview-min),100%),1fr))] gap-(--preview-gap)">
                        {visibleItems.map((item) => {
                          const typeId =
                            item.kind === "base" || item.kind === "appData" ? "base" : item.type;
                          const meta = SPACE_TYPE_META[typeId];
                          const canMove =
                            item.kind !== "appData" &&
                            writableEnvironmentIds.has(item.environmentId);
                          const isDesignSystemInCurrentFolder =
                            currentFolder !== null &&
                            item.kind === "artifact" &&
                            item.type === "design-system" &&
                            item.environmentId === currentFolder.environmentId &&
                            (item.projectId === null || item.projectId === currentFolder.projectId);
                          const isCurrentFolderDefault =
                            isDesignSystemInCurrentFolder &&
                            currentFolder.defaultDesignSystemId === item.artifactId;
                          const canToggleFolderDefault =
                            canMutateCurrentEnv && isDesignSystemInCurrentFolder;
                          return (
                            <article
                              key={item.id}
                              className="group/card relative flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-[border-color,box-shadow] duration-150 hover:border-foreground/22 hover:shadow-sm focus-within:border-foreground/22 dark:hover:border-foreground/24"
                            >
                              <button
                                type="button"
                                {...tableDrag(item)}
                                onClick={() => handleOpenItem(item)}
                                className="flex flex-1 cursor-pointer flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                              >
                                <div className="relative w-full">
                                  <SpaceCardThumbnail item={item} />
                                  {isCurrentFolderDefault ? (
                                    <span className="pointer-events-none absolute top-2 right-2 inline-flex h-5 items-center rounded-full border border-warning/32 bg-warning-surface px-2 text-3xs font-semibold text-warning-foreground">
                                      <T>Folder default</T>
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex items-center gap-2.5 px-3 py-2.5 pr-9">
                                  <span
                                    className={cn(
                                      "grid size-6 shrink-0 place-items-center rounded-md",
                                      meta.washClass,
                                    )}
                                  >
                                    <SpaceTypeIcon
                                      type={typeId}
                                      className="size-3.5"
                                      strokeWidth={1.75}
                                    />
                                  </span>
                                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span className="truncate text-sm font-medium leading-snug text-foreground">
                                        {item.title}
                                      </span>
                                      {item.pinned ? (
                                        <PinIcon
                                          aria-label={gt`Pinned`}
                                          className="size-3 shrink-0 text-muted-foreground/80"
                                        />
                                      ) : null}
                                    </span>
                                    <span className="truncate text-2xs leading-snug text-muted-foreground">
                                      {itemMetaText(item)}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              <div className="absolute right-2 bottom-3 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover/card:opacity-100 sm:group-focus-within/card:opacity-100 sm:has-data-popup-open:opacity-100">
                                <SpaceItemMenu
                                  onAccess={() => setAccess(item)}
                                  item={item}
                                  canMove={canMove}
                                  folderDefaultAction={
                                    canToggleFolderDefault
                                      ? isCurrentFolderDefault
                                        ? "remove"
                                        : "set"
                                      : null
                                  }
                                  onTogglePin={() => void handleTogglePin(item)}
                                  onMoveToFolder={() => openMoveItemDialog(item)}
                                  onToggleFolderDefault={
                                    canToggleFolderDefault && currentFolder
                                      ? () =>
                                          void handleToggleItemFolderDefault(item, currentFolder)
                                      : undefined
                                  }
                                  onRename={() => setRenamingItem(item)}
                                  onDelete={() => void handleDelete(item)}
                                />
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                        {visibleItems.map((item) => {
                          const typeId =
                            item.kind === "base" || item.kind === "appData" ? "base" : item.type;
                          const meta = SPACE_TYPE_META[typeId];
                          const typeLabel = translate(meta.label);
                          const canMove =
                            item.kind !== "appData" &&
                            writableEnvironmentIds.has(item.environmentId);
                          const isDesignSystemInCurrentFolder =
                            currentFolder !== null &&
                            item.kind === "artifact" &&
                            item.type === "design-system" &&
                            item.environmentId === currentFolder.environmentId &&
                            (item.projectId === null || item.projectId === currentFolder.projectId);
                          const isCurrentFolderDefault =
                            isDesignSystemInCurrentFolder &&
                            currentFolder.defaultDesignSystemId === item.artifactId;
                          const canToggleFolderDefault =
                            canMutateCurrentEnv && isDesignSystemInCurrentFolder;
                          return (
                            <li
                              key={item.id}
                              className="group/row relative flex min-h-13 items-center gap-3 px-3.5 hover:bg-accent/40"
                            >
                              <button
                                type="button"
                                {...tableDrag(item)}
                                onClick={() => handleOpenItem(item)}
                                className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none"
                              >
                                <span
                                  className={cn(
                                    "grid size-7 shrink-0 place-items-center rounded-md",
                                    meta.washClass,
                                  )}
                                >
                                  <SpaceTypeIcon
                                    type={typeId}
                                    className="size-4"
                                    strokeWidth={1.7}
                                  />
                                </span>
                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                                  {item.title}
                                </span>
                                {isCurrentFolderDefault ? (
                                  <span className="hidden shrink-0 items-center rounded-full border border-warning/32 bg-warning-surface px-2 py-0.5 text-3xs font-semibold text-warning-foreground sm:inline-flex">
                                    <T>Folder default</T>
                                  </span>
                                ) : null}
                                <span
                                  className={cn(
                                    "hidden shrink-0 rounded px-1.5 py-0.5 text-3xs font-semibold sm:inline-flex",
                                    meta.washClass,
                                  )}
                                >
                                  {typeLabel}
                                </span>
                                <span className="hidden max-w-52 shrink-0 truncate text-xs text-muted-foreground md:inline">
                                  {itemMetaText(item)}
                                </span>
                                {item.pinned ? (
                                  <span className="inline-flex h-5 items-center rounded-md border border-border bg-background px-1.5 text-3xs font-medium text-muted-foreground">
                                    <T>Pinned</T>
                                  </span>
                                ) : null}
                              </button>
                              <div className="shrink-0">
                                <SpaceItemMenu
                                  onAccess={() => setAccess(item)}
                                  item={item}
                                  canMove={canMove}
                                  folderDefaultAction={
                                    canToggleFolderDefault
                                      ? isCurrentFolderDefault
                                        ? "remove"
                                        : "set"
                                      : null
                                  }
                                  onTogglePin={() => void handleTogglePin(item)}
                                  onMoveToFolder={() => openMoveItemDialog(item)}
                                  onToggleFolderDefault={
                                    canToggleFolderDefault && currentFolder
                                      ? () =>
                                          void handleToggleItemFolderDefault(item, currentFolder)
                                      : undefined
                                  }
                                  onRename={() => setRenamingItem(item)}
                                  onDelete={() => void handleDelete(item)}
                                />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-14 text-center">
                      <p role="status" className="text-sm text-muted-foreground">
                        {pending ? (
                          <T>Loading creations…</T>
                        ) : failed ? (
                          <T>Could not load creations.</T>
                        ) : !connected ? (
                          <T>Connect to a host to see your creations.</T>
                        ) : activeFilterCount > 0 || isSearching ? (
                          <T>No creations match your current filters.</T>
                        ) : isProjectRoot ? (
                          <T>All creations in this project are filed in folders.</T>
                        ) : (
                          <T>No creations yet.</T>
                        )}
                      </p>
                      {activeFilterCount > 0 || isSearching ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={clearFiltersAndSearch}
                        >
                          <T>Clear filters</T>
                        </Button>
                      ) : null}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {renamingItem ? (
        <RenameItemDialog
          key={renamingItem.id}
          open={true}
          initialTitle={renamingItem.title}
          maxLength={renamingItem.kind === "base" ? 120 : 200}
          onOpenChange={(open) => {
            if (!open) setRenamingItem(null);
          }}
          onConfirm={(nextTitle) => handleRenameConfirm(renamingItem, nextTitle)}
        />
      ) : null}

      {folderForm ? (
        <SpaceFolderFormDialog
          state={folderForm}
          onClose={() => setFolderForm(null)}
          onSaved={(_folder, context) => {
            setLastUsedProjectKey(context.projectKey);
          }}
        />
      ) : null}

      {moveTarget ? (
        <SpaceMoveToFolderDialog
          target={moveTarget}
          folderIndex={folderIndex}
          catalogStatus={
            environmentStatusById.get(
              moveTarget.kind === "folder"
                ? moveTarget.folder.environmentId
                : moveTarget.environmentId,
            ) ?? "pending"
          }
          onClose={() => setMoveTarget(null)}
        />
      ) : null}

      {deletingFolder ? (
        <SpaceDeleteFolderDialog
          folder={deletingFolder}
          folderIndex={folderIndex}
          items={items}
          projectLabel={resolveProjectLabel(deletingFolder.environmentId, deletingFolder.projectId)}
          onClose={() => setDeletingFolder(null)}
          onDeleted={(result) => {
            if (
              currentFolder?.environmentId === deletingFolder.environmentId &&
              currentFolder.id === result.deletedId
            ) {
              if (result.targetParentId) {
                setLocation({
                  kind: "folder",
                  ...parentScope,
                  environmentId: deletingFolder.environmentId,
                  projectId: deletingFolder.projectId,
                  folderId: result.targetParentId,
                });
              } else {
                setLocation({
                  kind: "project",
                  ...parentScope,
                  environmentId: deletingFolder.environmentId,
                  projectId: deletingFolder.projectId,
                });
              }
            }
          }}
        />
      ) : null}
      {access && (access.kind === "base" || access.kind === "appData") ? (
        <BaseDialog
          environmentId={access.environmentId}
          tableId={access.tableId}
          close={() => setAccess(undefined)}
          target={
            access.kind === "appData"
              ? { kind: "appData", dataId: access.dataId }
              : { kind: "project", projectId: access.projectId }
          }
        />
      ) : null}
      {deletingAppData ? (
        <AppDataDeleteDialog
          environmentId={deletingAppData.environmentId}
          dataId={deletingAppData.dataId}
          name={deletingAppData.datasetName ?? deletingAppData.title}
          visibleRowCount={deletingAppData.tables.reduce(
            (n, t) => (t.hidden ? n : n + t.rowCount),
            0,
          )}
          sizeBytes={deletingAppData.sizeBytes}
          authorizedProjectCount={deletingAppData.authorizedProjectCount}
          onClose={() => setDeletingAppData(null)}
        />
      ) : null}
    </SidebarInset>
  );
}
