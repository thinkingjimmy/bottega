/**
 * [INPUT]: Connected host Base catalogs, Space artifact library adapter, project list, split sidebar flag, and mobile workspace tab controls.
 * [OUTPUT]: Mobile Space (创作空间) screen supporting compact phone gallery/list mode and Option-C split sidebar master list mode.
 * [POS]: Top-level Space workspace tab reached from the home dock, Apps directory, and Space detail.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { MenuAction } from "@react-native-menu/menu";
import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import {
  AuthOrchestrationOperateScope,
  openArtifactTypeForComposerSkill,
  type EnvironmentId,
  type OpenArtifactTypeId,
} from "@t3tools/contracts";
import { BOTTEGA_BASE_APP_ID, baseTableRoute } from "@t3tools/contracts/baseRoutes";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { use, useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { useEnvironmentsWithScope } from "../../../state/session";
import { createNewTaskDraft } from "../../../state/use-composer-drafts";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../../layout/workspace/WorkspaceTabsContext";
import { insertAppSkill, mobileComposerSkills } from "../composerSkills";
import { SpaceCreationIcon, SpaceCreationTileArtwork, SpaceMoreTileArtwork } from "./SpaceArtwork";
import { SpaceCardThumbnail } from "./SpaceCardThumbnail";
import { SpaceCreateBaseSheet } from "./SpaceCreateBaseSheet";
import { SpaceCreateSheet } from "./SpaceCreateSheet";
import { SpaceFilterSheet } from "./SpaceFilterSheet";
import { useSpaceLabels } from "./SpaceLabels";
import { SpaceRenameSheet } from "./SpaceRenameSheet";
import { registerSpaceCreateHandler } from "./spaceCreateTrigger";
import {
  createSpaceArtifact,
  createSpaceBaseTable,
  openSpaceArtifact,
  recordSpaceItemOpened,
  renameSpaceItem,
  restoreSpaceArtifact,
  restoreSpaceBaseTable,
  spaceArtifactsCatalogAtom,
  spaceBaseCatalogAtom,
  spaceOpenedAtAtom,
  spaceOptimisticTrashedKeysAtom,
  toggleSpaceItemPin,
  trashSpaceArtifact,
  trashSpaceBaseTable,
} from "./spaceAdapter";
import {
  ALL_PROJECTS_KEY,
  DEFAULT_SPACE_FILTER_STATE,
  buildBaseSpaceItems,
  clearSpaceFilters,
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  createSpaceOpenGuard,
  filterAndSortSpaceItems,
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
  resolveNextSpaceSelectionAfterTrash,
  resolveSelectedSpaceSplitItem,
  revealCreatedSpaceItemFilters,
} from "./spaceSplitWorkbench.logic";
import {
  SPACE_QUICK_CREATE_KINDS,
  type SpaceCreationKind,
  type SpaceFilterState,
  type SpaceItem,
  type SpacePendingTrashEntry,
  type SpaceProjectOption,
  type SpaceViewMode,
} from "./spaceTypes";

const TRASH_UNDO_DURATION_MS = 6_000;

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

export function SpaceScreen(
  props: {
    readonly sidebar?: boolean;
    readonly hostNavigation?: SpaceHostNavigation;
  } = {},
) {
  const isSidebar = props.sidebar === true;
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
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const artifactItems = artifactCatalogState.items;
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);
  const splitSelectedKey = useAtomValue(spaceSplitSelectedKeyAtom);

  const [filter, setFilter] = useState<SpaceFilterState>(DEFAULT_SPACE_FILTER_STATE);
  const [viewMode, setViewMode] = useState<SpaceViewMode>("grid");
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [createBaseOpen, setCreateBaseOpen] = useState(false);
  const [creatingBase, setCreatingBase] = useState(false);
  const [createBaseError, setCreateBaseError] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<SpaceItem | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [pendingTrash, setPendingTrash] = useState<SpacePendingTrashEntry | null>(null);
  const openGuardRef = useRef(createSpaceOpenGuard(false));
  const trashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the bottom workspace dock's Create button while Space is the active workspace tab
  useLayoutEffect(() => {
    if (!active) return;
    return registerSpaceCreateHandler(() => setCreateSheetOpen(true));
  }, [active]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears any active trash-undo dismissal timer on unmount
  useEffect(() => {
    return () => {
      if (trashTimerRef.current) {
        clearTimeout(trashTimerRef.current);
        trashTimerRef.current = null;
      }
      pendingTrashRef.current = null;
    };
  }, []);

  const baseItems = buildBaseSpaceItems(baseCatalogState.catalogs, openedAtByKey);
  const allItems = mergeSpaceItems(baseItems, artifactItems, trashedKeys);
  const projectOptions = collectSpaceProjectOptions(projects, allItems);
  const visibleItems = filterAndSortSpaceItems(allItems, { ...filter, query: searchQuery });
  const sidebarScopeItems = isSidebar
    ? filterAndSortSpaceItems(allItems, { ...filter, pinnedOnly: false, query: searchQuery })
    : visibleItems;
  const sidebarAllCount = sidebarScopeItems.length;
  const sidebarPinnedCount = sidebarScopeItems.filter((entry) => entry.pinned).length;
  const activeSplitItem = isSidebar
    ? resolveSelectedSpaceSplitItem(visibleItems, splitSelectedKey)
    : null;
  const activeFilterCount = countActiveSpaceFilters(filter);
  const sidebarNonPinnedFilterCount = countActiveSpaceFilters({ ...filter, pinnedOnly: false });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shares the split sidebar's filtered/sorted Space list with SpaceSplitPreviewPane across native columns
  useLayoutEffect(() => {
    if (!isSidebar) return;
    publishSpaceSplitVisibleItems(visibleItems);
  }, [isSidebar, visibleItems]);

  const activeFilterSummary = (() => {
    const parts: string[] = [];
    if (filter.projectKey !== ALL_PROJECTS_KEY) {
      const match = projectOptions.find((p) => p.key === filter.projectKey);
      if (match) parts.push(match.title);
    }
    if (filter.typeFilter !== "all") {
      parts.push(kindLabel(filter.typeFilter));
    }
    if (!isSidebar && filter.pinnedOnly) {
      parts.push(gt`Pinned`);
    }
    return parts.join(" · ");
  })();

  const operableEnvironments = useEnvironmentsWithScope(
    projectOptions,
    AuthOrchestrationOperateScope,
  );
  const preferredProject: SpaceProjectOption | undefined =
    projectOptions.find((p) => p.key === filter.projectKey) ??
    projectOptions.find((p) => operableEnvironments.has(p.environmentId)) ??
    projectOptions[0];

  const openBaseTable = (input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: SpaceProjectOption["projectId"];
    readonly tableName: string;
    readonly itemKey?: string;
  }) => {
    openGuardRef.current.invalidate();
    if (input.itemKey) recordSpaceItemOpened(input.itemKey);
    navigation.navigate("BottegaApp", {
      environmentId: input.environmentId,
      projectId: input.projectId,
      appId: BOTTEGA_BASE_APP_ID,
      route: baseTableRoute(input.tableName),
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
    const revealed = revealCreatedSpaceItemFilters(filter, searchQuery, created);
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
    recordSpaceItemOpened(item.key);
    if (isSidebar) {
      focusSplitWorkbench(item.key);
      return;
    }
    if (item.kind === "base") {
      openBaseTable({
        environmentId: item.environmentId,
        projectId: item.projectId,
        tableName: item.tableName,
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

  const startArtifactFromChat = (kind: OpenArtifactTypeId) => {
    if (!preferredProject) {
      Dialog.alert(gt`No project connected`, gt`Connect a host with a project to start a chat.`);
      return;
    }
    const draftId = createNewTaskDraft({
      environmentId: preferredProject.environmentId,
      projectId: preferredProject.projectId,
    });
    const skill = mobileComposerSkills.find(
      (entry) => openArtifactTypeForComposerSkill(entry.skillId) === kind,
    );
    if (skill) {
      insertAppSkill(draftId, skill.skillId, resolveMessage(skill.title), {
        project: {
          environmentId: preferredProject.environmentId,
          projectId: preferredProject.projectId,
        },
      });
    }
    navigation.dispatch(
      StackActions.push("Thread", {
        draft: {
          environmentId: String(preferredProject.environmentId),
          projectId: String(preferredProject.projectId),
          draftId,
          title: preferredProject.title,
        },
      }),
    );
  };

  const handleSelectCreateKind = (kind: SpaceCreationKind) => {
    if (kind === "base") {
      setCreateBaseError(null);
      setCreateBaseOpen(true);
      return;
    }
    if (!preferredProject) {
      Dialog.alert(gt`No project connected`, gt`Connect a host with a project first.`);
      return;
    }
    const guard = openGuardRef.current;
    const createToken = guard.begin(`create:${kind}`);
    if (createToken === null) return;
    const startTopRouteKey = currentTopRoute()?.key ?? null;
    void createSpaceArtifact({
      environmentId: preferredProject.environmentId,
      projectId: preferredProject.projectId,
      artifactType: kind,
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
              projectKey: preferredProject.key,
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
        Dialog.confirm({
          title: gt`Start from chat`,
          message: gt`Direct blank creation requires an updated Bottega host. Would you like to create this artifact from a new chat instead?`,
          confirmText: gt`Start from chat`,
          onConfirm: () => startArtifactFromChat(kind),
        });
        return;
      }
      Dialog.alert(
        gt`Could not create artifact`,
        result.message ?? gt`Please check the host connection and try again.`,
      );
    });
  };

  const handleCreateBaseSubmit = async (input: {
    readonly project: SpaceProjectOption;
    readonly tableName: string;
    readonly pin: boolean;
  }) => {
    const guard = openGuardRef.current;
    const createToken = guard.begin(`create-base:${input.project.key}:${input.tableName.trim()}`);
    if (createToken === null) return;
    const startTopRouteKey = currentTopRoute()?.key ?? null;
    setCreatingBase(true);
    setCreateBaseError(null);
    const result = await createSpaceBaseTable({
      environmentId: input.project.environmentId,
      projectId: input.project.projectId,
      tableName: input.tableName,
      pin: input.pin,
    });
    setCreatingBase(false);
    if (!guard.finish(createToken)) return;
    if (!result.ok) {
      setCreateBaseError(result.message ?? gt`Could not create the table. Please try again.`);
      return;
    }
    setCreateBaseOpen(false);
    if (isSidebar) {
      revealCreatedItemInSidebar(
        {
          key: spaceBaseItemKey(
            input.project.environmentId,
            input.project.projectId,
            result.value.tableName,
          ),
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

  const handlePinToggle = (item: SpaceItem) => {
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

    const entry: SpacePendingTrashEntry = {
      id: uuidv4(),
      item,
      ...(trashId !== undefined ? { trashId } : {}),
      createdAt: Date.now(),
    };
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
    if (!entry) return;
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

  const menuActionsForItem = (item: SpaceItem): MenuAction[] => [
    {
      id: "pin",
      title: item.pinned ? gt`Unpin` : gt`Pin`,
      image: item.pinned ? "pin.slash" : "pin",
    },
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

  const handleItemMenuAction = (item: SpaceItem, actionId: string) => {
    if (actionId === "pin") {
      handlePinToggle(item);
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

  const filterActive =
    (isSidebar ? sidebarNonPinnedFilterCount : activeFilterCount) > 0 || filterSheetOpen;
  const filterIconBg = filterActive ? (isDark ? "#1f2e4f" : "#edf3ff") : "transparent";
  const filterIconColor = filterActive
    ? isDark
      ? "#a9c7ff"
      : "#1d4298"
    : colors["--color-foreground-muted"];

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
        {/* Create Section: Clean 4-Column Quick Row (mobile-proportioned inside split sidebar and phones) */}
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
                onPress={() => setCreateSheetOpen(true)}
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
                  accessibilityHint={isArtifact ? gt`Long press to start from chat` : undefined}
                  onPress={() => handleSelectCreateKind(kind)}
                  onLongPress={
                    isArtifact
                      ? () => {
                          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
                            () => undefined,
                          );
                          startArtifactFromChat(kind);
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
              onPress={() => setCreateSheetOpen(true)}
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

        {/* All Creations Row & Controls */}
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
                  {gt`All creations`}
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

              {/* 3 Icon Controls (>= 44px touch targets) */}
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
                    backgroundColor: searchOpen ? (isDark ? "#1f2e4f" : "#edf3ff") : "transparent",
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
            <SearchField
              inputRef={searchInputRef}
              accessibilityLabel={gt`Search creations`}
              clearAccessibilityLabel={gt`Clear search`}
              placeholder={gt`Search Base tables or artifacts`}
              value={searchQuery}
              onChangeText={(query) => workspace?.dispatch({ type: "query", tab: "space", query })}
              autoFocus
            />
          ) : null}

          {(baseCatalogState.isPending || artifactCatalogState.isPending) &&
          allItems.length === 0 ? (
            <View className="items-center justify-center py-10">
              <AppActivityIndicator />
            </View>
          ) : visibleItems.length === 0 ? (
            <View className="items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-8">
              <AppText className="text-sm font-t3-medium text-foreground">
                {allItems.length > 0 ? gt`No matching creations` : gt`No creations yet`}
              </AppText>
              {allItems.length > 0 ? (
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
                const typeText = kindLabel(item.creationKind);
                const projectLabel = item.projectName || gt`Personal drafts`;
                const selected = activeSplitItem?.key === item.key;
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
                          {item.pinned ? (
                            <SymbolView
                              name="pin"
                              size={11}
                              tintColorClassName="accent-foreground-muted"
                            />
                          ) : null}
                        </View>
                        <AppText numberOfLines={1} className="text-[11px] text-foreground-muted">
                          {projectLabel} · {typeText}
                        </AppText>
                      </View>
                    </Pressable>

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
                  </View>
                );
              })}
            </View>
          ) : viewMode === "grid" ? (
            <View className="gap-3">
              {visibleItems.map((item) => {
                const palette = spaceTilePalette(item.creationKind, isDark);
                const typeText = kindLabel(item.creationKind);
                const projectLabel = item.projectName || gt`Personal drafts`;
                const metaText = `${projectLabel} · ${typeText}`;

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
                      className="active:opacity-85"
                    >
                      <SpaceCardThumbnail
                        item={item}
                        isDark={isDark}
                        mutedIconColor={colors["--color-foreground-muted"]}
                      />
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
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {visibleItems.map((item, index) => {
                const palette = spaceTilePalette(item.creationKind, isDark);
                const typeText = kindLabel(item.creationKind);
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
                        <SpaceCreationIcon kind={item.creationKind} size={17} color={palette.ink} />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <View className="flex-row items-center gap-1.5">
                          <AppText
                            numberOfLines={1}
                            className="shrink text-sm font-t3-semibold text-foreground"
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
                          {item.projectName || gt`Personal drafts`} · {typeText}
                        </AppText>
                      </View>
                    </Pressable>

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
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScreenScrollView>

      {/* Trash Undo Toast */}
      {pendingTrash ? (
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
      ) : null}

      {/* Full 3x3 Create Bottom Sheet */}
      <SpaceCreateSheet
        open={createSheetOpen}
        onClose={() => setCreateSheetOpen(false)}
        onSelectKind={handleSelectCreateKind}
        onStartArtifactFromChat={startArtifactFromChat}
      />

      {/* Minimal Create Base Sheet (no templates, no onboarding hints) */}
      <SpaceCreateBaseSheet
        key={createBaseOpen ? "create-base-open" : "create-base-closed"}
        open={createBaseOpen}
        projects={projectOptions}
        initialProjectKey={preferredProject?.key}
        submitting={creatingBase}
        error={createBaseError}
        onClose={() => setCreateBaseOpen(false)}
        onSubmit={(input) => {
          void handleCreateBaseSubmit(input);
        }}
      />

      {/* Unified Sort & Filter Sheet */}
      <SpaceFilterSheet
        open={filterSheetOpen}
        filter={filter}
        projects={projectOptions}
        onChange={setFilter}
        onClose={() => setFilterSheetOpen(false)}
      />

      {/* Rename Sheet */}
      <SpaceRenameSheet
        key={renameTarget ? `rename-${renameTarget.key}` : "rename-closed"}
        item={renameTarget}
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
