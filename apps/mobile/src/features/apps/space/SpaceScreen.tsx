/**
 * [INPUT]: Connected host Base/Open Artifact/Space Folder catalogs, project list, split sidebar flag, native drill-down header flag, and mobile workspace tab controls.
 * [OUTPUT]: Mobile Space (创作空间) screen with Home quick-create + grouped Projects + Recent creations, multi-level folder drill-down, optional folder Design System defaults, and Option-C split sidebar mode.
 * [POS]: Top-level Space tab that opens retained phone previews or selects the split workbench.
 * [PROTOCOL]: Update this header when making changes.
 */

import { xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useAtomValue } from "@effect/atom-react";
import { showBaseAccess } from "./mobileAppData.logic";
import type { MenuAction } from "@react-native-menu/menu";
import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import {
  buildSpaceProjects,
  spaceDeviceLabels,
  resolveSpaceProjectView,
  spaceRootKey,
  type SpaceProject,
} from "./spaceProjectCatalog";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { openArtifactTypeForComposerSkill } from "@t3tools/contracts/composerContext";
import type { OpenArtifactTypeId } from "@t3tools/contracts/openArtifactTypes";
import { BOTTEGA_BASE_APP_ID, baseTableRoute } from "@t3tools/contracts/baseRoutes";
import type { InstalledTemplateRecord } from "@t3tools/contracts/bottega";
import * as Haptics from "expo-haptics";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { use, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Pressable, type TextInputInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import * as Dialog from "../../../components/ui/Dialog";
import { Menu } from "../../../components/ui/Menu";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { SearchField } from "../../../components/ui/SearchField";
import { Toast } from "../../../components/ui/Toast";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { rootStackState } from "../../../lib/root-stack-reset";
import { uuidv4 } from "../../../lib/uuid";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { useProjects } from "../../../state/entities";
import { useEnvironments } from "../../../state/environments";
import { useMobileProjectGroupingSettings } from "../../../state/project-grouping";
import { SpaceProjectHeader, SpaceProjectShelf } from "./SpaceProjects";
import { useEnvironmentsWithScope } from "../../../state/session";
import { createNewTaskDraft } from "../../../state/use-composer-drafts";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { insertAppSkill, mobileComposerSkills } from "../composerSkills";
import { isProjectWriteLockedInSnapshot } from "../projectMove/mobileProjectMove.logic";
import {
  mobileProjectMoveStateAtom,
  readIsMobileProjectWriteLockedByMove,
} from "../projectMove/mobileProjectMoveStore";
import { SpaceCreationIcon, SpaceCreationTileArtwork, SpaceMoreTileArtwork } from "./SpaceArtwork";
import { SpaceCardThumbnail } from "./SpaceCardThumbnail";
import {
  SpaceCreateArtifactSheet,
  type DesignSystemCreationKind,
  type SpaceCreateArtifactSubmitInput,
} from "./SpaceCreateArtifactSheet";
import { SpaceCreateBaseSheet } from "./SpaceCreateBaseSheet";
import { SpaceCreateSheet } from "./SpaceCreateSheet";
import { SpaceUseTemplateSheet } from "./SpaceUseTemplateSheet";
import { SpaceFilterSheet } from "./SpaceFilterSheet";
import { SpaceFolderDesignSystemSheet } from "./SpaceFolderDesignSystemSheet";
import { SpaceFolderFormSheet, type SpaceFolderFormSubmitInput } from "./SpaceFolderFormSheet";
import { useSpaceLabels } from "./SpaceLabels";
import { SpaceMoveToFolderSheet } from "./SpaceMoveToFolderSheet";
import { SpaceRenameSheet } from "./SpaceRenameSheet";
import {
  createSpaceArtifact,
  createSpaceBaseTable,
  createSpaceFolder,
  deleteSpaceFolder,
  moveSpaceItemsToFolder,
  openSpaceArtifact,
  showRecentSpaceArtifact,
  recordSpaceItemOpened,
  renameSpaceItem,
  restoreSpaceArtifact,
  restoreSpaceBaseTable,
  spaceAppDataCatalogAtom,
  spaceArtifactsCatalogAtom,
  spaceBaseCatalogAtom,
  spaceEnvironmentIdsAtom,
  spaceFoldersCatalogAtom,
  spaceInstalledTemplatesCatalogAtom,
  spaceOpenedAtAtom,
  spaceOptimisticTrashedKeysAtom,
  toggleSpaceItemPin,
  trashSpaceArtifact,
  trashSpaceBaseTable,
  updateSpaceFolder,
} from "./spaceAdapter";
import { registerSpaceCreateHandler } from "./spaceCreateTrigger";
import {
  resolveEffectiveMobileCreateDesignOptions,
  savePendingSpaceDesignOptions,
} from "./spaceDesignDefaults";
import {
  buildFolderDeletePlan,
  countFolderContents,
  filterSpaceItemsForLocation,
  getBackLocation,
  getCompatibleDesignSystems,
  listChildFoldersForLocation,
  moveTargetFromSpaceItem,
  resolveEffectiveSpaceLocation,
  resolveFolderDefaultDesignSystem,
  resolveHomeCreationProjectKey,
  resolveSpaceCreationProject,
  resolveSpaceCreationTarget,
  spaceFolderKey,
} from "./spaceFolders.logic";
import {
  publishSpaceDrilldownHeader,
  setSpaceLastUsedProjectKey,
  setSpaceLocation,
  spaceLastUsedProjectKeyAtom,
  spaceLocationAtom,
} from "./spaceFoldersState";
import {
  ALL_PROJECTS_KEY,
  DEFAULT_SPACE_FILTER_STATE,
  PERSONAL_PROJECT_KEY,
  buildBaseSpaceItems,
  clearSpaceFilters,
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  createSpaceOpenGuard,
  mergeSpaceItems,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  spaceTilePalette,
} from "./spaceScreen.logic";
import {
  cacheSpaceSplitArtifactUrl,
  publishSpaceSplitVisibleItems,
  selectSpaceSplitItem,
  spaceSplitSelectedKeyAtom,
} from "./spaceSplitState";
import {
  resolveCreatedBaseSidebarLocation,
  resolveNextSpaceSelectionAfterTrash,
  resolveSelectedSpaceSplitItem,
  revealCreatedSpaceItemFilters,
} from "./spaceSplitWorkbench.logic";
import {
  SPACE_QUICK_CREATE_KINDS,
  type MobileSpaceFolder,
  type SpaceCreationKind,
  type SpaceFilterState,
  type SpaceItem,
  type SpaceLocation,
  type SpaceMoveTarget,
  type SpacePendingTrashEntry,
  type SpaceProjectOption,
  type SpaceViewMode,
} from "./spaceTypes";

const TRASH_UNDO_DURATION_MS = 6_000;
const STATUS_TOAST_DURATION_MS = 3_200;

interface SpaceStatusNotice {
  readonly id: string;
  readonly message: string;
}

function ViewModeGlyph(props: { readonly mode: SpaceViewMode; readonly color: string }) {
  if (props.mode === "grid") {
    return (
      <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
        <Path
          d="M8 6h13M8 12h13M8 18h13"
          stroke={props.color}
          strokeWidth={1.9}
          strokeLinecap="round"
        />
        <Circle cx={3.5} cy={6} r={1.2} fill={props.color} />
        <Circle cx={3.5} cy={12} r={1.2} fill={props.color} />
        <Circle cx={3.5} cy={18} r={1.2} fill={props.color} />
      </Svg>
    );
  }
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={3} width={7.5} height={7.5} rx={1.8} stroke={props.color} strokeWidth={1.9} />
      <Rect
        x={13.5}
        y={3}
        width={7.5}
        height={7.5}
        rx={1.8}
        stroke={props.color}
        strokeWidth={1.9}
      />
      <Rect
        x={3}
        y={13.5}
        width={7.5}
        height={7.5}
        rx={1.8}
        stroke={props.color}
        strokeWidth={1.9}
      />
      <Rect
        x={13.5}
        y={13.5}
        width={7.5}
        height={7.5}
        rx={1.8}
        stroke={props.color}
        strokeWidth={1.9}
      />
    </Svg>
  );
}

const useSpaceHostNavigation = () => useNavigation();
type SpaceHostNavigation = ReturnType<typeof useSpaceHostNavigation>;

function createPendingTrashEntry(
  item: SpaceItem,
  trashId: string | undefined,
): SpacePendingTrashEntry {
  return {
    id: uuidv4(),
    item,
    ...(trashId !== undefined ? { trashId } : {}),
    createdAt: Date.now(),
  };
}

