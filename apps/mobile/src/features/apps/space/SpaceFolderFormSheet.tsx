/**
 * [INPUT]: Create/edit folder mode, connected projects + default personal environment, location context, and submit/close callbacks.
 * [OUTPUT]: Mobile Create & Edit Folder bottom sheet with Project selector at Space Home and direct in-place creation inside projects/subfolders.
 * [POS]: Opened from SpaceCreateSheet, empty folder/project states, and folder "•••" menus.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
} from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useEnvironmentScope } from "../../../state/session";
import { SpaceCollectionIcon } from "./SpaceArtwork";
import { isValidSpaceFolderDescription, isValidSpaceFolderName } from "./spaceFolders.logic";
import { PERSONAL_PROJECT_KEY } from "./spaceScreen.logic";
import type { MobileSpaceFolder, SpaceProjectOption } from "./spaceTypes";

export interface SpaceFolderFormSubmitInput {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly projectKey: string;
  readonly name: string;
  readonly description: string | null;
}

export function SpaceFolderFormSheet(props: {
  readonly open: boolean;
  readonly mode: "create" | "edit";
  readonly editingFolder?: MobileSpaceFolder | null;
  readonly fromHome: boolean;
  readonly destinationLabel?: string;
  readonly projects: readonly SpaceProjectOption[];
  readonly initialProjectKey: string;
  readonly defaultPersonalEnvironmentId?: EnvironmentId;
  readonly submitting: boolean;
  readonly error?: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: SpaceFolderFormSubmitInput) => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const isDark = colorScheme === "dark";

  const [selectedProjectKey, setSelectedProjectKey] = useState<string>(props.initialProjectKey);
  const [name, setName] = useState<string>(props.editingFolder?.name ?? "");
  const [description, setDescription] = useState<string>(props.editingFolder?.description ?? "");

  const editingFolder = props.mode === "edit" ? (props.editingFolder ?? null) : null;
  const isEdit = editingFolder !== null;
  const isPersonalSelected = !isEdit && selectedProjectKey === PERSONAL_PROJECT_KEY;
  const selectedProject =
    isEdit || isPersonalSelected
      ? undefined
      : props.projects.find((project) => project.key === selectedProjectKey);
  const targetEnvironmentId = editingFolder
    ? editingFolder.environmentId
    : isPersonalSelected
      ? props.defaultPersonalEnvironmentId
      : selectedProject?.environmentId;
  const canOperateTarget = useEnvironmentScope(
    props.open ? (targetEnvironmentId ?? null) : null,
    AuthOrchestrationOperateScope,
  );

  if (!props.open) return null;

  const showProjectPicker = !isEdit && props.fromHome;
  const targetProjectId: ProjectId | null = editingFolder
    ? editingFolder.projectId
    : isPersonalSelected
      ? null
      : (selectedProject?.projectId ?? null);
  const targetProjectKey = editingFolder
    ? editingFolder.projectKey
    : isPersonalSelected
      ? PERSONAL_PROJECT_KEY
      : (selectedProject?.key ?? selectedProjectKey);
  const hasValidTarget = isEdit
    ? true
    : isPersonalSelected
      ? Boolean(props.defaultPersonalEnvironmentId)
      : Boolean(selectedProject);

  const trimmedName = name.trim();
  const trimmedDescription = description.trim();
  const nameValid = isValidSpaceFolderName(trimmedName);
  const descValid = isValidSpaceFolderDescription(trimmedDescription);
  const canSubmit =
    hasValidTarget &&
    Boolean(targetEnvironmentId) &&
    canOperateTarget &&
    nameValid &&
    descValid &&
    !props.submitting;

  const chipActiveBg = isDark ? "#1f2e4f" : "#edf3ff";
  const chipActiveFg = isDark ? "#a9c7ff" : "#1d4298";

  const handleSubmit = () => {
    if (!canSubmit || !targetEnvironmentId) return;
    props.onSubmit({
      environmentId: targetEnvironmentId,
      projectId: targetProjectId,
      projectKey: targetProjectKey,
      name: trimmedName,
      description: trimmedDescription.length > 0 ? trimmedDescription : null,
    });
  };

  return (
    <Sheet
      title={isEdit ? gt`Edit folder` : gt`New folder`}
      headerStyle="centered-close"
      initialDetent={showProjectPicker ? 0.68 : 0.52}
      dismissDisabled={props.submitting}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-4 px-4 pt-2 pb-8"
      >
        {!showProjectPicker && props.destinationLabel ? (
          <AppText numberOfLines={1} className="text-xs text-foreground-muted">
            {props.destinationLabel}
          </AppText>
        ) : null}

        {showProjectPicker ? (
          <View className="gap-1.5">
            <AppText className="text-xs font-t3-medium text-foreground-muted">
              {gt`Project`}
            </AppText>
            <View className="flex-row flex-wrap gap-1.5">
              {props.projects.map((project) => {
                const selected = selectedProjectKey === project.key;
                return (
                  <Pressable
                    key={project.key}
                    testID={`space-folder-project-${project.projectId}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setSelectedProjectKey(project.key)}
                    style={{
                      minHeight: 38,
                      paddingHorizontal: 10,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: selected ? "#345fbc" : colors["--color-border"],
                      backgroundColor: selected ? chipActiveBg : colors["--color-subtle"],
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 7,
                    }}
                  >
                    <ProjectFavicon
                      environmentId={project.environmentId}
                      projectTitle={project.title}
                      workspaceRoot={project.workspaceRoot}
                      faviconPath={project.faviconPath}
                      projectIcon={project.projectIcon}
                      size={18}
                    />
                    <AppText
                      numberOfLines={1}
                      style={selected ? { color: chipActiveFg } : undefined}
                      className={
                        selected
                          ? "max-w-[160px] text-[13px] font-t3-semibold"
                          : "max-w-[160px] text-[13px] font-t3-normal text-foreground-muted"
                      }
                    >
                      {project.title}
                    </AppText>
                  </Pressable>
                );
              })}

              <Pressable
                testID="space-folder-project-personal"
                accessibilityRole="radio"
                accessibilityState={{ checked: selectedProjectKey === PERSONAL_PROJECT_KEY }}
                onPress={() => setSelectedProjectKey(PERSONAL_PROJECT_KEY)}
                style={{
                  minHeight: 38,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor:
                    selectedProjectKey === PERSONAL_PROJECT_KEY
                      ? "#345fbc"
                      : colors["--color-border"],
                  backgroundColor:
                    selectedProjectKey === PERSONAL_PROJECT_KEY
                      ? chipActiveBg
                      : colors["--color-subtle"],
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                }}
              >
                <SpaceCollectionIcon size={18} />
                <AppText
                  numberOfLines={1}
                  style={
                    selectedProjectKey === PERSONAL_PROJECT_KEY
                      ? { color: chipActiveFg }
                      : undefined
                  }
                  className={
                    selectedProjectKey === PERSONAL_PROJECT_KEY
                      ? "text-[13px] font-t3-semibold"
                      : "text-[13px] font-t3-normal text-foreground-muted"
                  }
                >
                  {gt`Uncategorized`}
                </AppText>
              </Pressable>
            </View>
            <AppText className="text-xs text-foreground-muted">
              {gt`Defaults to your last-used project. Inside a project folder, folders are created directly in place.`}
            </AppText>
          </View>
        ) : null}

        <View className="gap-1.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {gt`Folder name`}
          </AppText>
          <TextInput
            testID="space-folder-name-input"
            value={name}
            onChangeText={setName}
            placeholder={gt`e.g. Website Redesign`}
            placeholderTextColor={colors["--color-foreground-muted"]}
            maxLength={SPACE_FOLDER_NAME_MAX_LENGTH}
            autoFocus
            returnKeyType="next"
            editable={!props.submitting}
            style={{
              minHeight: 44,
              borderRadius: 10,
              borderWidth: 1.5,
              borderColor:
                trimmedName.length > 0 && !nameValid
                  ? colors["--color-danger-foreground"]
                  : "#345fbc",
              backgroundColor: colors["--color-card"],
              color: colors["--color-foreground"],
              paddingHorizontal: 12,
              fontSize: 15,
            }}
          />
        </View>

        <View className="gap-1.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {gt`Short description (optional)`}
          </AppText>
          <TextInput
            testID="space-folder-description-input"
            value={description}
            onChangeText={setDescription}
            placeholder={gt`Describe what belongs in this folder…`}
            placeholderTextColor={colors["--color-foreground-muted"]}
            maxLength={SPACE_FOLDER_DESCRIPTION_MAX_LENGTH}
            returnKeyType="done"
            editable={!props.submitting}
            onSubmitEditing={handleSubmit}
            style={{
              minHeight: 44,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors["--color-border"],
              backgroundColor: colors["--color-card"],
              color: colors["--color-foreground"],
              paddingHorizontal: 12,
              fontSize: 14,
            }}
          />
          {props.error ? (
            <AppText className="text-xs text-danger-foreground">{props.error}</AppText>
          ) : null}
        </View>

        <View className="flex-row items-center justify-end gap-2.5 pt-2">
          <Button
            label={gt`Cancel`}
            tone="text"
            disabled={props.submitting}
            onPress={props.onClose}
          />
          <View testID="space-folder-form-submit">
            <Button
              label={isEdit ? gt`Save` : gt`Create`}
              loading={props.submitting}
              disabled={!canSubmit}
              onPress={handleSubmit}
            />
          </View>
        </View>
      </ScrollView>
    </Sheet>
  );
}
