/**
 * [INPUT]: Available connected projects, default project selection, submission callback, and theme.
 * [OUTPUT]: Minimal Create Base Table bottom sheet (project picker, table name, optional pin toggle; no templates).
 * [POS]: Triggered when tapping the Base tile in SpaceScreen or SpaceCreateSheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { SpaceCreationIcon } from "./SpaceArtwork";
import { isValidBaseTableName, spaceTilePalette } from "./spaceScreen.logic";
import type { SpaceProjectOption } from "./spaceTypes";

export function SpaceCreateBaseSheet(props: {
  readonly open: boolean;
  readonly projects: readonly SpaceProjectOption[];
  readonly initialProjectKey?: string;
  readonly lockedProjectKey?: string;
  readonly destinationLabel?: string;
  readonly submitting: boolean;
  readonly error?: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly project: SpaceProjectOption;
    readonly tableName: string;
    readonly pin: boolean;
  }) => void;
}) {
  const gt = useGT();
  const { colorScheme, colors } = useControlTheme();
  const isDark = colorScheme === "dark";
  const palette = spaceTilePalette("base", isDark);

  const initialProject = props.lockedProjectKey
    ? props.projects.find((project) => project.key === props.lockedProjectKey)
    : props.initialProjectKey
      ? props.projects.find((project) => project.key === props.initialProjectKey)
      : props.projects[0];
  const [selectedProjectKey, setSelectedProjectKey] = useState<string>(
    props.lockedProjectKey ?? props.initialProjectKey ?? initialProject?.key ?? "",
  );
  const [tableName, setTableName] = useState("");
  const [pin, setPin] = useState(false);

  if (!props.open) return null;

  const activeProject = props.lockedProjectKey
    ? props.projects.find((project) => project.key === props.lockedProjectKey)
    : props.projects.find((project) => project.key === selectedProjectKey);
  const trimmedName = tableName.trim();
  const nameValid = isValidBaseTableName(trimmedName);
  const canSubmit = Boolean(activeProject) && nameValid && !props.submitting;

  const chipActiveBg = isDark ? "#1f2e4f" : "#edf3ff";
  const chipActiveFg = isDark ? "#a9c7ff" : "#1d4298";

  const handleSubmit = () => {
    if (!activeProject || !nameValid || props.submitting) return;
    props.onSubmit({ project: activeProject, tableName: trimmedName, pin });
  };

  return (
    <Sheet
      title={gt`New Base table`}
      headerStyle="centered-close"
      initialDetent={0.58}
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
            <SpaceCreationIcon kind="base" size={19} color={palette.ink} />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText className="text-[15px] font-t3-semibold text-foreground">
              {gt`New Base table`}
            </AppText>
            {props.destinationLabel ? (
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {props.destinationLabel}
              </AppText>
            ) : null}
          </View>
        </View>

        {/* Project picker (omitted when creating directly inside a project or folder) */}
        {!props.lockedProjectKey ? (
          <View className="gap-1.5">
            <AppText className="text-xs font-t3-medium text-foreground-muted">{gt`Project`}</AppText>
            {props.projects.length > 0 ? (
              <View className="flex-row flex-wrap gap-1.5">
                {props.projects.map((project) => {
                  const selected = activeProject?.key === project.key;
                  return (
                    <Pressable
                      key={project.key}
                      testID={`space-create-base-project-${project.projectId}`}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setSelectedProjectKey(project.key)}
                      style={{
                        minHeight: 36,
                        paddingHorizontal: 12,
                        borderRadius: 9,
                        borderWidth: 1,
                        borderColor: selected ? "#345fbc" : colors["--color-border"],
                        backgroundColor: selected ? chipActiveBg : colors["--color-subtle"],
                        justifyContent: "center",
                      }}
                    >
                      <AppText
                        style={selected ? { color: chipActiveFg } : undefined}
                        className={
                          selected
                            ? "text-[13px] font-t3-semibold"
                            : "text-[13px] font-t3-normal text-foreground-muted"
                        }
                      >
                        {project.title}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <AppText className="text-[13px] text-foreground-muted">
                {gt`Connect a host with a project first.`}
              </AppText>
            )}
          </View>
        ) : null}

        {/* Table name */}
        <View className="gap-1.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {gt`Table name`}
          </AppText>
          <TextInput
            testID="space-create-base-name-input"
            value={tableName}
            onChangeText={setTableName}
            placeholder={gt`Enter a table name`}
            placeholderTextColor={colors["--color-foreground-muted"]}
            autoFocus
            returnKeyType="done"
            editable={!props.submitting}
            onSubmitEditing={handleSubmit}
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
          {trimmedName.length > 0 && !nameValid ? (
            <AppText className="text-xs text-danger-foreground">
              {gt`Table names cannot start with sqlite_, _bottega_, or _base_.`}
            </AppText>
          ) : null}
          {props.error ? (
            <AppText className="text-xs text-danger-foreground">{props.error}</AppText>
          ) : null}
        </View>

        {/* Optional pin toggle */}
        <View className="min-h-[44px] flex-row items-center justify-between pt-1">
          <AppText className="text-sm text-foreground">{gt`Also pin to sidebar`}</AppText>
          <ThemedSwitch
            accessibilityLabel={gt`Also pin to sidebar`}
            value={pin}
            disabled={props.submitting}
            onValueChange={setPin}
          />
        </View>

        {/* Actions */}
        <View className="flex-row items-center justify-end gap-2.5 pt-2">
          <Button
            label={gt`Cancel`}
            tone="text"
            disabled={props.submitting}
            onPress={props.onClose}
          />
          <View testID="space-create-base-submit">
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
