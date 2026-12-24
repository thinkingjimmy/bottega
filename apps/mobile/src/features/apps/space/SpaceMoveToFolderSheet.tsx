/**
 * [INPUT]: Target Space item or folder (SpaceMoveTarget), reactive Space folder catalog, projects, and completion/close callbacks.
 * [OUTPUT]: Project-scoped Move to Folder bottom sheet with top-level ProjectFavicon row, indented tree, cycle-prevention disabled rows, folder filter, and inline New folder creation.
 * [POS]: Shared across SpaceScreen menus, SpaceSplitPreviewPane, full-screen Space artifact detail, and full-screen Base table detail.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { SPACE_FOLDER_NAME_MAX_LENGTH, type SpaceFolderId } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useProjects } from "../../../state/entities";
import { useEnvironmentScope } from "../../../state/session";
import { useIsMobileProjectWriteLockedByMove } from "../projectMove/mobileProjectMoveStore";
import { SpaceCollectionIcon } from "./SpaceArtwork";
import {
  createSpaceFolder,
  moveSpaceItemsToFolder,
  spaceFoldersCatalogAtom,
  updateSpaceFolder,
} from "./spaceAdapter";
import {
  buildMoveFolderTree,
  isValidSpaceFolderName,
  mergeInlineCreatedFolders,
  moveTargetCurrentParentId,
  resolveMoveSheetCatalogStatus,
  spaceFolderKey,
  toSpaceFolderItemRef,
} from "./spaceFolders.logic";
import type { MobileSpaceFolder, SpaceMoveTarget } from "./spaceTypes";

export function SpaceMoveToFolderSheet(props: {
  readonly target: SpaceMoveTarget | null;
  readonly onClose: () => void;
  readonly onMoved?: (destinationLabel: string) => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const isDark = colorScheme === "dark";
  const projects = useProjects();
  const foldersCatalog = useAtomValue(spaceFoldersCatalogAtom);
  const targetEnvironmentId = props.target
    ? props.target.kind === "folder"
      ? props.target.folder.environmentId
      : props.target.environmentId
    : null;
  const targetProjectId = props.target
    ? props.target.kind === "folder"
      ? props.target.folder.projectId
      : props.target.projectId
    : null;
  const canOperate = useEnvironmentScope(targetEnvironmentId, AuthOrchestrationOperateScope);
  const writeLockedByMove = useIsMobileProjectWriteLockedByMove(
    targetEnvironmentId,
    targetProjectId,
  );

  const [pickedDest, setPickedDest] = useState<SpaceFolderId | null | undefined>(undefined);
  const [filterQuery, setFilterQuery] = useState("");
  const [creatingInline, setCreatingInline] = useState(false);
  const [inlineFolderName, setInlineFolderName] = useState("");
  const [createdInlineFolders, setCreatedInlineFolders] = useState<readonly MobileSpaceFolder[]>(
    [],
  );
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!props.target) return null;

  const target = props.target;
  const environmentId =
    target.kind === "folder" ? target.folder.environmentId : target.environmentId;
  const projectId = target.kind === "folder" ? target.folder.projectId : target.projectId;
  const movingFolderId = target.kind === "folder" ? target.folder.id : null;
  const targetTitle = target.kind === "folder" ? target.folder.name : target.title;
  const catalogStatus = resolveMoveSheetCatalogStatus({
    environmentId,
    byEnvironment: foldersCatalog.byEnvironment,
    pendingEnvironmentIds: foldersCatalog.pendingEnvironmentIds,
    failedEnvironmentIds: foldersCatalog.failedEnvironmentIds,
  });
  const catalogLoading = catalogStatus === "loading";
  const catalogFailed = catalogStatus === "failed";
  const catalogUnavailable = catalogLoading || catalogFailed;
  const actionsDisabled = catalogUnavailable || !canOperate || writeLockedByMove;

  const mergedCatalog = mergeInlineCreatedFolders({
    folders: foldersCatalog.folders,
    foldersByKey: foldersCatalog.foldersByKey,
    createdInlineFolders,
  });

  const matchedProject =
    projectId !== null
      ? projects.find(
          (project) => project.environmentId === environmentId && project.id === projectId,
        )
      : undefined;
  const projectLabel =
    projectId === null || matchedProject?.isScratch
      ? gt`Uncategorized`
      : matchedProject?.title || target.projectName || gt`Project`;
  const topLevelLabel = gt`${{ project: projectLabel }} (Top level)`;

  const currentParentId = moveTargetCurrentParentId(
    target,
    mergedCatalog.foldersByKey,
    foldersCatalog.folderKeyByItemKey,
  );
  const selectedDest = pickedDest === undefined ? currentParentId : pickedDest;

  const treeEntries = buildMoveFolderTree({
    environmentId,
    projectId,
    folders: mergedCatalog.folders,
    foldersByKey: mergedCatalog.foldersByKey,
    currentParentId,
    movingFolderId,
    filterQuery,
  });

  const selectedRowBg = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.055)";
  const inlineNameValid = isValidSpaceFolderName(inlineFolderName);

  const handleCreateInlineFolder = async () => {
    if (!inlineNameValid || actionsDisabled || creatingFolder || submitting) return;
    setCreatingFolder(true);
    setError(null);
    const parentForNewFolder =
      selectedDest !== null &&
      selectedDest !== movingFolderId &&
      mergedCatalog.foldersByKey.has(spaceFolderKey(environmentId, selectedDest))
        ? selectedDest
        : null;
    const result = await createSpaceFolder({
      environmentId,
      projectId,
      parentId: parentForNewFolder,
      name: inlineFolderName.trim(),
    });
    setCreatingFolder(false);
    if (!result.ok) {
      setError(result.message ?? gt`Could not create folder. Please try again.`);
      return;
    }
    setCreatedInlineFolders((previous) => [...previous, result.value]);
    setPickedDest(result.value.id);
    setFilterQuery("");
    setInlineFolderName("");
    setCreatingInline(false);
  };

  const handleConfirmMove = async () => {
    if (actionsDisabled || submitting || creatingFolder) return;
    if (selectedDest === currentParentId) {
      props.onClose();
      return;
    }
    setSubmitting(true);
    setError(null);

    if (target.kind === "folder") {
      const result = await updateSpaceFolder({
        environmentId,
        id: target.folder.id,
        parentId: selectedDest,
      });
      setSubmitting(false);
      if (!result.ok) {
        setError(result.message ?? gt`Could not move folder. Please try again.`);
        return;
      }
    } else {
      const result = await moveSpaceItemsToFolder({
        environmentId,
        items: [toSpaceFolderItemRef(target)],
        folderId: selectedDest,
      });
      setSubmitting(false);
      if (!result.ok) {
        setError(result.message ?? gt`Could not move item. Please try again.`);
        return;
      }
    }

    const destinationLabel =
      selectedDest === null
        ? topLevelLabel
        : (mergedCatalog.foldersByKey.get(spaceFolderKey(environmentId, selectedDest))?.name ??
          topLevelLabel);
    props.onMoved?.(destinationLabel);
    props.onClose();
  };

  return (
    <Sheet
      title={gt`Move to folder`}
      headerStyle="centered-close"
      initialDetent={0.72}
      dismissDisabled={submitting || creatingFolder}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-3 px-4 pt-2 pb-10"
      >
        <AppText numberOfLines={1} className="text-[13px] text-foreground-muted">
          {targetTitle} · {projectLabel}
        </AppText>

        {/* Filter input */}
        <TextInput
          testID="space-move-filter-input"
          value={filterQuery}
          onChangeText={setFilterQuery}
          placeholder={gt`Filter folders in this project…`}
          placeholderTextColor={colors["--color-foreground-muted"]}
          returnKeyType="search"
          editable={!submitting && !catalogUnavailable}
          style={{
            minHeight: 42,
            borderRadius: 11,
            borderWidth: 1,
            borderColor: colors["--color-border"],
            backgroundColor: colors["--color-card"],
            color: colors["--color-foreground"],
            paddingHorizontal: 12,
            fontSize: 14,
            opacity: catalogUnavailable ? 0.5 : 1,
          }}
        />

        {/* Scoped destination tree */}
        {catalogFailed ? (
          <View
            testID="space-move-catalog-error"
            className="items-center justify-center rounded-xl border border-border bg-subtle px-4 py-7"
          >
            <AppText className="text-center text-xs text-danger-foreground">
              {gt`Could not load folders.`}
            </AppText>
          </View>
        ) : catalogLoading ? (
          <View
            testID="space-move-catalog-loading"
            className="flex-row items-center justify-center gap-2 rounded-xl border border-border bg-subtle px-4 py-7"
          >
            <AppActivityIndicator />
            <AppText className="text-xs text-foreground-muted">{gt`Loading folders…`}</AppText>
          </View>
        ) : (
          <View className="gap-0.5">
            {/* Project top-level row */}
            <Pressable
              testID="space-move-dest-root"
              accessibilityRole="radio"
              accessibilityState={{ checked: selectedDest === null }}
              onPress={() => setPickedDest(null)}
              style={{
                minHeight: 46,
                borderRadius: 10,
                paddingHorizontal: 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                backgroundColor: selectedDest === null ? selectedRowBg : "transparent",
              }}
              className="active:opacity-75"
            >
              <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                {projectId !== null && !matchedProject?.isScratch ? (
                  <ProjectFavicon
                    environmentId={environmentId}
                    projectTitle={projectLabel}
                    workspaceRoot={matchedProject?.workspaceRoot}
                    faviconPath={matchedProject?.faviconPath}
                    projectIcon={matchedProject?.projectIcon}
                    size={20}
                  />
                ) : (
                  <SpaceCollectionIcon size={20} />
                )}
                <AppText
                  numberOfLines={1}
                  className={
                    selectedDest === null
                      ? "shrink text-sm font-t3-semibold text-foreground"
                      : "shrink text-sm font-t3-normal text-foreground"
                  }
                >
                  {topLevelLabel}
                </AppText>
                {currentParentId === null ? (
                  <AppText className="text-[11px] text-foreground-muted">({gt`Current`})</AppText>
                ) : null}
              </View>
              {selectedDest === null ? (
                <SymbolView
                  name="checkmark"
                  size={14}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              ) : null}
            </Pressable>

            {/* Indented folder rows */}
            {treeEntries.map((entry) => {
              const selected = !entry.disabled && selectedDest === entry.folder.id;
              return (
                <Pressable
                  key={entry.folder.key}
                  testID={`space-move-dest-${entry.folder.id}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, disabled: entry.disabled }}
                  disabled={entry.disabled}
                  onPress={() => setPickedDest(entry.folder.id)}
                  style={{
                    minHeight: 46,
                    borderRadius: 10,
                    paddingRight: 10,
                    paddingLeft: 12 + (entry.depth + 1) * 18,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    opacity: entry.disabled ? 0.45 : 1,
                    backgroundColor: selected ? selectedRowBg : "transparent",
                  }}
                  className="active:opacity-75"
                >
                  <View className="min-w-0 flex-1 flex-row items-center gap-2">
                    <SymbolView
                      name="folder"
                      size={16}
                      tintColorClassName="accent-foreground-muted"
                      type="monochrome"
                    />
                    <AppText
                      numberOfLines={1}
                      className={
                        selected
                          ? "shrink text-sm font-t3-semibold text-foreground"
                          : "shrink text-sm font-t3-normal text-foreground"
                      }
                    >
                      {entry.folder.name}
                    </AppText>
                    {entry.isCurrent ? (
                      <AppText className="text-[11px] text-foreground-muted">
                        ({gt`Current`})
                      </AppText>
                    ) : null}
                    {entry.disabled ? (
                      <AppText className="text-[11px] text-foreground-muted">
                        ({gt`Unavailable`})
                      </AppText>
                    ) : null}
                  </View>
                  {selected ? (
                    <SymbolView
                      name="checkmark"
                      size={14}
                      tintColorClassName="accent-foreground"
                      type="monochrome"
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Inline new folder input */}
        {creatingInline && !actionsDisabled ? (
          <View className="flex-row items-center gap-2">
            <TextInput
              testID="space-move-inline-folder-input"
              value={inlineFolderName}
              onChangeText={setInlineFolderName}
              placeholder={gt`e.g. Website Redesign`}
              placeholderTextColor={colors["--color-foreground-muted"]}
              maxLength={SPACE_FOLDER_NAME_MAX_LENGTH}
              autoFocus
              returnKeyType="done"
              editable={!creatingFolder}
              onSubmitEditing={() => {
                void handleCreateInlineFolder();
              }}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 10,
                borderWidth: 1.5,
                borderColor: "#345fbc",
                backgroundColor: colors["--color-card"],
                color: colors["--color-foreground"],
                paddingHorizontal: 12,
                fontSize: 14,
              }}
            />
            <View testID="space-move-inline-folder-create">
              <Button
                label={gt`Create`}
                size="compact"
                loading={creatingFolder}
                disabled={!inlineNameValid || creatingFolder}
                onPress={() => {
                  void handleCreateInlineFolder();
                }}
              />
            </View>
          </View>
        ) : null}

        {error ? <AppText className="text-xs text-danger-foreground">{error}</AppText> : null}

        {/* Footer actions */}
        <View className="flex-row items-center justify-between gap-2 border-t border-border pt-3">
          <Pressable
            testID="space-move-toggle-new-folder"
            accessibilityRole="button"
            disabled={actionsDisabled || submitting || creatingFolder}
            onPress={() => {
              setError(null);
              setCreatingInline((current) => !current);
            }}
            style={actionsDisabled ? { opacity: 0.45 } : undefined}
            className="min-h-[40px] flex-row items-center gap-1.5 rounded-lg px-2 active:opacity-70"
          >
            <SymbolView
              name="plus"
              size={14}
              tintColorClassName="accent-foreground"
              type="monochrome"
            />
            <AppText className="text-[13px] font-t3-medium text-foreground">
              {gt`New folder`}
            </AppText>
          </Pressable>

          <View className="flex-row items-center gap-2">
            <Button
              label={gt`Cancel`}
              tone="text"
              disabled={submitting || creatingFolder}
              onPress={props.onClose}
            />
            <View testID="space-move-confirm">
              <Button
                label={gt`Move here`}
                loading={submitting || catalogLoading}
                disabled={actionsDisabled || submitting || creatingFolder}
                onPress={() => {
                  void handleConfirmMove();
                }}
              />
            </View>
          </View>
        </View>
      </ScrollView>
    </Sheet>
  );
}
