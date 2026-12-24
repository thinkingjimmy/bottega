/**
 * [INPUT]: Sheet visibility, optional New Folder action + destination hint, theme color scheme, and creation/chat callbacks.
 * [OUTPUT]: Full 3x3 mobile create bottom sheet with a top New folder row and Base plus all 8 Open Artifact types.
 * [POS]: Opened from the Space floating dock "+" FAB or the "More" / "All 9" controls in the quick-create row.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { createSheetDismissCoordinator } from "../workspace/thread-details/threadDetailsSheet.logic";
import { SpaceCreationTileArtwork } from "./SpaceArtwork";
import { useSpaceLabels } from "./SpaceLabels";
import { SPACE_ALL_CREATION_KINDS, type SpaceCreationKind } from "./spaceTypes";

const TILE_ROWS: ReadonlyArray<readonly SpaceCreationKind[]> = [
  SPACE_ALL_CREATION_KINDS.slice(0, 3),
  SPACE_ALL_CREATION_KINDS.slice(3, 6),
  SPACE_ALL_CREATION_KINDS.slice(6, 9),
];

export interface SpaceCreateSheetProps {
  readonly open: boolean;
  readonly folderDestinationLabel?: string;
  readonly onClose: () => void;
  readonly onCreateFolder?: () => void;
  readonly onSelectKind: (kind: SpaceCreationKind) => void;
  readonly canCreateBase: boolean;
  readonly onStartArtifactFromChat: ((kind: OpenArtifactTypeId) => void) | undefined;
}

export function SpaceCreateSheet(props: SpaceCreateSheetProps) {
  if (!props.open) return null;
  return <SpaceCreateSheetBody {...props} />;
}

function SpaceCreateSheetBody(props: SpaceCreateSheetProps) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";
  const [sheetOpen, setSheetOpen] = useState(true);
  const [coordinator] = useState(createSheetDismissCoordinator);

  const selectAfterDismiss = (action: () => void) => {
    coordinator.schedule(
      () => {
        // Defer one beat so UIKit finishes tearing down the dismissing FormSheet before opening the next one.
        setTimeout(action, 120);
      },
      () => setSheetOpen(false),
    );
  };

  return (
    <Sheet
      title={gt`Create`}
      headerStyle="centered-close"
      open={sheetOpen}
      initialDetent={props.onCreateFolder ? 0.66 : 0.58}
      onClose={() => coordinator.settle(props.onClose)}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-3.5 px-4 pt-2 pb-8"
      >
        {props.onCreateFolder ? (
          <Pressable
            testID="space-create-sheet-new-folder"
            accessibilityRole="button"
            accessibilityLabel={gt`New folder`}
            onPress={() => {
              selectAfterDismiss(() => props.onCreateFolder?.());
            }}
            className="min-h-[48px] flex-row items-center justify-between gap-3 rounded-xl border border-border bg-subtle px-3.5 active:opacity-75"
          >
            <View className="flex-row items-center gap-2.5">
              <SymbolView
                name="folder.badge.plus"
                size={18}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
              <AppText className="text-sm font-t3-semibold text-foreground">
                {gt`New folder`}
              </AppText>
            </View>
            {props.folderDestinationLabel ? (
              <AppText numberOfLines={1} className="max-w-[45%] text-xs text-foreground-muted">
                {props.folderDestinationLabel}
              </AppText>
            ) : null}
          </Pressable>
        ) : null}
        {TILE_ROWS.map((row) => (
          <View key={row.join("-")} className="flex-row gap-2.5">
            {row.map((kind) => {
              const label = kindLabel(kind);
              const chat = kind !== "base" && props.onStartArtifactFromChat;
              const disabled = kind === "base" && !props.canCreateBase;
              return (
                <Pressable
                  key={kind}
                  testID={`space-create-sheet-tile-${kind}`}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  disabled={disabled}
                  accessibilityHint={chat ? gt`Long press to start from chat` : undefined}
                  onPress={() => {
                    selectAfterDismiss(() => props.onSelectKind(kind));
                  }}
                  onLongPress={
                    chat
                      ? () => {
                          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
                            () => undefined,
                          );
                          selectAfterDismiss(() => chat(kind));
                        }
                      : undefined
                  }
                  className="flex-1 gap-1.5 active:opacity-75 disabled:opacity-40"
                >
                  <SpaceCreationTileArtwork kind={kind} isDark={isDark} iconSize={32} radius={14} />
                  <AppText
                    numberOfLines={1}
                    className="pl-0.5 text-[13px] font-t3-medium text-foreground"
                  >
                    {label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}
