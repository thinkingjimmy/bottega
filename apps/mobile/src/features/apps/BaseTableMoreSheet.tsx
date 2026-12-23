/**
 * [INPUT]: Active Base table menu state, navigation pin state, action dispatcher, and close callback.
 * [OUTPUT]: A cross-platform native FormSheet presenting table description and grouped table actions.
 * [POS]: Replaces Base's WebView MobileMoreSheet on iOS and Android with Bottega's native Sheet and Inset Grouped rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useNavigation } from "@react-navigation/native";
import type { BaseMenuAction } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import {
  resolveBaseTableMoreInitialDetent,
  resolveBaseTableMoreModel,
  type BaseTableMenu,
  type BaseTableMoreActionRow,
  type BaseTableMorePinState,
} from "./baseTableMore.logic";
import { IOS_SETTINGS_GROUP_RADIUS, IosSettingsStyleContext } from "./settings/iosSettingsStyle";
import { createSheetDismissCoordinator } from "./workspace/thread-details/threadDetailsSheet.logic";

export interface BaseTableMoreSheetProps {
  readonly menu: BaseTableMenu;
  readonly pin: BaseTableMorePinState;
  readonly onTogglePin?: (() => void) | undefined;
  readonly onMoveToFolder?: (() => void) | undefined;
  readonly onAction: (action: BaseMenuAction) => void;
  readonly onClose: () => void;
}

const TABLE_ACTION_ICON: Readonly<Record<BaseTableMoreActionRow["action"], AppSymbolName>> = {
  "column-stats": "sum",
  "rename-table": "pencil",
  "import-csv": "tray.and.arrow.up",
  "export-csv": "tray.and.arrow.down",
};

export function BaseTableMoreSheet(props: BaseTableMoreSheetProps) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { onClose, onAction, onTogglePin, onMoveToFolder } = props;
  const model = resolveBaseTableMoreModel(props.menu, props.pin, {
    canMoveToFolder: Boolean(onMoveToFolder),
  });

  const navigation = useNavigation();
  const [sheetOpen, setSheetOpen] = useState(true);
  const [initialDetent] = useState(() => resolveBaseTableMoreInitialDetent(model));
  const [coordinator] = useState(createSheetDismissCoordinator);

  const select = (action: () => void) => {
    coordinator.schedule(action, () => setSheetOpen(false));
  };
  const handleClosed = () => {
    coordinator.settle(onClose);
  };

  const closeOnBlur = useEffectEvent(onClose);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the native sheet when the hosting route blurs.
  useEffect(() => {
    if (!navigation.isFocused()) {
      closeOnBlur();
      return;
    }
    return navigation.addListener("blur", () => closeOnBlur());
  }, [navigation]);

  const resolveTableActionLabel = (action: BaseTableMoreActionRow["action"]): string => {
    switch (action) {
      case "column-stats":
        return gt`Column statistics`;
      case "rename-table":
        return gt`Rename table`;
      case "import-csv":
        return gt`Import CSV`;
      case "export-csv":
        return gt`Export CSV`;
    }
  };

  return (
    <Sheet
      title={model.title}
      headerStyle="centered-close"
      open={sheetOpen}
      initialDetent={initialDetent}
      onClose={handleClosed}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          testID="base-table-more-sheet"
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-4 px-4 pt-1"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          {model.description ? (
            <ListSection title={gt`Table description`} radius={IOS_SETTINGS_GROUP_RADIUS}>
              <View className="bg-grouped-card px-4 py-3.5">
                <AppText textRole="footnote" selectable className="leading-5 text-foreground">
                  {model.description}
                </AppText>
              </View>
            </ListSection>
          ) : null}

          {model.navigationRows.length > 0 ? (
            <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
              {model.navigationRows.map((row, index) =>
                row.kind === "pin" ? (
                  <ListActionRow
                    key="pin"
                    icon={row.pinned ? "pin.slash" : "pin"}
                    label={row.pinned ? gt`Remove from navigation` : gt`Add to navigation`}
                    separated={index > 0}
                    loading={row.loading}
                    disabled={row.disabled || !onTogglePin}
                    onPress={() => {
                      if (onTogglePin) select(onTogglePin);
                    }}
                  />
                ) : row.kind === "move-to-folder" ? (
                  <ListActionRow
                    key="move-to-folder"
                    icon="folder"
                    label={gt`Move to folder…`}
                    separated={index > 0}
                    disabled={!onMoveToFolder}
                    onPress={() => {
                      if (onMoveToFolder) select(onMoveToFolder);
                    }}
                  />
                ) : (
                  <ListActionRow
                    key={row.action}
                    icon="tablecells"
                    label={gt`Switch table`}
                    separated={index > 0}
                    onPress={() => select(() => onAction(row.action))}
                  />
                ),
              )}
            </ListSection>
          ) : null}

          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {model.tableRows.map((row, index) => (
              <ListActionRow
                key={row.action}
                icon={TABLE_ACTION_ICON[row.action]}
                label={resolveTableActionLabel(row.action)}
                separated={index > 0}
                loading={row.loading}
                disabled={row.disabled}
                onPress={() => select(() => onAction(row.action))}
              />
            ))}
          </ListSection>

          {model.destructiveRow ? (
            <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
              <ListActionRow
                icon="trash"
                label={gt`Delete table`}
                tone="danger"
                disabled={model.destructiveRow.disabled}
                onPress={() => select(() => onAction("delete-table"))}
              />
            </ListSection>
          ) : null}
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}
