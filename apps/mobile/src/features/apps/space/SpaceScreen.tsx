/**
 * [INPUT]: Connected host Base catalogs, Space artifact library adapter, project list, and mobile navigation.
 * [OUTPUT]: Mobile Space (创作空间) screen with native AppBar, 4-col quick create, 3x3 create sheet, unified gallery/list feed, sort/filter sheet, and trash undo toast.
 * [POS]: Main cross-project creation hub reached from Apps Directory, Space Detail, and Home Dock long-press menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { MenuAction } from "@react-native-menu/menu";
import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import {
  AuthOrchestrationOperateScope,
  openArtifactTypeForComposerSkill,
  type EnvironmentId,
  type OpenArtifactTypeId,
} from "@t3tools/contracts";
import { BOTTEGA_BASE_APP_ID, baseTableRoute } from "@t3tools/contracts/baseRoutes";
import * as Option from "effect/Option";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Image, Pressable, type TextInputInstance, View } from "react-native";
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
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { uuidv4 } from "../../../lib/uuid";
import { useProjects } from "../../../state/entities";
import { useEnvironmentsWithScope, usePreparedConnection } from "../../../state/session";
import { createNewTaskDraft } from "../../../state/use-composer-drafts";
import { insertAppSkill, mobileComposerSkills } from "../composerSkills";
import { SettingsAppBar } from "../settings/SettingsAppBar";
import { SpaceCreationIcon, SpaceCreationTileArtwork, SpaceMoreTileArtwork } from "./SpaceArtwork";
import { SpaceCreateBaseSheet } from "./SpaceCreateBaseSheet";
import { SpaceCreateSheet } from "./SpaceCreateSheet";
import { SpaceFilterSheet } from "./SpaceFilterSheet";
import { useSpaceLabels } from "./SpaceLabels";
import { SpaceRenameSheet } from "./SpaceRenameSheet";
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
  spaceTilePalette,
} from "./spaceScreen.logic";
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

function SpaceCardThumbnail(props: {
  readonly item: SpaceItem;
  readonly isDark: boolean;
  readonly typeText: string;
  readonly previewHeadline: string;
  readonly pinnedLabel: string;
  readonly borderColor: string;
}) {
  const { item, isDark, typeText, previewHeadline, pinnedLabel, borderColor } = props;
  const palette = spaceTilePalette(item.creationKind, isDark);
  const prepared = usePreparedConnection(item.environmentId);
  const httpBaseUrl = Option.isSome(prepared) ? prepared.value.httpBaseUrl : null;
  const thumbnailUri =
    item.kind === "artifact" && item.thumbnailUrl && httpBaseUrl
      ? resolveAssetUrl(httpBaseUrl, item.thumbnailUrl)
      : null;
  const [imageFailed, setImageFailed] = useState(false);
  const showThumbnail = thumbnailUri !== null && !imageFailed;
  const resizeMode =
    item.kind === "artifact" &&
    (item.artifactType === "design" ||
      item.artifactType === "slides" ||
      item.artifactType === "motion")
      ? "contain"
      : "cover";

  return (
    <View
      style={{
        height: 96,
        backgroundColor: palette.previewBg,
        paddingHorizontal: showThumbnail ? 0 : 18,
        paddingTop: showThumbnail ? 0 : 12,
        overflow: "hidden",
      }}
    >
      {showThumbnail ? (
        <Image
          source={{ uri: thumbnailUri }}
          resizeMode={resizeMode}
          onError={() => setImageFailed(true)}
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        <View className="flex-1 gap-1.5 rounded-t-lg border border-b-0 border-border bg-surface px-3 pt-2.5">
          <View className="flex-row items-center justify-between gap-2">
            <AppText
              numberOfLines={1}
              className="min-w-0 flex-1 text-[11px] font-t3-semibold text-foreground"
            >
              {previewHeadline}
            </AppText>
            <View
              style={{
                borderRadius: 4,
                backgroundColor: palette.wash,
                paddingHorizontal: 6,
                paddingVertical: 1,
              }}
            >
              <AppText style={{ color: palette.ink }} className="text-[9px] font-t3-semibold">
                {typeText}
              </AppText>
            </View>
          </View>
          <View className="flex-row gap-1.5">
            <View
              style={{
                height: 5,
                flex: 1.5,
                borderRadius: 3,
                backgroundColor: palette.barStrong,
              }}
            />
            <View
              style={{
                height: 5,
                flex: 1,
                borderRadius: 3,
                backgroundColor: borderColor,
              }}
            />
          </View>
          <View className="flex-row gap-1.5">
            <View
              style={{
                height: 5,
                flex: 1,
                borderRadius: 3,
                backgroundColor: borderColor,
              }}
            />
            <View
              style={{
                height: 5,
                flex: 0.7,
                borderRadius: 3,
                backgroundColor: palette.barSoft,
              }}
            />
          </View>
        </View>
      )}
      {item.pinned ? (
        <View className="absolute top-2 right-2 rounded-md border border-border bg-surface px-1.5 py-0.5">
          <AppText className="text-[10px] font-t3-medium text-foreground-muted">
            {pinnedLabel}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

export function SpaceScreen() {
  const gt = useGT();
  const resolveMessage = useMessages();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const top = useBarOverlap();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  const projects = useProjects();
  const baseCatalogState = useAtomValue(spaceBaseCatalogAtom);
  const artifactCatalogState = useAtomValue(spaceArtifactsCatalogAtom);
  const artifactItems = artifactCatalogState.items;
  const openedAtByKey = useAtomValue(spaceOpenedAtAtom);
  const trashedKeys = useAtomValue(spaceOptimisticTrashedKeysAtom);

  const [filter, setFilter] = useState<SpaceFilterState>(DEFAULT_SPACE_FILTER_STATE);
  const [viewMode, setViewMode] = useState<SpaceViewMode>("grid");
  const [searchOpen, setSearchOpen] = useState(false);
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronously tracks screen focus/mount so stale async open or create responses cannot navigate after leaving Space
  useLayoutEffect(() => {
    const guard = openGuardRef.current;
    guard.setActive(focused);
    return () => {
      guard.setActive(false);
    };
  }, [focused]);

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
  const visibleItems = filterAndSortSpaceItems(allItems, filter);
  const activeFilterCount = countActiveSpaceFilters(filter);

  const activeFilterSummary = (() => {
    const parts: string[] = [];
    if (filter.projectKey !== ALL_PROJECTS_KEY) {
      const match = projectOptions.find((p) => p.key === filter.projectKey);
      if (match) parts.push(match.title);
    }
    if (filter.typeFilter !== "all") {
      parts.push(kindLabel(filter.typeFilter));
    }
    if (filter.pinnedOnly) {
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
        sessionKey: `artifact:${item.environmentId}:${item.artifactId}`,
        spaceArtifact: { artifact: result.value.artifact, openedFrom: "space" },
      });
      return;
    }
    if (item.fallbackArtifact?.url) {
      navigation.navigate("ThreadLocalPreview", {
        environmentId: item.environmentId,
        url: item.fallbackArtifact.url,
        sessionKey: `artifact:${item.environmentId}:${item.artifactId}`,
        spaceArtifact: { artifact: item.fallbackArtifact, openedFrom: "space" },
      });
      return;
    }
    Dialog.alert(
      gt`Could not open artifact`,
      result.message ?? gt`Please check the host connection and try again.`,
    );
  };

  const openItem = (item: SpaceItem) => {
    recordSpaceItemOpened(item.key);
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
    void createSpaceArtifact({
      environmentId: preferredProject.environmentId,
      projectId: preferredProject.projectId,
      artifactType: kind,
    }).then((result) => {
      if (!guard.finish(createToken)) return;
      if (result.ok) {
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

  const filterActive = activeFilterCount > 0 || filterSheetOpen;
  const filterIconBg = filterActive ? (isDark ? "#1f2e4f" : "#edf3ff") : "transparent";
  const filterIconColor = filterActive
    ? isDark
      ? "#a9c7ff"
      : "#1d4298"
    : colors["--color-foreground-muted"];

  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: top }}>
      <SettingsAppBar
        title={gt`Space`}
        onBack={() => navigation.goBack()}
        actions={[
          {
            icon: "plus",
            accessibilityLabel: gt`Create`,
            onPress: () => setCreateSheetOpen(true),
          },
        ]}
      />

      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-5 px-4 pt-2"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 84, 96) }}
      >
        {/* Redesigned Create Section: Clean 4-Column Quick Row (Zero templates, zero onboarding hints) */}
        <View className="gap-2.5">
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

          <View className="flex-row gap-2.5">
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
                  className="flex-1 items-center gap-1.5 active:opacity-75"
                >
                  <SpaceCreationTileArtwork kind={kind} isDark={isDark} iconSize={27} radius={13} />
                  <AppText numberOfLines={1} className="text-xs font-t3-medium text-foreground">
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
              className="flex-1 items-center gap-1.5 active:opacity-75"
            >
              <SpaceMoreTileArtwork isDark={isDark} radius={13} />
              <AppText numberOfLines={1} className="text-xs font-t3-medium text-foreground-muted">
                {gt`More`}
              </AppText>
            </Pressable>
          </View>
        </View>

        {/* All Creations Row & Controls */}
        <View className="gap-2.5">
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
                  setSearchOpen((open) => {
                    if (open && filter.query) {
                      setFilter((current) => ({ ...current, query: "" }));
                    }
                    return !open;
                  });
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

          {searchOpen ? (
            <SearchField
              inputRef={searchInputRef}
              accessibilityLabel={gt`Search creations`}
              clearAccessibilityLabel={gt`Clear search`}
              placeholder={gt`Search Base tables or artifacts`}
              value={filter.query}
              onChangeText={(query) => setFilter((current) => ({ ...current, query }))}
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
                  onPress={() => setFilter(DEFAULT_SPACE_FILTER_STATE)}
                  className="min-h-[36px] justify-center rounded-lg px-3 active:opacity-70"
                >
                  <AppText className="text-[13px] font-t3-medium text-primary-text">
                    {gt`Clear filters`}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          ) : viewMode === "grid" ? (
            <View className="gap-3">
              {visibleItems.map((item) => {
                const palette = spaceTilePalette(item.creationKind, isDark);
                const typeText = kindLabel(item.creationKind);
                const projectLabel = item.projectName || gt`Personal drafts`;
                const previewHeadline =
                  item.description ||
                  (item.kind === "artifact" && item.previewSummary) ||
                  projectLabel;
                const metaText = item.pinned
                  ? `${projectLabel} · ${typeText} · ${gt`Pinned`}`
                  : `${projectLabel} · ${typeText}`;

                return (
                  <View
                    key={item.key}
                    className="overflow-hidden rounded-[14px] border border-border bg-surface"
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
                        typeText={typeText}
                        previewHeadline={previewHeadline}
                        pinnedLabel={gt`Pinned`}
                        borderColor={colors["--color-border"]}
                      />
                    </Pressable>

                    {/* Footer row with item info + 44x44 context menu */}
                    <View className="min-h-[54px] flex-row items-center gap-2.5 py-2 pr-1 pl-3">
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={item.title}
                        onPress={() => openItem(item)}
                        className="min-w-0 flex-1 flex-row items-center gap-2.5 active:opacity-75"
                      >
                        <View
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            backgroundColor: palette.wash,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <SpaceCreationIcon
                            kind={item.creationKind}
                            size={16}
                            color={palette.ink}
                          />
                        </View>
                        <View className="min-w-0 flex-1 gap-0.5">
                          <AppText
                            numberOfLines={1}
                            className="text-sm font-t3-semibold text-foreground"
                          >
                            {item.title}
                          </AppText>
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
          style={{ bottom: Math.max(insets.bottom + 12, 16) }}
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
