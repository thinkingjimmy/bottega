/**
 * [INPUT]: Creation kind ("design" | "slides"), connected projects, all Space items, optional folder default Design System, and submit/close callbacks.
 * [OUTPUT]: Mobile Create Design / Slides bottom sheet with optional title, Project selector at Space Home, and optional Design System selection.
 * [POS]: Opened when creating Design or Slides from SpaceScreen quick row or SpaceCreateSheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { SpaceCreationIcon, SpaceCollectionIcon } from "./SpaceArtwork";
import { useSpaceLabels } from "./SpaceLabels";
import {
  getCompatibleDesignSystems,
  type ResolvedMobileFolderDesignSystem,
} from "./spaceFolders.logic";
import { PERSONAL_PROJECT_KEY, spaceTilePalette } from "./spaceScreen.logic";
import type { SpaceItem, SpaceProjectOption } from "./spaceTypes";

export type DesignSystemCreationKind = "design" | "slides";

type DesignSystemSelection =
  | { readonly kind: "inherit" }
  | { readonly kind: "none" }
  | { readonly kind: "explicit"; readonly artifactId: string };

export interface SpaceCreateArtifactSubmitInput {
  readonly artifactType: DesignSystemCreationKind;
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly projectKey: string;
  readonly title?: string;
  /** `undefined` leaves folder default/inheritance intact; `null` explicitly opts out; string selects a specific DS. */
  readonly designSystemId?: string | null;
}

