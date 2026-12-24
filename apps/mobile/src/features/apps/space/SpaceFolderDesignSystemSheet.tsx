/**
 * [INPUT]: Active Space folder, compatible Design System artifacts, inherited ancestor default, and selection callback.
 * [OUTPUT]: Mobile picker sheet for setting or clearing a folder's optional default Design System.
 * [POS]: Opened from the folder default Design System pill inside a Space user subfolder.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Sheet } from "../../../components/ui/Sheet";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { SpaceCreationIcon } from "./SpaceArtwork";
import type { ResolvedMobileFolderDesignSystem } from "./spaceFolders.logic";
import { spaceTilePalette } from "./spaceScreen.logic";
import type { MobileSpaceFolder, SpaceArtifactItem } from "./spaceTypes";

export function SpaceFolderDesignSystemSheet(props: {
  readonly open: boolean;
  readonly folder: MobileSpaceFolder | null;
  readonly projectTitle: string;
  readonly compatibleSystems: readonly SpaceArtifactItem[];
  readonly inheritedDefault: ResolvedMobileFolderDesignSystem | null;
  readonly saving: boolean;
  readonly onClose: () => void;
  readonly onSelect: (designSystemId: string | null) => void;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const isDark = colorScheme === "dark";

  if (!props.open || !props.folder) return null;

  const currentDirectId = props.folder.defaultDesignSystemId;
  const dsPalette = spaceTilePalette("design-system", isDark);

  return (
    <Sheet
      title={gt`Folder design system`}
      headerStyle="centered-close"
      initialDetent={0.56}
      dismissDisabled={props.saving}
      onClose={props.onClose}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-3.5 px-4 pt-2 pb-8"
      >
        <AppText className="text-xs text-foreground-muted">
          {gt`Optional default Design System pre-selected when creating Design or Slides inside "${{ folder: props.folder.name }}". Subfolders inherit this default unless overridden.`}
        </AppText>

        <View className="overflow-hidden rounded-2xl border border-border bg-surface">
          <Pressable
            testID="space-folder-ds-option-none"
            accessibilityRole="radio"
            accessibilityState={{ checked: currentDirectId === null }}
            disabled={props.saving}
            onPress={() => props.onSelect(null)}
            className="min-h-[56px] flex-row items-center justify-between gap-3 px-3.5 py-2.5 active:opacity-75"
            style={
              currentDirectId === null
                ? { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.03)" }
                : undefined
            }
          >
            <View className="min-w-0 flex-1 gap-0.5">
              <AppText className="text-sm font-t3-semibold text-foreground">
                {gt`No folder default`}
              </AppText>
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {props.inheritedDefault
                  ? gt`Inherit "${{ designSystem: props.inheritedDefault.designSystem.title }}" from "${{ folder: props.inheritedDefault.sourceFolder.name }}"`
                  : gt`Choose when creating new designs`}
              </AppText>
            </View>
            {props.saving ? (
              <AppActivityIndicator />
            ) : currentDirectId === null ? (
              <SymbolView
                name="checkmark"
                size={15}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
            ) : null}
          </Pressable>

          {props.compatibleSystems.map((ds) => {
            const selected = currentDirectId === ds.artifactId;
            return (
              <Pressable
                key={ds.key}
                testID={`space-folder-ds-option-${ds.artifactId}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                disabled={props.saving}
                onPress={() => props.onSelect(ds.artifactId)}
                className="min-h-[56px] flex-row items-center justify-between gap-3 border-t border-border px-3.5 py-2.5 active:opacity-75"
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
                    <AppText numberOfLines={1} className="text-sm font-t3-semibold text-foreground">
                      {ds.title}
                    </AppText>
                    <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                      {ds.projectId ? props.projectTitle : gt`Uncategorized`}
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

        {props.compatibleSystems.length === 0 ? (
          <AppText className="text-center text-xs text-foreground-muted">
            {gt`No design systems in this project or Uncategorized yet. Create one in Space first.`}
          </AppText>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