export function SpaceScreen(
  props: {
    readonly sidebar?: boolean;
    readonly nativeDrilldownHeader?: boolean;
    readonly hostNavigation?: SpaceHostNavigation;
  } = {},
) {
  const isSidebar = props.sidebar === true;
  const nativeDrilldownHeader = props.nativeDrilldownHeader === true;
  const gt = useGT();
  const resolveMessage = useMessages();
  const localNavigation = useNavigation();
  const navigation = props.hostNavigation ?? localNavigation;
  const focused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { layout, openWorkspaceTab, setPrimarySidebarVisible } = useAdaptiveWorkspaceLayout();
  const workspace = useWorkspaceTabControls();
  const selectedTab = useWorkspaceTabsSelector((state) => state.selectedTab) ?? "threads";
  const settingsOpen = workspace?.settingsOpen ?? false;
  // In split sidebar mode, keep sidebar actions and the dock Create trigger live while a detail
  // route (such as a Thread opened from Ask agent) sits beside the sidebar.
  const active = isSidebar
    ? tabActive && !settingsOpen && selectedTab === "space"
    : focused && tabActive;
  const searchMode = useWorkspaceTabsSelector((state) => state.tabs.space.searchMode) ?? "resting";
  const searchQuery = useWorkspaceTabsSelector((state) => state.tabs.space.query) ?? "";
  const searchOpen = searchMode !== "resting";
  const insets = useSafeAreaInsets();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  const projects = useProjects();
  const settings = useMobileProjectGroupingSettings();
  const { environments } = useEnvironments();
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const appDataCatalogState = useAtomValue(spaceAppDataCatalogAtom);
  const foldersCatalog = useAtomValue(spaceFoldersCatalogAtom);
  const installedTemplatesCatalog = useAtomValue(spaceInstalledTemplatesCatalogAtom);
  const connectedEnvIds = useAtomValue(spaceEnvironmentIdsAtom);
  const artifactItems = artifactCatalogState.items;
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);
  const splitSelectedKey = useAtomValue(spaceSplitSelectedKeyAtom);
  const rawLocation = useAtomValue(spaceLocationAtom);
  const lastUsedProjectKey = useAtomValue(spaceLastUsedProjectKeyAtom);
  const projectMoveState = useAtomValue(mobileProjectMoveStateAtom);
  const isProjectLockedByMove = (
    environmentId: EnvironmentId | null | undefined,
    projectId: ProjectId | null | undefined,
  ): boolean =>
    environmentId != null &&
    projectId != null &&
    isProjectWriteLockedInSnapshot(projectMoveState, environmentId, projectId);
  const isMoveTargetLocked = (target: SpaceMoveTarget): boolean =>
    target.kind === "folder"
      ? isProjectLockedByMove(target.folder.environmentId, target.folder.projectId)
      : isProjectLockedByMove(target.environmentId, target.projectId);

  const [filter, setFilter] = useState<SpaceFilterState>(DEFAULT_SPACE_FILTER_STATE);
  const [viewMode, setViewMode] = useState<SpaceViewMode>("grid");
  const [searchWholeProject, setSearchWholeProject] = useState(false);
  const [creationRootKey, setCreationRootKey] = useState<string | null>(null);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [createBaseOpen, setCreateBaseOpen] = useState(false);
  const [creatingBase, setCreatingBase] = useState(false);
  const [createBaseError, setCreateBaseError] = useState<string | null>(null);
  const [createArtifactKind, setCreateArtifactKind] = useState<DesignSystemCreationKind | null>(
    null,
  );
  const [creatingArtifact, setCreatingArtifact] = useState(false);
  const [createArtifactError, setCreateArtifactError] = useState<string | null>(null);
  const [useTemplateTarget, setUseTemplateTarget] = useState<{
    readonly template: InstalledTemplateRecord;
    readonly environmentId: EnvironmentId;
  } | null>(null);
  const [folderFormState, setFolderFormState] = useState<
    | { readonly mode: "create" }
    | { readonly mode: "edit"; readonly folder: MobileSpaceFolder }
    | null
  >(null);
  const [savingFolder, setSavingFolder] = useState(false);
  const [folderFormError, setFolderFormError] = useState<string | null>(null);
  const [folderDsSheetOpen, setFolderDsSheetOpen] = useState(false);
  const [savingFolderDs, setSavingFolderDs] = useState(false);
  const [moveTarget, setMoveTarget] = useState<SpaceMoveTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<SpaceItem | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [pendingTrash, setPendingTrash] = useState<SpacePendingTrashEntry | null>(null);
  const [statusNotice, setStatusNotice] = useState<SpaceStatusNotice | null>(null);
  const openGuardRef = useRef(createSpaceOpenGuard(false));
  const trashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTrashRef = useRef<SpacePendingTrashEntry | null>(null);
  const searchInputRef = useRef<TextInputInstance>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronously tracks screen focus and retained tab activity so stale async open or create responses cannot navigate after leaving Space
  useLayoutEffect(() => {
    const guard = openGuardRef.current;
    guard.setActive(active);
    return () => {
      guard.setActive(false);
    };
  }, [active]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears any active toast dismissal timers on unmount
  useEffect(() => {
    return () => {
      if (trashTimerRef.current) {
        clearTimeout(trashTimerRef.current);
        trashTimerRef.current = null;
      }
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
      pendingTrashRef.current = null;
    };
  }, []);

  const baseItems = buildBaseSpaceItems(baseCatalogState.catalogs, openedAtByKey);
  const allItems = mergeSpaceItems(baseItems, artifactItems, trashedKeys);
  const catalog = buildSpaceProjects({
    projects,
    settings,
    items: allItems,
    folders: foldersCatalog.folders,
    environmentIds: connectedEnvIds,
  });
  const deviceLabels = spaceDeviceLabels(environments);
  const projectOptions = collectSpaceProjectOptions(projects, allItems).map((project) =>
    catalog.byRoot.get(project.key)?.projectId === null
      ? { ...project, title: gt`Uncategorized` }
      : project,
  );
  const projectByKey = new Map<string, SpaceProjectOption>(
    projectOptions.map((project) => [project.key, project]),
  );

  const effectiveLocation = resolveEffectiveSpaceLocation(rawLocation, foldersCatalog.foldersByKey);
  const activeFolder =
    effectiveLocation.kind === "folder"
      ? (foldersCatalog.foldersByKey.get(
          spaceFolderKey(effectiveLocation.environmentId, effectiveLocation.folderId),
        ) ?? null)
      : null;

  const isHome = effectiveLocation.kind === "home";
  const isProjectRoot = effectiveLocation.kind === "project";
  const {
    currentProject,
    currentDevice,
    selectedProject,
    projectScope,
    showDevice,
    creationRoots: roots,
  } = resolveSpaceProjectView(catalog, effectiveLocation, filter.projectKey);
  const activeProjectTitle = isHome
    ? gt`Space`
    : currentProject
      ? (currentProject.title ?? gt`Uncategorized`)
      : gt`Project`;
  const parentScope =
    !isHome && effectiveLocation.projectGroup
      ? { projectGroup: effectiveLocation.projectGroup }
      : {};
  const childFolders = listChildFoldersForLocation(
    effectiveLocation,
    foldersCatalog.folders,
    projectScope,
  );

  const visibleItems = filterSpaceItemsForLocation({
    items: allItems,
    location: effectiveLocation,
    projectScope,
    folders: foldersCatalog.folders,
    foldersByKey: foldersCatalog.foldersByKey,
    folderKeyByItemKey: foldersCatalog.folderKeyByItemKey,
    filter: { ...filter, query: searchQuery },
    searchWholeProject,
  });

  const sidebarScopeItems = isSidebar
    ? filterSpaceItemsForLocation({
        items: allItems,
        location: effectiveLocation,
        projectScope,
        folders: foldersCatalog.folders,
        foldersByKey: foldersCatalog.foldersByKey,
        folderKeyByItemKey: foldersCatalog.folderKeyByItemKey,
        filter: { ...filter, pinnedOnly: false, query: searchQuery },
        searchWholeProject,
      })
    : visibleItems;
  const sidebarAllCount = sidebarScopeItems.length;
  const sidebarPinnedCount = sidebarScopeItems.filter((entry) => entry.pinned).length;
  const activeSplitItem = isSidebar
    ? resolveSelectedSpaceSplitItem(visibleItems, splitSelectedKey)
    : null;

  const effectiveFilterForCounts = isHome ? filter : { ...filter, projectKey: ALL_PROJECTS_KEY };
  const activeFilterCount = countActiveSpaceFilters(effectiveFilterForCounts);
  const sidebarNonPinnedFilterCount = countActiveSpaceFilters({
    ...effectiveFilterForCounts,
    pinnedOnly: false,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shares the split sidebar's filtered/sorted Space list with SpaceSplitPreviewPane across native columns
  useLayoutEffect(() => {
    if (!isSidebar) return;
    publishSpaceSplitVisibleItems(visibleItems);
  }, [isSidebar, visibleItems]);

  const activeFilterSummary = (() => {
    const parts: string[] = [];
    if (isHome && filter.projectKey !== ALL_PROJECTS_KEY) {
      if (selectedProject) parts.push(selectedProject.title ?? gt`Uncategorized`);
    }
    if (filter.typeFilter !== "all") {
      parts.push(kindLabel(filter.typeFilter));
    }
    if (!isSidebar && filter.pinnedOnly) {
      parts.push(gt`Pinned`);
    }
    return parts.join(" · ");
  })();

  const scopeEnvironments = (() => {
    const ids = new Set<EnvironmentId>(connectedEnvIds);
    for (const project of projectOptions) ids.add(project.environmentId);
    for (const folder of foldersCatalog.folders) ids.add(folder.environmentId);
    return [...ids].map((environmentId) => ({ environmentId }));
  })();
  const grantManagers = useEnvironmentsWithScope(scopeEnvironments, AuthAccessWriteScope);
  const operableEnvironments = useEnvironmentsWithScope(
    scopeEnvironments,
    AuthOrchestrationOperateScope,
  );
  const defaultPersonalEnvironmentId: EnvironmentId | undefined =
    activeFolder?.environmentId ??
    currentDevice ??
    connectedEnvIds.find((envId) => operableEnvironments.has(envId)) ??
    projectOptions.find((p) => operableEnvironments.has(p.environmentId))?.environmentId ??
    connectedEnvIds[0] ??
    projectOptions[0]?.environmentId;
  const creationRoots = roots.filter(
    (root) =>
      operableEnvironments.has(root.environmentId) &&
      !isProjectLockedByMove(root.environmentId, root.projectId),
  );
  const isCurrentLocationLocked = isProjectRoot
    ? creationRoots.length === 0
    : activeFolder !== null &&
      isProjectLockedByMove(activeFolder.environmentId, activeFolder.projectId);
  const canOperateActiveFolder =
    activeFolder !== null &&
    operableEnvironments.has(activeFolder.environmentId) &&
    !isProjectLockedByMove(activeFolder.environmentId, activeFolder.projectId);
  const canCreateFolderHere = isHome
    ? operableEnvironments.size > 0
    : isProjectRoot
      ? creationRoots.length > 0
      : canOperateActiveFolder;
  const writableProjectOptions = projectOptions.filter(
    (project) =>
      !isProjectLockedByMove(project.environmentId, project.projectId) &&
      operableEnvironments.has(project.environmentId),
  );
  const writableProjectByKey = new Map<string, SpaceProjectOption>(
    writableProjectOptions.map((project) => [project.key, project]),
  );
  const creationProjects = writableProjectOptions.filter(
    (project) =>
      catalog.byRoot.get(project.key)?.projectId !== null ||
      activeFolder?.projectKey === project.key,
  );
  const operablePersonalEnvironmentId =
    defaultPersonalEnvironmentId !== undefined &&
    operableEnvironments.has(defaultPersonalEnvironmentId)
      ? defaultPersonalEnvironmentId
      : undefined;

  const homeCreationProjectKey = resolveHomeCreationProjectKey({
    lastUsedProjectKey,
    filterProjectKey: selectedProject?.projectId
      ? spaceRootKey(selectedProject)
      : filter.projectKey,
    projects: creationProjects,
    operableEnvironmentIds: operableEnvironments,
    allowPersonal: operablePersonalEnvironmentId !== undefined,
  });

  const projectForCreation = (
    environmentId: EnvironmentId | undefined,
    projectId: ProjectId | null | undefined,
  ) =>
    resolveSpaceCreationProject(
      writableProjectByKey,
      catalog.uncategorized?.roots ?? [],
      environmentId,
      projectId,
    );
  const creationTarget = resolveSpaceCreationTarget(
    effectiveLocation,
    creationRoots.find((root) => spaceRootKey(root) === creationRootKey) ?? null,
    {
      homeProjectKey: homeCreationProjectKey,
      writable: writableProjectByKey,
      personalEnvironmentId: operablePersonalEnvironmentId,
    },
  );
  const creationProjectKey = creationTarget?.projectId
    ? spaceRootKey(creationTarget)
    : PERSONAL_PROJECT_KEY;
  const personalDestination = isHome
    ? operablePersonalEnvironmentId
    : creationTarget?.environmentId;
  const preferredRealProject = projectForCreation(
    creationTarget?.environmentId,
    creationTarget?.projectId,
  );
  const lockedBaseProjectKey = isHome ? undefined : preferredRealProject?.key;
  const canCreateBase = isHome ? writableProjectOptions.length > 0 : !!preferredRealProject;
  const canUseDestination = !isCurrentLocationLocked && (!isProjectRoot || !!creationTarget);
  const createTemplateEnvironmentId =
    creationTarget?.environmentId ?? defaultPersonalEnvironmentId ?? null;
  const createTemplateHostLabel = createTemplateEnvironmentId
    ? (deviceLabels.get(createTemplateEnvironmentId) ?? String(createTemplateEnvironmentId))
    : undefined;
  const createInstalledTemplates = createTemplateEnvironmentId
    ? (installedTemplatesCatalog.byEnvironment.get(createTemplateEnvironmentId) ?? [])
    : [];
  const createTemplatesLoading =
    createTemplateEnvironmentId !== null &&
    !installedTemplatesCatalog.readyEnvironmentIds.has(createTemplateEnvironmentId);

  const resolvedFolderDs = activeFolder
    ? resolveFolderDefaultDesignSystem({
        folderKey: activeFolder.key,
        foldersByKey: foldersCatalog.foldersByKey,
        items: allItems,
      })
    : null;
  const inheritedFolderDs = activeFolder?.parentId
    ? resolveFolderDefaultDesignSystem({
        folderKey: spaceFolderKey(activeFolder.environmentId, activeFolder.parentId),
        foldersByKey: foldersCatalog.foldersByKey,
        items: allItems,
      })
    : null;
  const activeFolderCompatibleDs = activeFolder
    ? getCompatibleDesignSystems({
        items: allItems,
        environmentId: activeFolder.environmentId,
        projectId: activeFolder.projectId,
      })
    : [];

  const showStatusToast = (message: string) => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    setStatusNotice({ id: uuidv4(), message });
    statusTimerRef.current = setTimeout(() => {
      setStatusNotice(null);
      statusTimerRef.current = null;
    }, STATUS_TOAST_DURATION_MS);
  };

  const dismissStatusToast = () => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusNotice(null);
  };

  const navigateToLocation = (next: SpaceLocation) => {
    openGuardRef.current.invalidate();
    setSpaceLocation(next);
    setSearchWholeProject(false);
    if (searchOpen) {
      workspace?.dispatch({ type: "cancel", tab: "space" });
    }
    if (next.kind === "project" || next.kind === "folder") {
      setSpaceLastUsedProjectKey(next.projectKey);
    }
  };

  const openProject = (project: SpaceProject, device: EnvironmentId | null) => {
    const root = device ? project.roots.find((entry) => entry.environmentId === device) : project;
    if (!root) return;
    const next: SpaceLocation = {
      kind: "project",
      projectKey: root.projectId === null ? PERSONAL_PROJECT_KEY : spaceRootKey(root),
      environmentId: root.environmentId,
      projectId: root.projectId,
      ...(device === null ? { projectGroup: project.key } : {}),
    };
    if (isProjectRoot) {
      openGuardRef.current.invalidate();
      setSpaceLocation(next);
      setSpaceLastUsedProjectKey(next.projectKey);
    } else navigateToLocation(next);
  };

  // Bind creation to one writable checkout before opening a sheet or creating a quick item.
  const chooseDestination = (open: () => void) => {
    if (!isProjectRoot || !currentProject) {
      open();
      return;
    }
    const select = (root: (typeof creationRoots)[number]) => {
      setCreationRootKey(spaceRootKey(root));
      open();
    };
    if (creationRoots.length === 1 && creationRoots[0]) select(creationRoots[0]);
    else if (creationRoots.length > 1) {
      void Dialog.choose(
        gt`Choose a device`,
        creationRoots.map((root) => {
          const device = deviceLabels.get(root.environmentId) ?? root.environmentId;
          const checkout = projectByKey.get(spaceRootKey(root));
          const sameDevice = creationRoots.some(
            (other) => other !== root && other.environmentId === root.environmentId,
          );
          return {
            text: sameDevice
              ? `${device} · ${checkout?.workspaceRoot || checkout?.title || root.projectId}`
              : device,
            onPress: () => select(root),
          };
        }),
      );
    }
  };
  const openCreate = () => chooseDestination(() => setCreateSheetOpen(true));
  const openCreateEvent = useEffectEvent(openCreate);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Binds the workspace dock to the current Space destination.
  useLayoutEffect(() => {
    if (!active) return;
    return registerSpaceCreateHandler(() => openCreateEvent());
  }, [active]);

  const enterFolder = (folder: MobileSpaceFolder) => {
    navigateToLocation({
      kind: "folder",
      ...parentScope,
      environmentId: folder.environmentId,
      projectId: folder.projectId,
      projectKey: folder.projectKey,
      folderId: folder.id,
    });
  };

  const goBackLocation = () => {
    navigateToLocation(getBackLocation(effectiveLocation, foldersCatalog.foldersByKey));
  };

  const backLabel = (() => {
    if (effectiveLocation.kind === "home") return "";
    if (effectiveLocation.kind === "project") return gt`Space`;
    if (activeFolder?.parentId) {
      const parent = foldersCatalog.foldersByKey.get(
        spaceFolderKey(activeFolder.environmentId, activeFolder.parentId),
      );
      if (parent) return parent.name;
    }
    return activeProjectTitle;
  })();

  const projectLabelForFolder = (folder: MobileSpaceFolder): string =>
    folder.projectId === null
      ? gt`Uncategorized`
      : (projectByKey.get(folder.projectKey)?.title ?? gt`Project`);

  const destinationLabelForCreate = (() => {
    if (effectiveLocation.kind === "home") {
      if (homeCreationProjectKey === PERSONAL_PROJECT_KEY) return gt`Uncategorized`;
      return projectByKey.get(homeCreationProjectKey)?.title ?? gt`Uncategorized`;
    }
    if (activeFolder) {
      return `${activeProjectTitle} / ${activeFolder.name}`;
    }
    return gt`${{ project: activeProjectTitle }} (Top level)`;
  })();

  const openNewFolderSheet = () => {
    if (!canCreateFolderHere) return;
    setFolderFormError(null);
    setFolderFormState({ mode: "create" });
  };

  const openEditFolderSheet = (folder: MobileSpaceFolder) => {
    if (
      !operableEnvironments.has(folder.environmentId) ||
      isProjectLockedByMove(folder.environmentId, folder.projectId)
    ) {
      return;
    }
    setFolderFormError(null);
    setFolderFormState({ mode: "edit", folder });
  };

  const openMoveFolderSheet = (folder: MobileSpaceFolder) => {
    if (
      !operableEnvironments.has(folder.environmentId) ||
      isProjectLockedByMove(folder.environmentId, folder.projectId)
    ) {
      return;
    }
    setMoveTarget({
      kind: "folder",
      folder,
      projectName: projectLabelForFolder(folder),
    });
  };

  const confirmDeleteFolder = (folder: MobileSpaceFolder) => {
    if (
      !operableEnvironments.has(folder.environmentId) ||
      isProjectLockedByMove(folder.environmentId, folder.projectId)
    ) {
      return;
    }
    const plan = buildFolderDeletePlan({
      folder,
      folders: foldersCatalog.folders,
      items: allItems,
      foldersByKey: foldersCatalog.foldersByKey,
      folderKeyByItemKey: foldersCatalog.folderKeyByItemKey,
    });
    const folderProjectLabel = projectLabelForFolder(folder);
    const formatDeleteTargetLabel = (
      targetParentId: string | null,
      targetParentFolder: MobileSpaceFolder | null,
    ) =>
      targetParentId === null
        ? gt`${{ project: folderProjectLabel }} (Top level)`
        : targetParentFolder
          ? gt`"${{ name: targetParentFolder.name }}"`
          : gt`the parent folder`;
    const targetLabel = formatDeleteTargetLabel(folder.parentId, plan.targetParentFolder);

    const executeDelete = () => {
      if (readIsMobileProjectWriteLockedByMove(folder.environmentId, folder.projectId)) {
        return;
      }
      void deleteSpaceFolder({
        environmentId: folder.environmentId,
        id: folder.id,
      }).then((result) => {
        if (!result.ok) {
          Dialog.alert(
            gt`Could not delete folder`,
            result.message ?? gt`Please check the host connection and try again.`,
          );
          return;
        }
        const actualParent = result.value.targetParentId
          ? (foldersCatalog.foldersByKey.get(
              spaceFolderKey(folder.environmentId, result.value.targetParentId),
            ) ?? null)
          : null;
        const actualNextLocation: SpaceLocation = result.value.targetParentId
          ? {
              kind: "folder",
              ...parentScope,
              environmentId: folder.environmentId,
              projectId: folder.projectId,
              projectKey: folder.projectKey,
              folderId: result.value.targetParentId,
            }
          : {
              kind: "project",
              projectKey: folder.projectKey,
              ...parentScope,
              environmentId: folder.environmentId,
              projectId: folder.projectId,
            };
        if (activeFolder?.key === folder.key) {
          navigateToLocation(actualNextLocation);
        }
        if (result.value.movedItemCount + result.value.movedFolderCount === 0) {
          showStatusToast(gt`Removed empty folder "${{ name: folder.name }}".`);
        } else {
          const actualTargetLabel = formatDeleteTargetLabel(
            result.value.targetParentId,
            actualParent,
          );
          showStatusToast(
            gt`Removed "${{ name: folder.name }}". Contents safely moved to ${{ target: actualTargetLabel }}.`,
          );
        }
      });
    };

    if (plan.isEmpty) {
      void Dialog.confirm({
        title: gt`Delete empty folder "${{ name: folder.name }}"?`,
        message: gt`This empty folder will be removed.`,
        confirmText: gt`Delete folder`,
        destructive: true,
        onConfirm: executeDelete,
      });
      return;
    }

    const itemSummary =
      plan.directItemCount === 1
        ? gt`1 creation`
        : gt`${{ count: plan.directItemCount }} creations`;
    const subfolderSummary =
      plan.directSubfolderCount === 1
        ? gt`1 subfolder`
        : gt`${{ count: plan.directSubfolderCount }} subfolders`;
    const summary =
      plan.directItemCount > 0 && plan.directSubfolderCount > 0
        ? gt`${{ items: itemSummary }} and ${{ subfolders: subfolderSummary }}`
        : plan.directItemCount > 0
          ? itemSummary
          : subfolderSummary;

    const line1 = gt`The ${{ summary }} inside will not be deleted. They will move back to ${{ target: targetLabel }}.`;
    const line2 = gt`Only this folder group is removed.`;

    void Dialog.confirm({
      title: gt`Delete folder "${{ name: folder.name }}"?`,
      message: `${line1}\n${line2}`,
      confirmText: gt`Delete folder only`,
      destructive: true,
      onConfirm: executeDelete,
    });
  };

  const handleDrilldownBackEvent = useEffectEvent(() => goBackLocation());
  const handleEditActiveFolderEvent = useEffectEvent(() => {
    if (activeFolder) openEditFolderSheet(activeFolder);
  });
  const handleMoveActiveFolderEvent = useEffectEvent(() => {
    if (activeFolder) openMoveFolderSheet(activeFolder);
  });
  const handleDeleteActiveFolderEvent = useEffectEvent(() => {
    if (activeFolder) confirmDeleteFolder(activeFolder);
  });

  const locationKey =
    effectiveLocation.kind === "home"
      ? "home"
      : effectiveLocation.kind === "project"
        ? `project:${effectiveLocation.projectKey}`
        : `folder:${effectiveLocation.environmentId}:${effectiveLocation.folderId}`;
  const activeFolderKey = activeFolder?.key ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the active drill-down back button and subfolder menu to native iOS/Android workspace headers
  useLayoutEffect(() => {
    if (!nativeDrilldownHeader) return;
    if (!active || effectiveLocation.kind === "home") {
      publishSpaceDrilldownHeader(null);
      return;
    }
    publishSpaceDrilldownHeader({
      locationKey,
      backLabel,
      onBack: () => handleDrilldownBackEvent(),
      ...(activeFolderKey !== null && canOperateActiveFolder
        ? {
            folderMenuTitle: gt`Folder actions`,
            folderMenuItems: [
              {
                id: "space-folder-edit",
                title: gt`Edit name and description`,
                icon: "pencil",
                onPress: () => handleEditActiveFolderEvent(),
              },
              {
                id: "space-folder-move",
                title: gt`Move to folder…`,
                icon: "folder",
                onPress: () => handleMoveActiveFolderEvent(),
              },
              {
                id: "space-folder-delete",
                title: gt`Delete folder…`,
                icon: "trash",
                destructive: true,
                onPress: () => handleDeleteActiveFolderEvent(),
              },
            ],
          }
        : {}),
    });
    return () => {
      publishSpaceDrilldownHeader(null);
    };
  }, [
    active,
    activeFolderKey,
    backLabel,
    canOperateActiveFolder,
    effectiveLocation.kind,
    gt,
    locationKey,
    nativeDrilldownHeader,
  ]);

  const openBaseTable = (input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: SpaceProjectOption["projectId"];
    readonly tableName: string;
    readonly tableId?: string;
    readonly projectName?: string;
    readonly itemKey?: string;
  }) => {
    openGuardRef.current.invalidate();
    if (input.itemKey) recordSpaceItemOpened(input.itemKey);
    navigation.navigate("BottegaApp", {
      environmentId: input.environmentId,
      projectId: input.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute(input.tableName),
      ...(input.tableId ? { tableId: input.tableId } : {}),
      tableName: input.tableName,
      ...(input.projectName ? { projectName: input.projectName } : {}),
    });
  };

  const launchArtifactPreview = async (item: {
    readonly key: string;
    readonly environmentId: EnvironmentId;
    readonly artifactId: string;
    readonly fallbackArtifact?: Extract<SpaceItem, { readonly kind: "artifact" }>;
  }) => {
    const guard = openGuardRef.current;
    const requestToken = guard.begin(item.key);
    if (requestToken === null) return;
    if (showRecentSpaceArtifact(item, "space")) {
      guard.finish(requestToken);
      return;
    }
    const result = await openSpaceArtifact({
      environmentId: item.environmentId,
      artifactId: item.artifactId,
    });
    if (!guard.finish(requestToken)) return;
    if (result.ok) {
      navigation.navigate("ThreadLocalPreview", {
        environmentId: item.environmentId,
        url: result.value.url,
        sessionKey: spaceArtifactItemKey(item.environmentId, item.artifactId),
        spaceArtifact: { artifact: result.value.artifact, openedFrom: "space" },
      });
      return;
    }
    if (item.fallbackArtifact?.url) {
      navigation.navigate("ThreadLocalPreview", {
        environmentId: item.environmentId,
        url: item.fallbackArtifact.url,
        sessionKey: spaceArtifactItemKey(item.environmentId, item.artifactId),
        spaceArtifact: { artifact: item.fallbackArtifact, openedFrom: "space" },
      });
      return;
    }
    Dialog.alert(
      gt`Could not open artifact`,
      result.message ?? gt`Please check the host connection and try again.`,
    );
  };

  const currentTopRoute = () => {
    const stackState = rootStackState(navigation);
    return stackState?.routes[stackState.index];
  };

  const focusSplitWorkbench = (
    itemKey: string,
    options?: { readonly expectedTopRouteKey?: string | null },
  ) => {
    selectSpaceSplitItem(itemKey);
    const topRoute = currentTopRoute();
    const sameRouteAsInitiated =
      options?.expectedTopRouteKey === undefined ||
      (topRoute?.key ?? null) === options.expectedTopRouteKey;
    if (topRoute && topRoute.name !== "Home" && sameRouteAsInitiated) {
      openWorkspaceTab("space");
    }
    if (layout.variant === "medium" && sameRouteAsInitiated) {
      setPrimarySidebarVisible(false);
    }
  };

  const revealCreatedItemInSidebar = (
    created: {
      readonly key: string;
      readonly kind: SpaceCreationKind;
      readonly projectKey: string;
      readonly pinned: boolean;
    },
    expectedTopRouteKey: string | null,
  ) => {
    recordSpaceItemOpened(created.key);
    const revealed = revealCreatedSpaceItemFilters(filter, searchQuery, created, catalog.byRoot);
    if (revealed.filterChanged) {
      setFilter(revealed.nextFilter);
    }
    if (revealed.clearSearch) {
      workspace?.dispatch({ type: "cancel", tab: "space" });
    }
    focusSplitWorkbench(created.key, { expectedTopRouteKey });
  };

  const openItem = (item: SpaceItem) => {
    openGuardRef.current.invalidate();
    if (isSidebar) {
      recordSpaceItemOpened(item.key);
      focusSplitWorkbench(item.key);
      return;
    }
    if (item.kind === "base") {
      openBaseTable({
        environmentId: item.environmentId,
        projectId: item.projectId,
        tableName: item.tableName,
        ...(item.tableId ? { tableId: item.tableId } : {}),
        ...(item.projectName ? { projectName: item.projectName } : {}),
        itemKey: item.key,
      });
      return;
    }
    void launchArtifactPreview({
      key: item.key,
      environmentId: item.environmentId,
      artifactId: item.artifactId,
      fallbackArtifact: item,
    });
  };

  const startArtifactFromChat = (kind: OpenArtifactTypeId, project: SpaceProjectOption) => {
    if (isCurrentLocationLocked) return;
    if (readIsMobileProjectWriteLockedByMove(project.environmentId, project.projectId)) {
      return;
    }
    const draftId = createNewTaskDraft({
      environmentId: project.environmentId,
      projectId: project.projectId,
    });
    const skill = mobileComposerSkills.find(
      (entry) => openArtifactTypeForComposerSkill(entry.skillId) === kind,
    );
    if (skill) {
      insertAppSkill(draftId, skill.skillId, resolveMessage(skill.title), {
        project: {
          environmentId: project.environmentId,
          projectId: project.projectId,
        },
      });
    }
    navigation.dispatch(
      StackActions.push("Thread", {
        draft: {
          environmentId: String(project.environmentId),
          projectId: String(project.projectId),
          draftId,
          title: project.title,
        },
      }),
    );
  };

  const offerChatFallback = (
    kind: OpenArtifactTypeId,
    environmentId: EnvironmentId,
    projectId?: ProjectId,
  ) => {
    const project = projectForCreation(environmentId, projectId);
    if (!project) {
      Dialog.alert(gt`No project connected`, gt`Connect a host with a project to start a chat.`);
      return;
    }
    Dialog.confirm({
      title: gt`Start from chat`,
      message: gt`Direct blank creation requires an updated Bottega host. Would you like to create this artifact from a new chat instead?`,
      confirmText: gt`Start from chat`,
      onConfirm: () => startArtifactFromChat(kind, project),
    });
  };

  const handleSelectCreateKind = (kind: SpaceCreationKind) => {
    if (!canUseDestination) return;
    if (kind === "base") {
      if (!canCreateBase) return;
      setCreateBaseError(null);
      setCreateBaseOpen(true);
      return;
    }
    if (kind === "design" || kind === "slides") {
      if (!defaultPersonalEnvironmentId && writableProjectOptions.length === 0) {
        if (projectOptions.length === 0) {
          Dialog.alert(gt`No project connected`, gt`Connect a host with a project first.`);
        }
        return;
      }
      setCreateArtifactError(null);
      setCreateArtifactKind(kind);
      return;
    }

    const targetEnvId = creationTarget?.environmentId;
    const targetProjectId = creationTarget?.projectId ?? undefined;

    if (!targetEnvId || isProjectLockedByMove(targetEnvId, targetProjectId)) {
      if (!targetEnvId) {
        Dialog.alert(gt`No project connected`, gt`Connect a host with a project first.`);
      }
      return;
    }

    const guard = openGuardRef.current;
    const createToken = guard.begin(`create:${kind}`);
    if (createToken === null) return;
    const startTopRouteKey = currentTopRoute()?.key ?? null;
    setSpaceLastUsedProjectKey(creationProjectKey);
    void createSpaceArtifact({
      environmentId: targetEnvId,
      ...(targetProjectId ? { projectId: targetProjectId } : {}),
      artifactType: kind,
      ...(activeFolder ? { folderId: activeFolder.id } : {}),
    }).then((result) => {
      if (!guard.finish(createToken)) return;
      if (result.ok) {
        if (isSidebar) {
          if (result.value.url) {
            cacheSpaceSplitArtifactUrl(result.value.key, result.value.url);
          }
          revealCreatedItemInSidebar(
            {
              key: result.value.key,
              kind,
              projectKey: creationProjectKey,
              pinned: result.value.pinned,
            },
            startTopRouteKey,
          );
          return;
        }
        void launchArtifactPreview({
          key: result.value.key,
          environmentId: result.value.environmentId,
          artifactId: result.value.artifactId,
          fallbackArtifact: result.value,
        });
        return;
      }
      if (result.reason === "unsupported") {
        offerChatFallback(kind, targetEnvId, targetProjectId);
        return;
      }
      Dialog.alert(
        gt`Could not create artifact`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
    });
  };

  const handleCreateArtifactSubmit = async (input: SpaceCreateArtifactSubmitInput) => {
    if (isProjectLockedByMove(input.environmentId, input.projectId)) return;
    const guard = openGuardRef.current;
    const createToken = guard.begin(`create-artifact:${input.artifactType}:${input.projectKey}`);
    if (createToken === null) return;
    const startTopRouteKey = currentTopRoute()?.key ?? null;
    setCreatingArtifact(true);
    setCreateArtifactError(null);
    const result = await createSpaceArtifact({
      environmentId: input.environmentId,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      artifactType: input.artifactType,
      ...(input.title ? { title: input.title } : {}),
      ...(activeFolder ? { folderId: activeFolder.id } : {}),
      ...(input.designSystemId !== undefined ? { designSystemId: input.designSystemId } : {}),
    });
    setCreatingArtifact(false);
    if (!guard.finish(createToken)) return;
    if (!result.ok) {
      if (result.reason === "unsupported") {
        setCreateArtifactKind(null);
        offerChatFallback(input.artifactType, input.environmentId, input.projectId);
        return;
      }
      setCreateArtifactError(
        result.message ?? gt`Could not create artifact. Please check the host connection.`,
      );
      return;
    }

    const folderDefaultDsId = activeFolder
      ? (resolvedFolderDs?.designSystem.artifactId ?? null)
      : null;
    const pendingOptions = resolveEffectiveMobileCreateDesignOptions({
      artifactType: input.artifactType,
      artifactId: result.value.artifactId,
      submittedDesignSystemId: input.designSystemId,
      folderDefaultDesignSystemId: folderDefaultDsId,
    });
    savePendingSpaceDesignOptions(
      result.value.environmentId,
      result.value.artifactId,
      pendingOptions,
    );

    setSpaceLastUsedProjectKey(input.projectKey);
    setCreateArtifactKind(null);
    if (isSidebar) {
      if (result.value.url) {
        cacheSpaceSplitArtifactUrl(result.value.key, result.value.url);
      }
      revealCreatedItemInSidebar(
        {
          key: result.value.key,
          kind: input.artifactType,
          projectKey: input.projectKey,
          pinned: result.value.pinned,
        },
        startTopRouteKey,
      );
      return;
    }
    void launchArtifactPreview({
      key: result.value.key,
      environmentId: result.value.environmentId,
      artifactId: result.value.artifactId,
      fallbackArtifact: result.value,
    });
  };

  const handleCreateBaseSubmit = async (input: {
    readonly project: SpaceProjectOption;
    readonly tableName: string;
    readonly pin: boolean;
  }) => {
    if (isProjectLockedByMove(input.project.environmentId, input.project.projectId)) return;
    const guard = openGuardRef.current;
    const createToken = guard.begin(`create-base:${input.project.key}:${input.tableName.trim()}`);
    if (createToken === null) return;
    const startTopRouteKey = currentTopRoute()?.key ?? null;
    setCreatingBase(true);
    setCreateBaseError(null);
    const targetFolder =
      activeFolder &&
      activeFolder.environmentId === input.project.environmentId &&
      activeFolder.projectId === input.project.projectId
        ? activeFolder
        : null;
    const result = await createSpaceBaseTable({
      environmentId: input.project.environmentId,
      projectId: input.project.projectId,
      tableName: input.tableName,
      pin: input.pin,
      ...(targetFolder ? { folderId: targetFolder.id } : {}),
    });
    setCreatingBase(false);
    if (!guard.finish(createToken)) return;
    if (!result.ok) {
      setCreateBaseError(result.message ?? gt`Could not create the table. Please try again.`);
      return;
    }
    setSpaceLastUsedProjectKey(input.project.key);
    setCreateBaseOpen(false);
    const createdItemKey = spaceBaseItemKey(
      input.project.environmentId,
      input.project.projectId,
      result.value.tableName,
    );
    if (targetFolder && result.value.filedInFolder === false) {
      const createdTableName = result.value.tableName;
      if (isSidebar) {
        navigateToLocation({
          kind: "project",
          projectKey: input.project.key,
          environmentId: input.project.environmentId,
          projectId: input.project.projectId,
        });
        revealCreatedItemInSidebar(
          {
            key: createdItemKey,
            kind: "base",
            projectKey: input.project.key,
            pinned: input.pin,
          },
          startTopRouteKey,
        );
      }
      void Dialog.confirm({
        title: gt`Table created at top level`,
        message: gt`"${{ name: createdTableName }}" was created in ${{ project: input.project.title }}, but could not be moved into "${{ folder: targetFolder.name }}".`,
        confirmText: gt`Retry move`,
        onConfirm: () => {
          if (
            readIsMobileProjectWriteLockedByMove(
              input.project.environmentId,
              input.project.projectId,
            )
          ) {
            return;
          }
          const retryToken = openGuardRef.current.begin(
            `retry-move-base:${input.project.key}:${createdTableName}`,
          );
          if (retryToken === null) return;
          void moveSpaceItemsToFolder({
            environmentId: input.project.environmentId,
            items: [
              {
                kind: "base",
                projectId: input.project.projectId,
                tableName: createdTableName,
              },
            ],
            folderId: targetFolder.id,
          }).then((moved) => {
            const canNavigate = openGuardRef.current.finish(retryToken);
            if (!moved.ok) {
              Dialog.alert(
                gt`Could not move item`,
                moved.message ?? gt`Could not move item. Please try again.`,
              );
              return;
            }
            if (isSidebar && canNavigate) {
              navigateToLocation({
                kind: "folder",
                environmentId: targetFolder.environmentId,
                projectId: targetFolder.projectId,
                projectKey: targetFolder.projectKey,
                folderId: targetFolder.id,
              });
            }
            showStatusToast(
              gt`Moved "${{ name: createdTableName }}" to "${{ destination: targetFolder.name }}"`,
            );
          });
        },
      });
      return;
    }
    if (isSidebar) {
      const nextSidebarLocation = resolveCreatedBaseSidebarLocation({
        location: effectiveLocation,
        projectScope,
        targetProject: input.project,
        filedInTargetFolder: targetFolder !== null,
      });
      if (nextSidebarLocation) {
        navigateToLocation(nextSidebarLocation);
      }
      revealCreatedItemInSidebar(
        {
          key: createdItemKey,
          kind: "base",
          projectKey: input.project.key,
          pinned: input.pin,
        },
        startTopRouteKey,
      );
      return;
    }
    openBaseTable({
      environmentId: input.project.environmentId,
      projectId: input.project.projectId,
      tableName: result.value.tableName,
    });
  };

  const handleFolderFormSubmit = async (input: SpaceFolderFormSubmitInput) => {
    if (!folderFormState) return;
    const targetEnvironmentId =
      folderFormState.mode === "edit" ? folderFormState.folder.environmentId : input.environmentId;
    const targetProjectId =
      folderFormState.mode === "edit" ? folderFormState.folder.projectId : input.projectId;
    if (
      !operableEnvironments.has(targetEnvironmentId) ||
      isProjectLockedByMove(targetEnvironmentId, targetProjectId)
    ) {
      return;
    }
    setSavingFolder(true);
    setFolderFormError(null);

    if (folderFormState.mode === "edit") {
      const result = await updateSpaceFolder({
        environmentId: folderFormState.folder.environmentId,
        id: folderFormState.folder.id,
        name: input.name,
        description: input.description,
      });
      setSavingFolder(false);
      if (!result.ok) {
        setFolderFormError(result.message ?? gt`Could not update folder. Please try again.`);
        return;
      }
      setFolderFormState(null);
      return;
    }

    const parentId =
      activeFolder &&
      activeFolder.environmentId === input.environmentId &&
      activeFolder.projectId === input.projectId
        ? activeFolder.id
        : null;
    const result = await createSpaceFolder({
      environmentId: input.environmentId,
      projectId: input.projectId,
      parentId,
      name: input.name,
      description: input.description,
    });
    setSavingFolder(false);
    if (!result.ok) {
      setFolderFormError(result.message ?? gt`Could not create folder. Please try again.`);
      return;
    }
    setSpaceLastUsedProjectKey(input.projectKey);
    setFolderFormState(null);
    const targetProjectName =
      input.projectId === null
        ? gt`Uncategorized`
        : (projectByKey.get(input.projectKey)?.title ?? gt`Project`);
    showStatusToast(
      gt`Created folder "${{ name: result.value.name }}" in ${{ project: targetProjectName }}`,
    );
  };

  const handleSetFolderDesignSystem = async (
    folder: MobileSpaceFolder,
    designSystemId: string | null,
  ) => {
    if (
      !operableEnvironments.has(folder.environmentId) ||
      isProjectLockedByMove(folder.environmentId, folder.projectId)
    ) {
      return;
    }
    setSavingFolderDs(true);
    const result = await updateSpaceFolder({
      environmentId: folder.environmentId,
      id: folder.id,
      defaultDesignSystemId: designSystemId,
    });
    setSavingFolderDs(false);
    if (!result.ok) {
      Dialog.alert(
        gt`Could not update folder design system`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
      return;
    }
    setFolderDsSheetOpen(false);
  };

  const handlePinToggle = (item: SpaceItem) => {
    if (isProjectLockedByMove(item.environmentId, item.projectId ?? null)) return;
    void Haptics.selectionAsync().catch(() => undefined);
    void toggleSpaceItemPin(item).then((result) => {
      if (!result.ok) {
        Dialog.alert(
          gt`Could not update pin`,
          result.message ?? gt`Please check the host connection and try again.`,
        );
      }
    });
  };

  const handleRenameSubmit = async (item: SpaceItem, nextTitle: string) => {
    if (isProjectLockedByMove(item.environmentId, item.projectId ?? null)) return;
    setRenaming(true);
    setRenameError(null);
    const result = await renameSpaceItem(item, nextTitle);
    setRenaming(false);
    if (!result.ok) {
      setRenameError(result.message ?? gt`Could not rename this item.`);
      return;
    }
    setRenameTarget(null);
  };

  const dismissTrashToast = () => {
    if (trashTimerRef.current) {
      clearTimeout(trashTimerRef.current);
      trashTimerRef.current = null;
    }
    pendingTrashRef.current = null;
    setPendingTrash(null);
  };

  const handleMoveToTrash = async (item: SpaceItem) => {
    if (isProjectLockedByMove(item.environmentId, item.projectId ?? null)) return;
    dismissTrashToast();
    let trashId: string | undefined;
    if (item.kind === "base") {
      const result = await trashSpaceBaseTable({
        environmentId: item.environmentId,
        projectId: item.projectId,
        tableName: item.tableName,
      });
      if (!result.ok) {
        Dialog.alert(
          gt`Could not delete table`,
          result.message ?? gt`Please check the host connection and try again.`,
        );
        return;
      }
      trashId = result.value.trashId;
    } else {
      const result = await trashSpaceArtifact({
        environmentId: item.environmentId,
        artifactId: item.artifactId,
      });
      if (!result.ok) {
        Dialog.alert(
          gt`Could not delete artifact`,
          result.message ?? gt`Please check the host connection and try again.`,
        );
        return;
      }
    }

    const entry = createPendingTrashEntry(item, trashId);
    if (isSidebar) {
      selectSpaceSplitItem(
        resolveNextSpaceSelectionAfterTrash(visibleItems, item.key, activeSplitItem?.key ?? null),
      );
    }
    pendingTrashRef.current = entry;
    setPendingTrash(entry);
    trashTimerRef.current = setTimeout(() => {
      dismissTrashToast();
    }, TRASH_UNDO_DURATION_MS);
  };

  const handleUndoTrash = async () => {
    const entry = pendingTrashRef.current;
    if (
      !entry ||
      readIsMobileProjectWriteLockedByMove(entry.item.environmentId, entry.item.projectId ?? null)
    ) {
      return;
    }
    dismissTrashToast();
    if (entry.item.kind === "base") {
      if (entry.trashId) {
        const result = await restoreSpaceBaseTable({
          environmentId: entry.item.environmentId,
          projectId: entry.item.projectId,
          trashId: entry.trashId,
          tableName: entry.item.tableName,
        });
        if (!result.ok) {
          Dialog.alert(
            gt`Could not restore table`,
            result.message ?? gt`Please check the host connection and try again.`,
          );
        } else if (isSidebar) {
          selectSpaceSplitItem(entry.item.key);
        }
      }
      return;
    }
    const result = await restoreSpaceArtifact({
      environmentId: entry.item.environmentId,
      artifactId: entry.item.artifactId,
    });
    if (!result.ok) {
      Dialog.alert(
        gt`Could not restore artifact`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
    } else if (isSidebar) {
      selectSpaceSplitItem(entry.item.key);
    }
  };

  const canToggleFolderDefaultForItem = (item: SpaceItem): boolean =>
    activeFolder !== null &&
    canOperateActiveFolder &&
    operableEnvironments.has(item.environmentId) &&
    item.kind === "artifact" &&
    item.artifactType === "design-system" &&
    item.environmentId === activeFolder.environmentId &&
    (!item.projectId || item.projectId === activeFolder.projectId);

  const menuActionsForItem = (item: SpaceItem): MenuAction[] => {
    const locked = isProjectLockedByMove(item.environmentId, item.projectId ?? null);
    if (locked) return [];
    const canOperateItem = operableEnvironments.has(item.environmentId);
    const showFolderDsAction = canToggleFolderDefaultForItem(item);
    const isFolderDefault =
      showFolderDsAction &&
      item.kind === "artifact" &&
      activeFolder?.defaultDesignSystemId === item.artifactId;
    return [
      {
        id: "pin",
        title: item.pinned ? gt`Unpin` : gt`Pin`,
        image: item.pinned ? "pin.slash" : "pin",
      },
      ...(showBaseAccess(item.kind, grantManagers.has(item.environmentId), locked)
        ? [{ id: "access", title: gt`Access permissions`, image: "lock.shield" as const }]
        : []),
      ...(canOperateItem
        ? [
            {
              id: "move",
              title: gt`Move to folder…`,
              image: "folder",
            },
          ]
        : []),
      ...(showFolderDsAction
        ? [
            {
              id: "toggle-folder-ds",
              title: isFolderDefault ? gt`Remove folder default` : gt`Set as folder default`,
              image: "paintpalette",
            },
          ]
        : []),
      {
        id: "rename",
        title: gt`Rename`,
        image: "pencil",
      },
      {
        id: "delete",
        title: gt`Move to trash`,
        image: "trash",
        attributes: { destructive: true },
      },
    ];
  };

  const handleItemMenuAction = (item: SpaceItem, actionId: string) => {
    if (isProjectLockedByMove(item.environmentId, item.projectId ?? null)) return;
    if (
      actionId === "access" &&
      item.kind === "base" &&
      showBaseAccess(
        item.kind,
        grantManagers.has(item.environmentId),
        isProjectLockedByMove(item.environmentId, item.projectId),
      )
    ) {
      navigation.navigate("BottegaAppData", {
        environmentId: item.environmentId,
        projectId: item.projectId,
        tableId: item.tableId,
        title: item.tableName,
        initialPermissions: true,
      });
      return;
    }
    if (actionId === "pin") {
      handlePinToggle(item);
      return;
    }
    if (actionId === "move") {
      if (!operableEnvironments.has(item.environmentId)) return;
      setMoveTarget(moveTargetFromSpaceItem(item));
      return;
    }
    if (
      actionId === "toggle-folder-ds" &&
      activeFolder &&
      canOperateActiveFolder &&
      item.kind === "artifact"
    ) {
      const nextDsId =
        activeFolder.defaultDesignSystemId === item.artifactId ? null : item.artifactId;
      void handleSetFolderDesignSystem(activeFolder, nextDsId);
      return;
    }
    if (actionId === "rename") {
      setRenameError(null);
      setRenameTarget(item);
      return;
    }
    if (actionId === "delete") {
      void handleMoveToTrash(item);
    }
  };

  const menuActionsForFolder = (): MenuAction[] => [
    {
      id: "edit",
      title: gt`Edit name and description`,
      image: "pencil",
    },
    {
      id: "move",
      title: gt`Move to folder…`,
      image: "folder",
    },
    {
      id: "delete",
      title: gt`Delete folder…`,
      image: "trash",
      attributes: { destructive: true },
    },
  ];

  const handleFolderMenuAction = (folder: MobileSpaceFolder, actionId: string) => {
    if (actionId === "edit") {
      openEditFolderSheet(folder);
      return;
    }
    if (actionId === "move") {
      openMoveFolderSheet(folder);
      return;
    }
    if (actionId === "delete") {
      confirmDeleteFolder(folder);
    }
  };

  const formatItemSubtitle = (item: SpaceItem, includeFolderPath: boolean): string => {
    const typeText = kindLabel(item.creationKind);
    const group = catalog.byRoot.get(spaceRootKey(item));
    const label =
      group?.projectId === null
        ? isHome || item.kind === "base"
          ? gt`Uncategorized`
          : item.threadId || item.projectId
            ? gt`From chat`
            : gt`Created here`
        : (group?.title ?? item.projectName ?? gt`Uncategorized`);
    const projectLabel = showDevice
      ? `${label} · ${deviceLabels.get(item.environmentId) ?? item.environmentId}`
      : label;
    if (includeFolderPath) {
      const folderKey = foldersCatalog.folderKeyByItemKey.get(item.key);
      const folder = folderKey ? foldersCatalog.foldersByKey.get(folderKey) : undefined;
      if (folder) {
        return `${projectLabel} / ${folder.name} · ${typeText}`;
      }
    }
    return `${projectLabel} · ${typeText}`;
  };

  const isSearching = searchQuery.trim().length > 0;
  const tableMessage = useMessages();
  const appTables = appDataCatalogState.items
    .map((item) =>
      item.appId === "x-reader" && item.visibleTables[0]
        ? { ...item, name: xTableLabel(item.visibleTables[0].name, tableMessage) }
        : item,
    )
    .filter(
      (item) =>
        !isSearching ||
        [item.name, item.datasetName, item.description, deviceLabels.get(item.environmentId)]
          .join(" ")
          .toLowerCase()
          .includes(searchQuery.trim().toLowerCase()),
    );
  const showItemFolderPath = isHome || isSearching;
  const isLoadingCatalogs =
    (baseCatalogState.isPending || artifactCatalogState.isPending) && allItems.length === 0;
  const isEmptyProject =
    isProjectRoot &&
    !isLoadingCatalogs &&
    !isSearching &&
    activeFilterCount === 0 &&
    childFolders.length === 0 &&
    visibleItems.length === 0;
  const isEmptyFolder =
    activeFolder !== null &&
    !isLoadingCatalogs &&
    !isSearching &&
    activeFilterCount === 0 &&
    childFolders.length === 0 &&
    visibleItems.length === 0;

  const creationsHeading = isHome
    ? gt`Recent creations`
    : activeFolder !== null
      ? gt`Items in this folder`
      : gt`Unfiled creations`;

  const searchPlaceholder = isHome
    ? gt`Search creations or Base tables`
    : activeFolder !== null
      ? gt`Search in "${{ folder: activeFolder.name }}"`
      : gt`Search in ${{ project: activeProjectTitle }}`;

  const filterActive =
    (isSidebar ? sidebarNonPinnedFilterCount : activeFilterCount) > 0 || filterSheetOpen;
  const filterIconBg = filterActive ? (isDark ? "#1f2e4f" : "#edf3ff") : "transparent";
  const filterIconColor = filterActive
    ? isDark
      ? "#a9c7ff"
      : "#1d4298"
    : colors["--color-foreground-muted"];

  const dsAmberBg = isDark ? "#3d2c12" : "#fef3d6";
  const dsAmberFg = isDark ? "#fcd34d" : "#865400";
  const dsAmberBorder = isDark ? "#6b4d1b" : "#edd093";

  const scrollBottomPadding = Math.max((workspace?.bottomClearance ?? 0) + 12, insets.bottom + 96);
  const toastBottom = Math.max((workspace?.bottomClearance ?? 0) - 4, insets.bottom + 92);

  return (
    <View className={isSidebar ? "flex-1 bg-drawer" : "flex-1 bg-screen"}>
      <ScreenScrollView
        className={isSidebar ? "bg-drawer" : "bg-screen"}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={isSidebar ? "gap-3.5 px-3 pt-1.5" : "gap-5 px-4 pt-2"}
        contentContainerStyle={{ paddingBottom: scrollBottomPadding }}
      >
        {/* Inline fallback drill-down header when not hosted inside native iOS/Android header (e.g. iPadOS 18-25 JS split sidebar) */}
        {!isHome && !nativeDrilldownHeader ? (
          <View className="flex-row items-center justify-between gap-2">
            <Pressable
              testID="space-inline-drilldown-back"
              accessibilityRole="button"
              accessibilityLabel={gt`Back to ${{ target: backLabel }}`}
              onPress={goBackLocation}
              className="-ml-1 min-h-[40px] flex-row items-center gap-1 rounded-lg px-1 active:opacity-70"
            >
              <SymbolView
                name="chevron.left"
                size={15}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
              <AppText
                numberOfLines={1}
                className="max-w-[200px] text-sm font-t3-medium text-foreground"
              >
                {backLabel}
              </AppText>
            </Pressable>

            {activeFolder && canOperateActiveFolder ? (
              <Menu
                actions={menuActionsForFolder()}
                onPressAction={({ nativeEvent }) =>
                  handleFolderMenuAction(activeFolder, nativeEvent.event)
                }
              >
                <Pressable
                  testID="space-inline-folder-menu"
                  accessibilityRole="button"
                  accessibilityLabel={gt`Folder actions`}
                  className="size-10 items-center justify-center rounded-lg active:opacity-65"
                >
                  <SymbolView
                    name="ellipsis"
                    size={16}
                    tintColorClassName="accent-foreground-muted"
                    type="monochrome"
                  />
                </Pressable>
              </Menu>
            ) : null}
          </View>
        ) : null}

        {/* Create Section: Clean 4-Column Quick Row on Space Home */}
        {isHome ? (
          <View className={isSidebar ? "gap-2" : "gap-2.5"}>
            {isSidebar ? null : (
              <View className="flex-row items-center justify-between">
                <AppText className="text-[13px] font-t3-medium text-foreground-muted">
                  {gt`Create`}
                </AppText>
                <Pressable
                  testID="space-create-all-9"
                  accessibilityRole="button"
                  accessibilityLabel={gt`All 9`}
                  hitSlop={6}
                  onPress={openCreate}
                  className="min-h-[32px] flex-row items-center gap-0.5 rounded-lg px-2 active:opacity-70"
                >
                  <AppText className="text-xs text-foreground-muted">{gt`All 9`}</AppText>
                  <SymbolView
                    name="chevron.right"
                    size={11}
                    tintColorClassName="accent-foreground-muted"
                  />
                </Pressable>
              </View>
            )}

            <View className={isSidebar ? "flex-row gap-2" : "flex-row gap-2.5"}>
              {SPACE_QUICK_CREATE_KINDS.map((kind) => {
                const label = kindLabel(kind);
                const isArtifact = kind !== "base";
                return (
                  <Pressable
                    key={kind}
                    testID={`space-quick-create-${kind}`}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityHint={
                      isArtifact && preferredRealProject
                        ? gt`Long press to start from chat`
                        : undefined
                    }
                    onPress={() => handleSelectCreateKind(kind)}
                    onLongPress={
                      isArtifact && preferredRealProject
                        ? () => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
                              () => undefined,
                            );
                            startArtifactFromChat(kind, preferredRealProject);
                          }
                        : undefined
                    }
                    className={
                      isSidebar
                        ? "flex-1 items-center gap-1 active:opacity-75"
                        : "flex-1 items-center gap-1.5 active:opacity-75"
                    }
                  >
                    <SpaceCreationTileArtwork
                      kind={kind}
                      isDark={isDark}
                      iconSize={isSidebar ? 22 : 27}
                      radius={isSidebar ? 11 : 13}
                    />
                    <AppText
                      numberOfLines={1}
                      className={
                        isSidebar
                          ? "text-[11px] font-t3-medium text-foreground"
                          : "text-xs font-t3-medium text-foreground"
                      }
                    >
                      {label}
                    </AppText>
                  </Pressable>
                );
              })}

              <Pressable
                testID="space-quick-create-more"
                accessibilityRole="button"
                accessibilityLabel={gt`More`}
                onPress={openCreate}
                className={
                  isSidebar
                    ? "flex-1 items-center gap-1 active:opacity-75"
                    : "flex-1 items-center gap-1.5 active:opacity-75"
                }
              >
                <SpaceMoreTileArtwork isDark={isDark} radius={isSidebar ? 11 : 13} />
                <AppText
                  numberOfLines={1}
                  className={
                    isSidebar
                      ? "text-[11px] font-t3-medium text-foreground-muted"
                      : "text-xs font-t3-medium text-foreground-muted"
                  }
                >
                  {gt`More`}
                </AppText>
              </Pressable>
            </View>
          </View>
        ) : null}

        {isHome && catalog.populated.length > 0 ? (
          <SpaceProjectShelf projects={catalog} onOpen={(project) => openProject(project, null)} />
        ) : null}

        {isHome && appTables.length > 0 ? (
          <View className="gap-2">
            <View className="flex-row items-center gap-1.5">
              <AppText className="text-[13px] font-t3-medium text-foreground-muted">
                {gt`App datasets`}
              </AppText>
              <AppText className="text-xs text-foreground-muted">{appTables.length}</AppText>
            </View>
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {appTables.map((dataset, index) => {
                const envLabel =
                  connectedEnvIds.length > 1 ? deviceLabels.get(dataset.environmentId) : undefined;
                const rowSummary = gt`${plural(
                  { count: dataset.visibleRowCount },
                  {
                    one: part`${{ count: dataset.visibleRowCount }} row`,
                    other: part`${{ count: dataset.visibleRowCount }} rows`,
                  },
                )}`;
                return (
                  <Pressable
                    key={dataset.key}
                    testID={`space-app-data-${dataset.dataId}`}
                    accessibilityRole="button"
                    accessibilityLabel={dataset.name}
                    onPress={() =>
                      navigation.navigate("BottegaAppData", {
                        environmentId: dataset.environmentId,
                        dataId: dataset.dataId,
                        tableId: dataset.tableId,
                        title: dataset.name,
                      })
                    }
                    className={
                      index > 0
                        ? "min-h-[54px] flex-row items-center gap-3 border-t border-border px-3.5 py-2.5 active:bg-subtle"
                        : "min-h-[54px] flex-row items-center gap-3 px-3.5 py-2.5 active:bg-subtle"
                    }
                  >
                    <View className="size-8 shrink-0 items-center justify-center rounded-lg bg-subtle">
                      <SymbolView
                        name="internaldrive"
                        size={15}
                        tintColorClassName="accent-icon"
                        type="monochrome"
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <AppText numberOfLines={1} className="text-sm font-t3-medium text-foreground">
                        {dataset.name}
                      </AppText>
                      <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                        {[dataset.datasetName, rowSummary, envLabel].filter(Boolean).join(" · ")}
                      </AppText>
                    </View>
                    <SymbolView
                      name="chevron.right"
                      size={12}
                      tintColorClassName="accent-foreground-muted"
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {isProjectRoot && currentProject ? (
          <SpaceProjectHeader
            project={currentProject}
            labels={deviceLabels}
            device={currentDevice}
            onDeviceChange={(device) => openProject(currentProject, device)}
          />
        ) : null}

        {/* User Subfolder Hero + Optional Folder Default Design System Pill */}
        {activeFolder ? (
          <View className="gap-2.5">
            <View className="gap-0.5">
              <AppText
                numberOfLines={2}
                className={
                  isSidebar
                    ? "text-base font-t3-semibold text-foreground"
                    : "text-xl font-t3-semibold text-foreground"
                }
              >
                {activeFolder.name}
              </AppText>
              {activeFolder.description ? (
                <AppText className="text-[13px] text-foreground-muted">
                  {activeFolder.description}
                </AppText>
              ) : null}
            </View>

            {canOperateActiveFolder ? (
              <Pressable
                testID="space-folder-ds-pill"
                accessibilityRole="button"
                accessibilityLabel={
                  resolvedFolderDs
                    ? resolvedFolderDs.source === "folder"
                      ? gt`Default for new designs: ${{ name: resolvedFolderDs.designSystem.title }}`
                      : gt`From "${{ parent: resolvedFolderDs.sourceFolder.name }}": ${{ name: resolvedFolderDs.designSystem.title }}`
                    : gt`Set folder design system`
                }
                onPress={() => setFolderDsSheetOpen(true)}
                style={{
                  minHeight: 42,
                  borderRadius: 11,
                  paddingHorizontal: 12,
                  borderWidth: 1,
                  borderStyle: resolvedFolderDs?.source === "inherited" ? "dashed" : "solid",
                  borderColor:
                    resolvedFolderDs?.source === "folder"
                      ? dsAmberBorder
                      : colors["--color-border"],
                  backgroundColor:
                    resolvedFolderDs?.source === "folder"
                      ? dsAmberBg
                      : resolvedFolderDs?.source === "inherited"
                        ? colors["--color-subtle"]
                        : colors["--color-card"],
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
                className="active:opacity-75"
              >
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <SymbolView
                    name="paintpalette"
                    size={15}
                    tintColor={
                      resolvedFolderDs?.source === "folder"
                        ? dsAmberFg
                        : colors["--color-foreground-muted"]
                    }
                    type="monochrome"
                  />
                  <AppText
                    numberOfLines={1}
                    style={resolvedFolderDs?.source === "folder" ? { color: dsAmberFg } : undefined}
                    className={
                      resolvedFolderDs?.source === "folder"
                        ? "shrink text-[13px] font-t3-semibold"
                        : resolvedFolderDs?.source === "inherited"
                          ? "shrink text-[13px] font-t3-medium text-foreground"
                          : "shrink text-[13px] font-t3-medium text-foreground-muted"
                    }
                  >
                    {resolvedFolderDs === null
                      ? gt`Set folder design system`
                      : resolvedFolderDs.source === "folder"
                        ? gt`Default for new designs: ${{ name: resolvedFolderDs.designSystem.title }}`
                        : gt`From "${{ parent: resolvedFolderDs.sourceFolder.name }}": ${{ name: resolvedFolderDs.designSystem.title }}`}
                  </AppText>
                </View>
                <SymbolView
                  name="chevron.down"
                  size={12}
                  tintColor={
                    resolvedFolderDs?.source === "folder"
                      ? dsAmberFg
                      : colors["--color-foreground-muted"]
                  }
                  type="monochrome"
                />
              </Pressable>
            ) : resolvedFolderDs !== null ? (
              <View
                testID="space-folder-ds-pill"
                style={{
                  minHeight: 42,
                  borderRadius: 11,
                  paddingHorizontal: 12,
                  borderWidth: 1,
                  borderStyle: resolvedFolderDs.source === "inherited" ? "dashed" : "solid",
                  borderColor:
                    resolvedFolderDs.source === "folder" ? dsAmberBorder : colors["--color-border"],
                  backgroundColor:
                    resolvedFolderDs.source === "folder" ? dsAmberBg : colors["--color-subtle"],
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <SymbolView
                  name="paintpalette"
                  size={15}
                  tintColor={
                    resolvedFolderDs.source === "folder"
                      ? dsAmberFg
                      : colors["--color-foreground-muted"]
                  }
                  type="monochrome"
                />
                <AppText
                  numberOfLines={1}
                  style={resolvedFolderDs.source === "folder" ? { color: dsAmberFg } : undefined}
                  className={
                    resolvedFolderDs.source === "folder"
                      ? "shrink text-[13px] font-t3-semibold"
                      : "shrink text-[13px] font-t3-medium text-foreground"
                  }
                >
                  {resolvedFolderDs.source === "folder"
                    ? gt`Default for new designs: ${{ name: resolvedFolderDs.designSystem.title }}`
                    : gt`From "${{ parent: resolvedFolderDs.sourceFolder.name }}": ${{ name: resolvedFolderDs.designSystem.title }}`}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Child Folders / Subfolders Section (inside Project or Subfolder) */}
        {!isHome && childFolders.length > 0 ? (
          <View className="gap-2">
            <View className="flex-row items-center gap-1.5">
              <AppText className="text-[13px] font-t3-medium text-foreground-muted">
                {activeFolder ? gt`Subfolders` : gt`Folders`}
              </AppText>
              <AppText className="text-xs text-foreground-muted">{childFolders.length}</AppText>
            </View>

            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {childFolders.map((folder, index) => {
                const counts = countFolderContents({
                  folder,
                  folders: foldersCatalog.folders,
                  items: allItems,
                  folderKeyByItemKey: foldersCatalog.folderKeyByItemKey,
                });
                const canOperateFolder =
                  operableEnvironments.has(folder.environmentId) &&
                  !isProjectLockedByMove(folder.environmentId, folder.projectId);
                const directDs = folder.defaultDesignSystemId
                  ? allItems.find(
                      (entry): entry is Extract<SpaceItem, { readonly kind: "artifact" }> =>
                        entry.kind === "artifact" &&
                        entry.environmentId === folder.environmentId &&
                        entry.artifactId === folder.defaultDesignSystemId,
                    )
                  : undefined;
                const countText =
                  counts.recursiveItemCount === 1
                    ? gt`1 item`
                    : counts.recursiveItemCount > 1
                      ? gt`${{ count: counts.recursiveItemCount }} items`
                      : gt`No items`;
                const subtitle = directDs
                  ? `${gt`Default for new designs: ${{ name: directDs.title }}`} · ${countText}`
                  : folder.description
                    ? `${folder.description} · ${countText}`
                    : countText;

                return (
                  <View
                    key={folder.key}
                    className={
                      index > 0
                        ? "min-h-[56px] flex-row items-center border-t border-border py-2 pr-1 pl-3"
                        : "min-h-[56px] flex-row items-center py-2 pr-1 pl-3"
                    }
                  >
                    <Pressable
                      testID={`space-folder-row-${folder.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={folder.name}
                      onPress={() => enterFolder(folder)}
                      className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-75"
                    >
                      <View
                        style={{
                          width: isSidebar ? 28 : 32,
                          height: isSidebar ? 28 : 32,
                          borderRadius: 8,
                          backgroundColor: directDs ? dsAmberBg : colors["--color-subtle"],
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <SymbolView
                          name="folder"
                          size={isSidebar ? 15 : 17}
                          tintColor={directDs ? dsAmberFg : colors["--color-foreground"]}
                          type="monochrome"
                        />
                      </View>

                      <View className="min-w-0 flex-1 gap-0.5">
                        <AppText
                          numberOfLines={1}
                          className={
                            isSidebar
                              ? "text-[13px] font-t3-semibold text-foreground"
                              : "text-sm font-t3-semibold text-foreground"
                          }
                        >
                          {folder.name}
                        </AppText>
                        <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                          {showDevice
                            ? `${deviceLabels.get(folder.environmentId) ?? folder.environmentId} · `
                            : null}
                          {subtitle}
                        </AppText>
                      </View>
                    </Pressable>

                    {canOperateFolder ? (
                      <Menu
                        actions={menuActionsForFolder()}
                        onPressAction={({ nativeEvent }) =>
                          handleFolderMenuAction(folder, nativeEvent.event)
                        }
                      >
                        <Pressable
                          testID={`space-folder-menu-${folder.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={gt`Folder actions`}
                          className={
                            isSidebar
                              ? "size-9 items-center justify-center rounded-lg active:opacity-65"
                              : "size-11 items-center justify-center rounded-xl active:opacity-65"
                          }
                        >
                          <SymbolView
                            name="ellipsis"
                            size={isSidebar ? 15 : 17}
                            tintColorClassName="accent-foreground-muted"
                            type="monochrome"
                          />
                        </Pressable>
                      </Menu>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Empty Project or Empty Folder State */}
        {isEmptyProject || isEmptyFolder ? (
          <View className="items-center gap-2.5 rounded-2xl border border-dashed border-border bg-subtle px-5 py-9">
            <View className="size-11 items-center justify-center rounded-xl border border-dashed border-border bg-surface">
              <SymbolView
                name="folder"
                size={20}
                tintColorClassName="accent-foreground-muted"
                type="monochrome"
              />
            </View>
            <AppText className="text-center text-[15px] font-t3-semibold text-foreground">
              {isEmptyProject && currentProject?.projectId === null
                ? gt`No creations yet`
                : isEmptyProject
                  ? gt`No creations in this project yet`
                  : gt`This folder is empty`}
            </AppText>
            {isEmptyProject && currentProject?.projectId === null ? null : (
              <AppText className="max-w-[300px] text-center text-xs text-foreground-muted">
                {isEmptyProject
                  ? gt`Create subfolders, designs, decks, or Base tables directly inside this project.`
                  : gt`Create new items here, or use "••• → Move to folder…" on any item inside this project.`}
              </AppText>
            )}
            <View className="mt-1 flex-row flex-wrap items-center justify-center gap-2">
              {!isCurrentLocationLocked ? (
                <Pressable
                  testID="space-empty-create"
                  accessibilityRole="button"
                  onPress={openCreate}
                  style={{
                    minHeight: 38,
                    paddingHorizontal: 14,
                    borderRadius: 10,
                    backgroundColor: isDark ? "#fafafa" : "#171717",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                  }}
                  className="active:opacity-80"
                >
                  <SymbolView
                    name="plus"
                    size={13}
                    tintColor={isDark ? "#111113" : "#fafafa"}
                    type="monochrome"
                  />
                  <AppText
                    style={{ color: isDark ? "#111113" : "#fafafa" }}
                    className="text-[13px] font-t3-semibold"
                  >
                    {gt`Create`}
                  </AppText>
                </Pressable>
              ) : null}

              {canCreateFolderHere ? (
                <Pressable
                  testID="space-empty-new-folder"
                  accessibilityRole="button"
                  onPress={() => chooseDestination(openNewFolderSheet)}
                  className="min-h-[38px] flex-row items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3.5 active:opacity-75"
                >
                  <SymbolView
                    name="folder.badge.plus"
                    size={14}
                    tintColorClassName="accent-foreground"
                    type="monochrome"
                  />
                  <AppText className="text-[13px] font-t3-medium text-foreground">
                    {gt`New folder`}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : (
          /* Recent Creations / Unfiled Creations / Items in Folder Row & Controls */
          <View className="gap-2.5">
            {isSidebar ? (
              <View className="gap-2">
                <View className="flex-row items-center justify-between gap-2">
                  {/* Inline All / Pinned Segmented Switch */}
                  <View className="flex-row items-center rounded-[10px] bg-subtle p-0.5">
                    <Pressable
                      testID="space-sidebar-scope-all"
                      accessibilityRole="tab"
                      accessibilityState={{ selected: !filter.pinnedOnly }}
                      onPress={() => setFilter((current) => ({ ...current, pinnedOnly: false }))}
                      className={
                        !filter.pinnedOnly
                          ? "min-h-[30px] flex-row items-center gap-1 rounded-[8px] bg-surface px-2.5"
                          : "min-h-[30px] flex-row items-center gap-1 rounded-[8px] px-2.5 active:opacity-70"
                      }
                    >
                      <AppText
                        className={
                          !filter.pinnedOnly
                            ? "text-xs font-t3-semibold text-foreground"
                            : "text-xs font-t3-medium text-foreground-muted"
                        }
                      >
                        {gt`All`}
                      </AppText>
                      <AppText className="text-[11px] text-foreground-muted">
                        {sidebarAllCount}
                      </AppText>
                    </Pressable>
                    <Pressable
                      testID="space-sidebar-scope-pinned"
                      accessibilityRole="tab"
                      accessibilityState={{ selected: filter.pinnedOnly }}
                      onPress={() => setFilter((current) => ({ ...current, pinnedOnly: true }))}
                      className={
                        filter.pinnedOnly
                          ? "min-h-[30px] flex-row items-center gap-1 rounded-[8px] bg-surface px-2.5"
                          : "min-h-[30px] flex-row items-center gap-1 rounded-[8px] px-2.5 active:opacity-70"
                      }
                    >
                      <AppText
                        className={
                          filter.pinnedOnly
                            ? "text-xs font-t3-semibold text-foreground"
                            : "text-xs font-t3-medium text-foreground-muted"
                        }
                      >
                        {gt`Pinned`}
                      </AppText>
                      <AppText className="text-[11px] text-foreground-muted">
                        {sidebarPinnedCount}
                      </AppText>
                    </Pressable>
                  </View>

                  <View className="-mr-1 flex-row items-center">
                    <Pressable
                      testID="space-search-toggle"
                      accessibilityRole="button"
                      accessibilityLabel={gt`Search`}
                      accessibilityState={{ selected: searchOpen }}
                      onPress={() => {
                        workspace?.dispatch(
                          searchOpen
                            ? { type: "cancel", tab: "space" }
                            : { type: "search", tab: "space" },
                        );
                      }}
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: searchOpen
                          ? isDark
                            ? "#1f2e4f"
                            : "#edf3ff"
                          : "transparent",
                      }}
                      className="active:opacity-70"
                    >
                      <SymbolView
                        name="magnifyingglass"
                        size={16}
                        tintColor={
                          searchOpen
                            ? isDark
                              ? "#a9c7ff"
                              : "#1d4298"
                            : colors["--color-foreground-muted"]
                        }
                        type="monochrome"
                      />
                    </Pressable>

                    <Pressable
                      testID="space-filter-toggle"
                      accessibilityRole="button"
                      accessibilityLabel={gt`Sort & filter`}
                      accessibilityState={{ selected: filterActive }}
                      onPress={() => setFilterSheetOpen(true)}
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: filterIconBg,
                      }}
                      className="active:opacity-70"
                    >
                      <SymbolView
                        name="line.3.horizontal.decrease"
                        size={16}
                        tintColor={filterIconColor}
                        type="monochrome"
                      />
                    </Pressable>
                  </View>
                </View>

                {activeFilterSummary ? (
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Pressable
                      testID="space-active-filter-clear"
                      accessibilityRole="button"
                      onPress={() => setFilter(clearSpaceFilters(filter))}
                      style={{
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: "#345fbc",
                        backgroundColor: isDark ? "#1f2e4f" : "#edf3ff",
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <AppText
                        numberOfLines={1}
                        style={{ color: isDark ? "#a9c7ff" : "#1d4298" }}
                        className="text-[11px] font-t3-medium"
                      >
                        {activeFilterSummary} ×
                      </AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : (
              <View className="flex-row items-center justify-between gap-2">
                <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
                  <AppText className="text-[13px] font-t3-medium text-foreground-muted">
                    {creationsHeading}
                  </AppText>
                  <AppText className="text-xs text-foreground-muted">{visibleItems.length}</AppText>
                  {activeFilterSummary ? (
                    <Pressable
                      testID="space-active-filter-clear"
                      accessibilityRole="button"
                      onPress={() => setFilter(clearSpaceFilters(filter))}
                      style={{
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: "#345fbc",
                        backgroundColor: isDark ? "#1f2e4f" : "#edf3ff",
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <AppText
                        numberOfLines={1}
                        style={{ color: isDark ? "#a9c7ff" : "#1d4298" }}
                        className="text-[11px] font-t3-medium"
                      >
                        {activeFilterSummary}
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>

                {/* 3 Borderless 44x44 Icon Controls */}
                <View className="-mr-2.5 flex-row items-center">
                  <Pressable
                    testID="space-search-toggle"
                    accessibilityRole="button"
                    accessibilityLabel={gt`Search`}
                    accessibilityState={{ selected: searchOpen }}
                    onPress={() => {
                      workspace?.dispatch(
                        searchOpen
                          ? { type: "cancel", tab: "space" }
                          : { type: "search", tab: "space" },
                      );
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: searchOpen
                        ? isDark
                          ? "#1f2e4f"
                          : "#edf3ff"
                        : "transparent",
                    }}
                    className="active:opacity-70"
                  >
                    <SymbolView
                      name="magnifyingglass"
                      size={17}
                      tintColor={
                        searchOpen
                          ? isDark
                            ? "#a9c7ff"
                            : "#1d4298"
                          : colors["--color-foreground-muted"]
                      }
                      type="monochrome"
                    />
                  </Pressable>

                  <Pressable
                    testID="space-filter-toggle"
                    accessibilityRole="button"
                    accessibilityLabel={gt`Sort & filter`}
                    accessibilityState={{ selected: filterActive }}
                    onPress={() => setFilterSheetOpen(true)}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: filterIconBg,
                    }}
                    className="active:opacity-70"
                  >
                    <SymbolView
                      name="line.3.horizontal.decrease"
                      size={17}
                      tintColor={filterIconColor}
                      type="monochrome"
                    />
                  </Pressable>

                  <Pressable
                    testID="space-view-toggle"
                    accessibilityRole="button"
                    accessibilityLabel={
                      viewMode === "grid" ? gt`Switch to list view` : gt`Switch to card view`
                    }
                    onPress={() => setViewMode((current) => (current === "grid" ? "list" : "grid"))}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                    className="active:opacity-70"
                  >
                    <ViewModeGlyph mode={viewMode} color={colors["--color-foreground-muted"]} />
                  </Pressable>
                </View>
              </View>
            )}

            {searchOpen ? (
              <View className="gap-2">
                <SearchField
                  inputRef={searchInputRef}
                  accessibilityLabel={gt`Search creations`}
                  clearAccessibilityLabel={gt`Clear search`}
                  placeholder={searchPlaceholder}
                  value={searchQuery}
                  onChangeText={(query) =>
                    workspace?.dispatch({ type: "query", tab: "space", query })
                  }
                  autoFocus
                />

                {activeFolder ? (
                  <View className="flex-row items-center">
                    <Pressable
                      testID="space-search-scope-toggle"
                      accessibilityRole="button"
                      accessibilityState={{ selected: searchWholeProject }}
                      onPress={() => setSearchWholeProject((current) => !current)}
                      style={{
                        minHeight: 32,
                        paddingHorizontal: 11,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: searchWholeProject ? "#345fbc" : colors["--color-border"],
                        backgroundColor: searchWholeProject
                          ? isDark
                            ? "#1f2e4f"
                            : "#edf3ff"
                          : colors["--color-subtle"],
                        justifyContent: "center",
                      }}
                      className="active:opacity-75"
                    >
                      <AppText
                        style={
                          searchWholeProject ? { color: isDark ? "#a9c7ff" : "#1d4298" } : undefined
                        }
                        className={
                          searchWholeProject
                            ? "text-xs font-t3-semibold"
                            : "text-xs font-t3-medium text-foreground-muted"
                        }
                      >
                        {searchWholeProject
                          ? gt`Only this folder`
                          : gt`Search ${{ project: activeProjectTitle }}`}
                      </AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : null}

            {isLoadingCatalogs ? (
              <View className="items-center justify-center py-10">
                <AppActivityIndicator />
              </View>
            ) : visibleItems.length === 0 ? (
              <View className="items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-8">
                <AppText className="text-sm font-t3-medium text-foreground">
                  {isSearching || activeFilterCount > 0
                    ? gt`No matching creations`
                    : isHome
                      ? gt`No creations yet`
                      : isProjectRoot
                        ? gt`No unfiled creations`
                        : gt`No items`}
                </AppText>
                {isSearching || activeFilterCount > 0 ? (
                  <Pressable
                    testID="space-empty-clear-filters"
                    accessibilityRole="button"
                    onPress={() => {
                      setFilter(DEFAULT_SPACE_FILTER_STATE);
                      workspace?.dispatch({ type: "query", tab: "space", query: "" });
                    }}
                    className="min-h-[36px] justify-center rounded-lg px-3 active:opacity-70"
                  >
                    <AppText className="text-[13px] font-t3-medium text-primary-text">
                      {gt`Clear filters`}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            ) : isSidebar ? (
              <View className="gap-1">
                {visibleItems.map((item) => {
                  const palette = spaceTilePalette(item.creationKind, isDark);
                  const subtitle = formatItemSubtitle(item, showItemFolderPath);
                  const selected = activeSplitItem?.key === item.key;
                  const isFolderDefaultDs =
                    activeFolder !== null &&
                    item.kind === "artifact" &&
                    item.artifactType === "design-system" &&
                    activeFolder.defaultDesignSystemId === item.artifactId;
                  return (
                    <View
                      key={item.key}
                      className={
                        selected
                          ? "min-h-[58px] flex-row items-center rounded-xl bg-thread-selected py-1.5 pr-0.5 pl-2"
                          : "min-h-[58px] flex-row items-center rounded-xl py-1.5 pr-0.5 pl-2"
                      }
                    >
                      <Pressable
                        testID={`space-split-item-${item.key}`}
                        accessibilityRole="button"
                        accessibilityLabel={item.title}
                        accessibilityState={{ selected }}
                        onPress={() => openItem(item)}
                        className="min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-75"
                      >
                        <View
                          style={{
                            width: 48,
                            height: 34,
                            borderRadius: 8,
                            backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "#ffffff",
                            borderWidth: 1,
                            borderColor: isDark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.07)",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <View
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 6,
                              backgroundColor: palette.wash,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <SpaceCreationIcon
                              kind={item.creationKind}
                              size={13}
                              color={palette.ink}
                            />
                          </View>
                        </View>

                        <View className="min-w-0 flex-1 gap-0.5">
                          <View className="flex-row items-center gap-1">
                            <AppText
                              numberOfLines={1}
                              className="shrink text-[13px] font-t3-semibold text-foreground"
                            >
                              {item.title}
                            </AppText>
                            {isFolderDefaultDs ? (
                              <SymbolView
                                name="paintpalette"
                                size={11}
                                tintColor={dsAmberFg}
                                type="monochrome"
                              />
                            ) : null}
                            {item.pinned ? (
                              <SymbolView
                                name="pin"
                                size={11}
                                tintColorClassName="accent-foreground-muted"
                              />
                            ) : null}
                          </View>
                          <AppText numberOfLines={1} className="text-[11px] text-foreground-muted">
                            {subtitle}
                          </AppText>
                        </View>
                      </Pressable>

                      {menuActionsForItem(item).length > 0 ? (
                        <Menu
                          actions={menuActionsForItem(item)}
                          onPressAction={({ nativeEvent }) =>
                            handleItemMenuAction(item, nativeEvent.event)
                          }
                        >
                          <Pressable
                            testID={`space-item-menu-${item.key}`}
                            accessibilityRole="button"
                            accessibilityLabel={gt`More actions`}
                            hitSlop={4}
                            className="size-9 items-center justify-center rounded-lg active:opacity-65"
                          >
                            <SymbolView
                              name="ellipsis"
                              size={15}
                              tintColorClassName="accent-foreground-muted"
                              type="monochrome"
                            />
                          </Pressable>
                        </Menu>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : viewMode === "grid" ? (
              <View className="gap-3">
                {visibleItems.map((item) => {
                  const palette = spaceTilePalette(item.creationKind, isDark);
                  const metaText = formatItemSubtitle(item, showItemFolderPath);
                  const isFolderDefaultDs =
                    activeFolder !== null &&
                    item.kind === "artifact" &&
                    item.artifactType === "design-system" &&
                    activeFolder.defaultDesignSystemId === item.artifactId;

                  return (
                    <View
                      key={item.key}
                      className="overflow-hidden rounded-xl border border-border bg-surface"
                    >
                      <Pressable
                        testID={`space-item-card-${item.key}`}
                        accessibilityRole="button"
                        accessibilityLabel={item.title}
                        onPress={() => openItem(item)}
                        className="relative active:opacity-85"
                      >
                        <SpaceCardThumbnail
                          item={item}
                          isDark={isDark}
                          mutedIconColor={colors["--color-foreground-muted"]}
                        />
                        {isFolderDefaultDs ? (
                          <View
                            style={{
                              position: "absolute",
                              top: 8,
                              right: 8,
                              borderRadius: 999,
                              borderWidth: 1,
                              borderColor: dsAmberBorder,
                              backgroundColor: dsAmberBg,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                            }}
                          >
                            <AppText
                              style={{ color: dsAmberFg }}
                              className="text-[11px] font-t3-semibold"
                            >
                              {gt`Folder default`}
                            </AppText>
                          </View>
                        ) : null}
                      </Pressable>

                      {/* Footer row with item info + 44x44 context menu */}
                      <View className="min-h-[52px] flex-row items-center gap-2.5 py-2 pr-1 pl-3">
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={item.title}
                          onPress={() => openItem(item)}
                          className="min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-75"
                        >
                          <View
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 7,
                              backgroundColor: palette.wash,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <SpaceCreationIcon
                              kind={item.creationKind}
                              size={15}
                              color={palette.ink}
                            />
                          </View>
                          <View className="min-w-0 flex-1 gap-0.5">
                            <View className="flex-row items-center gap-1.5">
                              <AppText
                                numberOfLines={1}
                                className="shrink text-sm font-t3-medium text-foreground"
                              >
                                {item.title}
                              </AppText>
                              {item.pinned ? (
                                <SymbolView
                                  name="pin"
                                  size={12}
                                  tintColorClassName="accent-foreground-muted"
                                />
                              ) : null}
                            </View>
                            <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                              {metaText}
                            </AppText>
                          </View>
                        </Pressable>

                        {menuActionsForItem(item).length > 0 ? (
                          <Menu
                            actions={menuActionsForItem(item)}
                            onPressAction={({ nativeEvent }) =>
                              handleItemMenuAction(item, nativeEvent.event)
                            }
                          >
                            <Pressable
                              testID={`space-item-menu-${item.key}`}
                              accessibilityRole="button"
                              accessibilityLabel={gt`More actions`}
                              className="size-11 items-center justify-center rounded-xl active:opacity-65"
                            >
                              <SymbolView
                                name="ellipsis"
                                size={17}
                                tintColorClassName="accent-foreground-muted"
                                type="monochrome"
                              />
                            </Pressable>
                          </Menu>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View className="overflow-hidden rounded-2xl border border-border bg-surface">
                {visibleItems.map((item, index) => {
                  const palette = spaceTilePalette(item.creationKind, isDark);
                  const metaText = formatItemSubtitle(item, showItemFolderPath);
                  const isFolderDefaultDs =
                    activeFolder !== null &&
                    item.kind === "artifact" &&
                    item.artifactType === "design-system" &&
                    activeFolder.defaultDesignSystemId === item.artifactId;
                  return (
                    <View
                      key={item.key}
                      className={
                        index > 0
                          ? "min-h-[58px] flex-row items-center border-t border-border py-2 pr-1 pl-3"
                          : "min-h-[58px] flex-row items-center py-2 pr-1 pl-3"
                      }
                    >
                      <Pressable
                        testID={`space-item-row-${item.key}`}
                        accessibilityRole="button"
                        accessibilityLabel={item.title}
                        onPress={() => openItem(item)}
                        className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-75"
                      >
                        <View
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            backgroundColor: palette.wash,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <SpaceCreationIcon
                            kind={item.creationKind}
                            size={17}
                            color={palette.ink}
                          />
                        </View>
                        <View className="min-w-0 flex-1 gap-0.5">
                          <View className="flex-row items-center gap-1.5">
                            <AppText
                              numberOfLines={1}
                              className="shrink text-sm font-t3-semibold text-foreground"
                            >
                              {item.title}
                            </AppText>
                            {isFolderDefaultDs ? (
                              <View
                                style={{
                                  borderRadius: 999,
                                  borderWidth: 1,
                                  borderColor: dsAmberBorder,
                                  backgroundColor: dsAmberBg,
                                  paddingHorizontal: 6,
                                  paddingVertical: 1,
                                }}
                              >
                                <AppText
                                  style={{ color: dsAmberFg }}
                                  className="text-[10px] font-t3-semibold"
                                >
                                  {gt`Folder default`}
                                </AppText>
                              </View>
                            ) : null}
                            {item.pinned ? (
                              <SymbolView
                                name="pin"
                                size={12}
                                tintColorClassName="accent-foreground-muted"
                              />
                            ) : null}
                          </View>
                          <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                            {metaText}
                          </AppText>
                        </View>
                      </Pressable>

                      {menuActionsForItem(item).length > 0 ? (
                        <Menu
                          actions={menuActionsForItem(item)}
                          onPressAction={({ nativeEvent }) =>
                            handleItemMenuAction(item, nativeEvent.event)
                          }
                        >
                          <Pressable
                            testID={`space-item-menu-${item.key}`}
                            accessibilityRole="button"
                            accessibilityLabel={gt`More actions`}
                            className="size-11 items-center justify-center rounded-xl active:opacity-65"
                          >
                            <SymbolView
                              name="ellipsis"
                              size={17}
                              tintColorClassName="accent-foreground-muted"
                              type="monochrome"
                            />
                          </Pressable>
                        </Menu>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </ScreenScrollView>

      {/* Trash Undo Toast (or transient folder status toast) */}
      {pendingTrash &&
      !isProjectLockedByMove(
        pendingTrash.item.environmentId,
        pendingTrash.item.projectId ?? null,
      ) ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-4 z-20"
          style={{ bottom: toastBottom }}
        >
          <Toast
            key={pendingTrash.id}
            message={gt`Moved "${{ title: pendingTrash.item.title }}" to trash`}
            singleLine
            dismissMode="swipe"
            onDismiss={dismissTrashToast}
            action={{
              label: gt`Undo`,
              onPress: () => {
                void handleUndoTrash();
              },
            }}
          />
        </View>
      ) : statusNotice ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-4 z-20"
          style={{ bottom: toastBottom }}
        >
          <Toast
            key={statusNotice.id}
            message={statusNotice.message}
            dismissMode="swipe"
            onDismiss={dismissStatusToast}
          />
        </View>
      ) : null}

      {/* Full 3x3 Create Bottom Sheet with top New folder row and read-only installed templates */}
      <SpaceCreateSheet
        open={createSheetOpen && canUseDestination}
        folderDestinationLabel={destinationLabelForCreate}
        installedTemplates={createInstalledTemplates}
        templatesHostLabel={createTemplateHostLabel}
        templatesLoading={createTemplatesLoading}
        onClose={() => setCreateSheetOpen(false)}
        onCreateFolder={canCreateFolderHere ? openNewFolderSheet : undefined}
        onSelectKind={handleSelectCreateKind}
        onSelectTemplate={
          createTemplateEnvironmentId
            ? (template) =>
                setUseTemplateTarget({
                  template,
                  environmentId: createTemplateEnvironmentId,
                })
            : undefined
        }
        canCreateBase={canCreateBase}
        onStartArtifactFromChat={
          preferredRealProject
            ? (kind) => startArtifactFromChat(kind, preferredRealProject)
            : undefined
        }
      />

      {/* Mobile F2-D Use Installed Template Sheet */}
      <SpaceUseTemplateSheet
        key={
          useTemplateTarget
            ? `use-template-${useTemplateTarget.environmentId}-${useTemplateTarget.template.id}-${useTemplateTarget.template.digest}`
            : "use-template-closed"
        }
        open={useTemplateTarget !== null}
        initialTemplate={useTemplateTarget?.template ?? null}
        initialEnvironmentId={useTemplateTarget?.environmentId ?? null}
        initialProjectKey={preferredRealProject?.key ?? null}
        projects={writableProjectOptions}
        deviceLabels={deviceLabels}
        operableEnvironmentIds={operableEnvironments}
        onClose={() => setUseTemplateTarget(null)}
        onOpenThread={({ environmentId, threadId }) => {
          openGuardRef.current.invalidate();
          navigation.dispatch(
            StackActions.push("Thread", {
              environmentId,
              threadId,
            }),
          );
        }}
      />

      {/* Create / Edit Folder Sheet */}
      <SpaceFolderFormSheet
        key={
          folderFormState
            ? folderFormState.mode === "edit"
              ? `folder-edit-${folderFormState.folder.key}`
              : `folder-create-${locationKey}`
            : "folder-closed"
        }
        open={
          folderFormState !== null &&
          (folderFormState.mode === "create"
            ? canCreateFolderHere && canUseDestination
            : !isProjectLockedByMove(
                folderFormState.folder.environmentId,
                folderFormState.folder.projectId,
              ))
        }
        mode={folderFormState?.mode ?? "create"}
        editingFolder={folderFormState?.mode === "edit" ? folderFormState.folder : null}
        fromHome={isHome}
        destinationLabel={
          folderFormState?.mode === "edit"
            ? projectLabelForFolder(folderFormState.folder)
            : destinationLabelForCreate
        }
        projects={folderFormState?.mode === "edit" ? projectOptions : creationProjects}
        initialProjectKey={creationProjectKey}
        defaultPersonalEnvironmentId={
          folderFormState?.mode === "edit" ? defaultPersonalEnvironmentId : personalDestination
        }
        submitting={savingFolder}
        error={folderFormError}
        onClose={() => setFolderFormState(null)}
        onSubmit={(input) => {
          void handleFolderFormSubmit(input);
        }}
      />

      {/* Create Design / Slides Sheet with optional Design System selection */}
      <SpaceCreateArtifactSheet
        key={createArtifactKind ? `create-artifact-${createArtifactKind}-${locationKey}` : "closed"}
        open={createArtifactKind !== null && canUseDestination}
        kind={createArtifactKind ?? "design"}
        fromHome={isHome}
        destinationLabel={destinationLabelForCreate}
        projects={creationProjects}
        allItems={allItems}
        initialProjectKey={creationProjectKey}
        defaultPersonalEnvironmentId={personalDestination}
        resolvedFolderDefault={resolvedFolderDs}
        submitting={creatingArtifact}
        error={createArtifactError}
        onClose={() => setCreateArtifactKind(null)}
        onSubmit={(input) => {
          void handleCreateArtifactSubmit(input);
        }}
      />

      {/* Minimal Create Base Sheet (files into current real-project folder when drilled in) */}
      <SpaceCreateBaseSheet
        key={createBaseOpen ? `create-base-open-${locationKey}` : "create-base-closed"}
        open={createBaseOpen && canUseDestination && canCreateBase}
        projects={writableProjectOptions}
        initialProjectKey={preferredRealProject?.key}
        lockedProjectKey={lockedBaseProjectKey}
        destinationLabel={lockedBaseProjectKey ? destinationLabelForCreate : undefined}
        submitting={creatingBase}
        error={createBaseError}
        onClose={() => setCreateBaseOpen(false)}
        onSubmit={(input) => {
          void handleCreateBaseSubmit(input);
        }}
      />

      {/* Optional Folder Default Design System Sheet */}
      <SpaceFolderDesignSystemSheet
        projectTitle={activeProjectTitle}
        open={folderDsSheetOpen && activeFolder !== null && canOperateActiveFolder}
        folder={activeFolder}
        compatibleSystems={activeFolderCompatibleDs}
        inheritedDefault={inheritedFolderDs}
        saving={savingFolderDs}
        onClose={() => setFolderDsSheetOpen(false)}
        onSelect={(designSystemId) => {
          if (activeFolder) {
            void handleSetFolderDesignSystem(activeFolder, designSystemId);
          }
        }}
      />

      {/* Move to Folder Sheet */}
      <SpaceMoveToFolderSheet
        key={
          moveTarget
            ? moveTarget.kind === "folder"
              ? `move-folder-${moveTarget.folder.key}`
              : `move-item-${moveTarget.itemKey}`
            : "move-closed"
        }
        target={moveTarget && !isMoveTargetLocked(moveTarget) ? moveTarget : null}
        onClose={() => setMoveTarget(null)}
        onMoved={(destinationLabel) => {
          if (!moveTarget) return;
          const label = moveTarget.kind === "folder" ? moveTarget.folder.name : moveTarget.title;
          showStatusToast(gt`Moved "${{ name: label }}" to "${{ destination: destinationLabel }}"`);
        }}
      />

      {/* Unified Sort & Filter Sheet */}
      <SpaceFilterSheet
        open={filterSheetOpen}
        filter={filter}
        projects={catalog.populated}
        hideProjectFilter={!isHome}
        onChange={setFilter}
        onClose={() => setFilterSheetOpen(false)}
      />

      {/* Rename Sheet */}
      <SpaceRenameSheet
        key={renameTarget ? `rename-${renameTarget.key}` : "rename-closed"}
        item={
          renameTarget &&
          !isProjectLockedByMove(renameTarget.environmentId, renameTarget.projectId ?? null)
            ? renameTarget
            : null
        }
        submitting={renaming}
        error={renameError}
        onClose={() => setRenameTarget(null)}
        onSubmit={(item, nextTitle) => {
          void handleRenameSubmit(item, nextTitle);
        }}
      />
    </View>
  );
}
