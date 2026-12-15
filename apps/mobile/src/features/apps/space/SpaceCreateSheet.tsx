/**
 * [INPUT]: Sheet visibility, theme color scheme, and creation/chat callbacks.
 * [OUTPUT]: Full 3x3 mobile create bottom sheet displaying Base and all 8 Open Artifact types.
 * [POS]: Opened from the Space header "+" action or the "More" / "All 9" controls in the quick-create row.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { OpenArtifactTypeId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { SpaceCreationTileArtwork } from "./SpaceArtwork";
import { useSpaceLabels } from "./SpaceLabels";
import { SPACE_ALL_CREATION_KINDS, type SpaceCreationKind } from "./spaceTypes";

const TILE_ROWS: ReadonlyArray<readonly SpaceCreationKind[]> = [
  SPACE_ALL_CREATION_KINDS.slice(0, 3),
  SPACE_ALL_CREATION_KINDS.slice(3, 6),
  SPACE_ALL_CREATION_KINDS.slice(6, 9),
];

export function SpaceCreateSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSelectKind: (kind: SpaceCreationKind) => void;
  readonly onStartArtifactFromChat: (kind: OpenArtifactTypeId) => void;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const { kindLabel } = useSpaceLabels();
  const isDark = colorScheme === "dark";

  if (!props.open) return null;

  return (
    <Sheet
      title={gt`Create`}
      headerStyle="centered-close"
      initialDetent={0.58}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-3.5 px-4 pt-2 pb-8"
      >
        {TILE_ROWS.map((row) => (
          <View key={row.join("-")} className="flex-row gap-2.5">
            {row.map((kind) => {
              const label = kindLabel(kind);
              const isArtifact = kind !== "base";
              return (
                <Pressable
                  key={kind}
                  testID={`space-create-sheet-tile-${kind}`}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityHint={isArtifact ? gt`Long press to start from chat` : undefined}
                  onPress={() => {
                    props.onClose();
                    props.onSelectKind(kind);
                  }}
                  onLongPress={
                    isArtifact
                      ? () => {
                          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
                            () => undefined,
                          );
                          props.onClose();
                          props.onStartArtifactFromChat(kind);
                        }
                      : undefined
                  }
                  className="flex-1 gap-1.5 active:opacity-75"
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