export function SpaceCreateArtifactSheet(props: {
  readonly open: boolean;
  readonly kind: DesignSystemCreationKind;
  readonly fromHome: boolean;
  readonly destinationLabel?: string;
  readonly projects: readonly SpaceProjectOption[];
  readonly allItems: readonly SpaceItem[];
  readonly initialProjectKey: string;
  readonly defaultPersonalEnvironmentId?: EnvironmentId;
  readonly resolvedFolderDefault: ResolvedMobileFolderDesignSystem | null;
  readonly submitting: boolean;
  readonly error?: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: SpaceCreateArtifactSubmitInput) => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  const [selectedProjectKey, setSelectedProjectKey] = useState<string>(props.initialProjectKey);
  const [title, setTitle] = useState<string>("");
  const [dsSelection, setDsSelection] = useState<DesignSystemSelection>({ kind: "inherit" });

  if (!props.open) return null;

  const palette = spaceTilePalette(props.kind, isDark);
  const isPersonalSelected = selectedProjectKey === PERSONAL_PROJECT_KEY;
  const selectedProject = isPersonalSelected
    ? undefined
    : props.projects.find((project) => project.key === selectedProjectKey);
  const targetEnvironmentId = isPersonalSelected
    ? props.defaultPersonalEnvironmentId
    : selectedProject?.environmentId;
  const targetProjectId: ProjectId | null = isPersonalSelected
    ? null
    : (selectedProject?.projectId ?? null);
  const targetProjectKey = isPersonalSelected
    ? PERSONAL_PROJECT_KEY
    : (selectedProject?.key ?? selectedProjectKey);
  const hasValidTarget = isPersonalSelected
    ? Boolean(props.defaultPersonalEnvironmentId)
    : Boolean(selectedProject);

  const compatibleSystems = targetEnvironmentId
    ? getCompatibleDesignSystems({
        items: props.allItems,
        environmentId: targetEnvironmentId,
        projectId: targetProjectId,
      })
    : [];

  const inheritedDsId =
    !props.fromHome &&
    props.resolvedFolderDefault !== null &&
    compatibleSystems.some(
      (entry) => entry.artifactId === props.resolvedFolderDefault?.designSystem.artifactId,
    )
      ? props.resolvedFolderDefault.designSystem.artifactId
      : null;

  const displayedSelectedDsId =
    dsSelection.kind === "none"
      ? null
      : dsSelection.kind === "explicit"
        ? compatibleSystems.some((entry) => entry.artifactId === dsSelection.artifactId)
          ? dsSelection.artifactId
          : null
        : inheritedDsId;

  const matchesFolderDefault =
    dsSelection.kind === "inherit" &&
    props.resolvedFolderDefault !== null &&
    displayedSelectedDsId === props.resolvedFolderDefault.designSystem.artifactId;

  const dsCaption = matchesFolderDefault
    ? props.resolvedFolderDefault.source === "folder"
      ? gt`Pre-selected from "${{ folder: props.resolvedFolderDefault.sourceFolder.name }}"; change anytime`
      : gt`Inherited from "${{ folder: props.resolvedFolderDefault.sourceFolder.name }}"; change anytime`
    : gt`Pick a design system from this project or Uncategorized`;

  const chipActiveBg = isDark ? "#1f2e4f" : "#edf3ff";
  const chipActiveFg = isDark ? "#a9c7ff" : "#1d4298";
  const dsHighlightFg = isDark ? "#fcd34d" : "#865400";

  const sheetTitle = props.kind === "design" ? gt`New Design` : gt`New Slides`;
  const titlePlaceholder = props.kind === "design" ? gt`Untitled Design` : gt`Untitled Slides`;

  const canSubmit = hasValidTarget && Boolean(targetEnvironmentId) && !props.submitting;

  const handleSelectProject = (nextProjectKey: string) => {
    setSelectedProjectKey(nextProjectKey);
    if (dsSelection.kind !== "explicit") return;
    const nextIsPersonal = nextProjectKey === PERSONAL_PROJECT_KEY;
    const nextProject = nextIsPersonal
      ? undefined
      : props.projects.find((project) => project.key === nextProjectKey);
    const nextEnvId = nextIsPersonal
      ? props.defaultPersonalEnvironmentId
      : nextProject?.environmentId;
    if (!nextEnvId) {
      setDsSelection({ kind: "inherit" });
      return;
    }
    const nextCompatible = getCompatibleDesignSystems({
      items: props.allItems,
      environmentId: nextEnvId,
      projectId: nextIsPersonal ? null : (nextProject?.projectId ?? null),
    });
    if (!nextCompatible.some((entry) => entry.artifactId === dsSelection.artifactId)) {
      setDsSelection({ kind: "inherit" });
    }
  };

  const handleSubmit = () => {
    if (!canSubmit || !targetEnvironmentId) return;
    const trimmedTitle = title.trim();
    const submittedDesignSystemId: string | null | undefined =
      dsSelection.kind === "inherit"
        ? undefined
        : dsSelection.kind === "none"
          ? null
          : displayedSelectedDsId;
    props.onSubmit({
      artifactType: props.kind,
      environmentId: targetEnvironmentId,
      ...(targetProjectId ? { projectId: targetProjectId } : {}),
      projectKey: targetProjectKey,
      ...(trimmedTitle.length > 0 ? { title: trimmedTitle } : {}),
      ...(submittedDesignSystemId !== undefined ? { designSystemId: submittedDesignSystemId } : {}),
    });
  };

  return (
    <Sheet
      title={sheetTitle}
      headerStyle="centered-close"
      initialDetent={props.fromHome ? 0.74 : 0.66}
      dismissDisabled={props.submitting}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-4 px-4 pt-2 pb-8"
      >
        {/* Header badge */}
        <View className="flex-row items-center gap-2.5">
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: palette.wash,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <SpaceCreationIcon kind={props.kind} size={19} color={palette.ink} />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText className="text-[15px] font-t3-semibold text-foreground">
              {kindLabel(props.kind)}
            </AppText>
            {!props.fromHome && props.destinationLabel ? (
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {props.destinationLabel}
              </AppText>
            ) : null}
          </View>
        </View>

        {/* Project selector at Space Home */}
        {props.fromHome ? (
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
                    testID={`space-create-artifact-project-${project.projectId}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => handleSelectProject(project.key)}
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
                testID="space-create-artifact-project-personal"
                accessibilityRole="radio"
                accessibilityState={{ checked: selectedProjectKey === PERSONAL_PROJECT_KEY }}
                onPress={() => handleSelectProject(PERSONAL_PROJECT_KEY)}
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
          </View>
        ) : null}

        {/* Optional title */}
        <View className="gap-1.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Title`}</AppText>
          <TextInput
            testID="space-create-artifact-title-input"
            value={title}
            onChangeText={setTitle}
            placeholder={titlePlaceholder}
            placeholderTextColor={colors["--color-foreground-muted"]}
            maxLength={200}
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
              fontSize: 15,
            }}
          />
        </View>

        {/* Optional Design System selection */}
        <View className="gap-2">
          <View className="gap-0.5">
            <AppText className="text-xs font-t3-medium text-foreground-muted">
              {gt`Design system (optional)`}
            </AppText>
            <AppText
              style={matchesFolderDefault ? { color: dsHighlightFg } : undefined}
              className={
                matchesFolderDefault ? "text-xs font-t3-medium" : "text-xs text-foreground-muted"
              }
            >
              {dsCaption}
            </AppText>
          </View>

          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            <Pressable
              testID="space-create-artifact-ds-none"
              accessibilityRole="radio"
              accessibilityState={{ checked: displayedSelectedDsId === null }}
              onPress={() => setDsSelection({ kind: "none" })}
              className="min-h-[54px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
              style={
                displayedSelectedDsId === null
                  ? { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }
                  : undefined
              }
            >
              <View className="min-w-0 flex-1 gap-0.5">
                <AppText className="text-sm font-t3-semibold text-foreground">{gt`None`}</AppText>
                <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                  {gt`Start blank or use a style preset`}
                </AppText>
              </View>
              {displayedSelectedDsId === null ? (
                <SymbolView
                  name="checkmark"
                  size={15}
                  tintColorClassName="accent-foreground"
                  type="monochrome"
                />
              ) : null}
            </Pressable>

            {compatibleSystems.map((ds) => {
              const selected = displayedSelectedDsId === ds.artifactId;
              const dsPalette = spaceTilePalette("design-system", isDark);
              return (
                <Pressable
                  key={ds.key}
                  testID={`space-create-artifact-ds-${ds.artifactId}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setDsSelection({ kind: "explicit", artifactId: ds.artifactId })}
                  className="min-h-[54px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
                  style={
                    selected
                      ? { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }
                      : undefined
                  }
                >
                  <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                    <View
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        backgroundColor: dsPalette.wash,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <SpaceCreationIcon kind="design-system" size={15} color={dsPalette.ink} />
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5">
                      <AppText
                        numberOfLines={1}
                        className="text-sm font-t3-semibold text-foreground"
                      >
                        {ds.title}
                      </AppText>
                      <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                        {ds.projectId
                          ? (selectedProject?.title ?? ds.projectName)
                          : gt`Uncategorized`}
                      </AppText>
                    </View>
                  </View>
                  {selected ? (
                    <SymbolView
                      name="checkmark"
                      size={15}
                      tintColorClassName="accent-foreground"
                      type="monochrome"
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {props.error ? (
            <AppText className="text-xs text-danger-foreground">{props.error}</AppText>
          ) : null}
        </View>

        <View className="flex-row items-center justify-end gap-2.5 pt-1">
          <Button
            label={gt`Cancel`}
            tone="text"
            disabled={props.submitting}
            onPress={props.onClose}
          />
          <View testID="space-create-artifact-submit">
            <Button
              label={gt`Create`}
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
