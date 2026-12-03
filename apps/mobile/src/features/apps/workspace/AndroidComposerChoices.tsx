/**
 * [INPUT]: Composer actions, permissions, workspace layout, and sheet selection lifecycle.
 * [OUTPUT]: Android attachment and creation sheets, and mobile runtime permission controls.
 * [POS]: Connects draft and existing-thread composers to their platform's pickers.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RuntimeMode } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { FormSheet } from "react-native-screens";
import { useResolveClassNames } from "uniwind";
import { ComposerInlineControl } from "../../../components/ComposerToolbar";
import { AndroidAnchoredMenu } from "../../../components/ui/AndroidAnchoredMenu.android";
import { AppText } from "../../../components/ui/AppText";
import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { Menu } from "../../../components/ui/Menu";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import type { RuntimeModeChoice } from "../../threads/thread-settings-options";
import { useAndroidSheetSelection } from "./AndroidPickerOverlay";

export function AndroidComposerChoiceSheet(props: {
  readonly title: string;
  readonly choices: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly detail?: string | undefined;
    readonly icon?: AppSymbolName | undefined;
    readonly selected?: boolean | undefined;
    readonly disabled?: boolean | undefined;
  }>;
  readonly onSelect: (id: string) => void;
  readonly onClose: () => void;
}) {
  const selection = useAndroidSheetSelection(props.onSelect, props.onClose);
  return (
    <Sheet androidOpen={selection.open} title={props.title} onClose={selection.finish}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-1 px-3 pb-6">
        {props.choices.map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            accessibilityState={{
              selected: choice.selected === true,
              disabled: choice.disabled === true,
            }}
            disabled={choice.disabled}
            className={cn(
              "min-h-12 flex-row items-center gap-2.5 rounded-xl px-3 py-2",
              choice.selected && "bg-subtle",
              choice.disabled && "opacity-45",
            )}
            onPress={() => selection.select(choice.id)}
          >
            {choice.icon ? (
              <SymbolView name={choice.icon} size={18} tintColorClassName="accent-icon" />
            ) : null}
            <View className="min-w-0 flex-1">
              <AppText className="text-sm font-t3-medium text-foreground">{choice.title}</AppText>
              {choice.detail ? (
                <AppText className="text-xs text-foreground-muted">{choice.detail}</AppText>
              ) : null}
            </View>
            {choice.selected ? (
              <SymbolView name="checkmark" size={16} tintColorClassName="accent-icon" />
            ) : null}
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

type AddSheetAction = {
  readonly id: string;
  readonly title: string;
  readonly icon: AppSymbolName;
  readonly divider?: boolean;
};

function AddSheetRow(props: {
  readonly title: string;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
  readonly opensPage?: boolean;
  readonly back?: boolean;
}) {
  const gt = useGT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.back ? gt("Back") : props.title}
      className="min-h-[48px] flex-row items-center gap-3 rounded-lg px-3 py-2 active:bg-subtle"
      onPress={props.onPress}
    >
      <SymbolView name={props.icon} size={18} tintColorClassName="accent-icon-muted" />
      <AppText className={cn("min-w-0 flex-1 text-base", props.back && "font-t3-semibold")}>
        {props.title}
      </AppText>
      {props.opensPage ? (
        <SymbolView name="chevron.right" size={16} tintColorClassName="accent-icon-muted" />
      ) : null}
    </Pressable>
  );
}

export function AndroidComposerAddSheet(props: {
  readonly attachments: readonly AddSheetAction[];
  readonly creation: readonly AddSheetAction[];
  readonly canSketch: boolean;
  readonly onSelect: (id: string) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { height } = useWindowDimensions();
  const containerStyle = useResolveClassNames("bg-sheet-solid");
  const [page, setPage] = useState<"main" | "attachments" | "create">("main");
  const selection = useAndroidSheetSelection(props.onSelect, props.onClose);
  const addAttachment = gt("Add attachment");
  const create = gt("Create");
  const nestedActions = page === "create" ? props.creation : props.attachments;
  const openAttachment = () => {
    if (props.attachments.length > 1) setPage("attachments");
    else if (props.attachments[0]) selection.select(props.attachments[0].id);
  };

  return (
    <FormSheet
      isOpen={selection.open}
      detents="fitToContents"
      preferredCornerRadius={24}
      nativeContainerStyle={containerStyle}
      onDismiss={selection.finish}
      onNativeDismiss={selection.finish}
    >
      <BottomSheetContext value>
        <View collapsable={false} className="bg-sheet-solid pb-3 pt-1.5">
          <View pointerEvents="none" className="mb-2 h-1 w-8 self-center rounded-full bg-border" />
          {page === "main" ? null : (
            <View className="px-3">
              <AddSheetRow
                back
                title={page === "create" ? create : addAttachment}
                icon="chevron.left"
                onPress={() => setPage("main")}
              />
            </View>
          )}
          <ScrollView
            key={page}
            nestedScrollEnabled
            className="grow-0 shrink"
            style={{ maxHeight: height * 0.74 }}
            contentContainerClassName="px-3"
            keyboardShouldPersistTaps="handled"
          >
            {page === "main" ? (
              <>
                <AddSheetRow title={addAttachment} icon="paperclip" onPress={openAttachment} />
                {props.canSketch ? (
                  <AddSheetRow
                    title={gt("Sketch")}
                    icon="pencil"
                    onPress={() => selection.select("sketch")}
                  />
                ) : null}
                {props.creation.length > 0 ? (
                  <>
                    <View className="mx-3 my-1 h-px bg-border-subtle" />
                    <AddSheetRow
                      opensPage
                      title={create}
                      icon="plus"
                      onPress={() => setPage("create")}
                    />
                  </>
                ) : null}
              </>
            ) : (
              nestedActions.map((action) => (
                <View key={action.id}>
                  {action.divider ? <View className="mx-3 my-1 h-px bg-border-subtle" /> : null}
                  <AddSheetRow
                    title={action.title}
                    icon={action.icon}
                    onPress={() => selection.select(action.id)}
                  />
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </BottomSheetContext>
    </FormSheet>
  );
}

const RUNTIME_ICONS = {
  "approval-required": "lock",
  "auto-accept-edits": "pencil",
  auto: "checkmark.shield",
  "full-access": "shield.slash",
} satisfies Record<RuntimeMode, AppSymbolName>;

export function ComposerRuntimeControl(props: {
  readonly mode: RuntimeMode;
  readonly choices: ReadonlyArray<RuntimeModeChoice>;
  readonly disabled: boolean;
  readonly iconOnly: boolean;
  readonly showChevron?: boolean;
  readonly onSelect: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { layout } = useAdaptiveWorkspaceLayout();
  const [sheetOpen, setSheetOpen] = useState(false);
  if (sheetOpen && (props.disabled || layout.usesSplitView)) {
    setSheetOpen(false);
  }

  const title = gt("Runtime", { $context: "agent permission mode setting" });
  const choices = props.choices.map((choice) => ({
    id: choice.mode,
    title: m(choice.label),
    detail: choice.disabledReason ?? m(choice.description),
    icon: RUNTIME_ICONS[choice.mode],
    selected: choice.mode === props.mode,
    disabled: choice.disabledReason !== undefined,
  }));
  const selectedLabel = choices.find((choice) => choice.selected)?.title ?? title;
  const selectMode = (id: string) => {
    const choice = choices.find((choice) => choice.id === id);
    if (choice && !choice.disabled) props.onSelect(choice.id);
  };
  const control = (onPress?: () => void) => (
    <ComposerInlineControl
      accessibilityLabel={`${title}, ${selectedLabel}`}
      icon={RUNTIME_ICONS[props.mode]}
      label={selectedLabel}
      iconOnly={props.iconOnly}
      showChevron={props.showChevron}
      disabled={props.disabled}
      {...(onPress ? { onPress } : {})}
    />
  );

  if (props.disabled) return control();

  if (Platform.OS === "android" && !layout.usesSplitView) {
    return (
      <>
        {control(() => setSheetOpen(true))}
        {sheetOpen ? (
          <AndroidComposerChoiceSheet
            title={title}
            choices={choices}
            onSelect={selectMode}
            onClose={() => setSheetOpen(false)}
          />
        ) : null}
      </>
    );
  }

  const menuProps = {
    title,
    actions: choices.map((choice) => ({
      id: choice.id,
      title: choice.title,
      subtitle: choice.detail,
      image: choice.icon,
      state: choice.selected ? ("on" as const) : ("off" as const),
      attributes: { disabled: choice.disabled },
    })),
  };
  const onPressAction = ({ nativeEvent }: { nativeEvent: { event: string } }) =>
    selectMode(nativeEvent.event);
  return Platform.OS === "android" ? (
    <AndroidAnchoredMenu inline {...menuProps} onPressAction={onPressAction}>
      {control}
    </AndroidAnchoredMenu>
  ) : (
    <Menu {...menuProps} onPressAction={onPressAction}>
      {control()}
    </Menu>
  );
}
