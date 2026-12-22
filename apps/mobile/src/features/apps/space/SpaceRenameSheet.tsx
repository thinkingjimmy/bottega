/**
 * [INPUT]: Target Space item, submission state, and rename callbacks.
 * [OUTPUT]: Cross-platform rename bottom sheet for Base tables and Open Artifact works.
 * [POS]: Invoked from SpaceScreen card context menus on both iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useIsMobileProjectWriteLockedByMove } from "../projectMove/mobileProjectMoveStore";
import { isValidBaseTableName } from "./spaceScreen.logic";
import type { SpaceItem } from "./spaceTypes";

export function SpaceRenameSheet(props: {
  readonly item: SpaceItem | null;
  readonly submitting: boolean;
  readonly error?: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (item: SpaceItem, nextTitle: string) => void;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const [value, setValue] = useState(props.item?.title ?? "");
  const writeLockedByMove = useIsMobileProjectWriteLockedByMove(
    props.item?.environmentId,
    props.item?.projectId ?? null,
  );

  if (!props.item) return null;

  const trimmed = value.trim();
  const valid = props.item.kind === "base" ? isValidBaseTableName(trimmed) : trimmed.length > 0;
  const canSubmit = valid && !props.submitting && !writeLockedByMove;

  const handleSubmit = () => {
    if (!props.item || !canSubmit) return;
    props.onSubmit(props.item, trimmed);
  };

  return (
    <Sheet
      title={gt`Rename`}
      headerStyle="centered-close"
      initialDetent={0.38}
      dismissDisabled={props.submitting}
      onClose={props.onClose}
    >
      <View className="gap-4 px-4 pt-2 pb-8">
        <View className="gap-1.5">
          <TextInput
            testID="space-rename-input"
            value={value}
            onChangeText={setValue}
            placeholder={gt`Enter a new name`}
            placeholderTextColor={colors["--color-foreground-muted"]}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            editable={!props.submitting && !writeLockedByMove}
            onSubmitEditing={handleSubmit}
            style={{
              minHeight: 44,
              borderRadius: 10,
              borderWidth: 1.5,
              borderColor:
                trimmed.length > 0 && !valid ? colors["--color-danger-foreground"] : "#345fbc",
              backgroundColor: colors["--color-card"],
              color: colors["--color-foreground"],
              paddingHorizontal: 12,
              fontSize: 15,
            }}
          />
          {props.item.kind === "base" && trimmed.length > 0 && !valid ? (
            <AppText className="text-xs text-danger-foreground">
              {gt`Table names cannot start with sqlite_, _bottega_, or _base_.`}
            </AppText>
          ) : null}
          {props.error ? (
            <AppText className="text-xs text-danger-foreground">{props.error}</AppText>
          ) : null}
        </View>

        <View className="flex-row items-center justify-end gap-2.5">
          <Button
            label={gt`Cancel`}
            tone="text"
            disabled={props.submitting}
            onPress={props.onClose}
          />
          <View testID="space-rename-submit">
            <Button
              label={gt`Save`}
              loading={props.submitting}
              disabled={!canSubmit}
              onPress={handleSubmit}
            />
          </View>
        </View>
      </View>
    </Sheet>
  );
}
