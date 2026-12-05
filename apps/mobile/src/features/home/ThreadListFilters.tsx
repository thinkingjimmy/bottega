/**
 * [INPUT]: Available environments, their connection states and machine kinds, and the selected scope.
 * [OUTPUT]: Full-bleed horizontally scrolling Liquid Glass environment pills.
 * [POS]: Renders the parent environment selector inside the mobile thread filter sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import { GlassView } from "expo-glass-effect";
import { useGT } from "gt-react-native";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { withUniwind } from "uniwind";

import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";
import {
  isEnvironmentOnline,
  type ThreadFilterEnvironment,
} from "../apps/workspace/threadFilterSheet.logic";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

const EnvironmentPillGlass = withUniwind(GlassView, {
  style: { fromClassName: "className" },
  tintColor: { fromClassName: "tintColorClassName", styleProperty: "accentColor" },
});

interface EnvironmentFilterProps {
  readonly environments: ReadonlyArray<ThreadFilterEnvironment>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
}

export function ThreadEnvironmentFilters(props: EnvironmentFilterProps) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  if (props.environments.length <= 1) return null;

  const items: ReadonlyArray<
    | {
        readonly environmentId: null;
        readonly label: string;
        readonly kind: undefined;
        readonly online: true;
      }
    | (ThreadFilterEnvironment & { readonly online: boolean })
  > = [
    { environmentId: null, label: gt`All environments`, kind: undefined, online: true },
    ...props.environments.map((environment) => ({
      ...environment,
      online: isEnvironmentOnline(environment.connectionState),
    })),
  ];

  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="items-center gap-2 px-4 py-1"
    >
      {items.map((environment) => {
        const selected = environment.environmentId === props.selectedEnvironmentId;
        const showStatusDot = environment.environmentId !== null;
        const iconTint = selected
          ? "accent-primary-foreground"
          : environment.online
            ? "accent-icon"
            : "accent-icon-muted";
        const content = (
          <>
            {environment.kind ? (
              <EnvironmentMachineSymbol
                kind={environment.kind}
                size={14}
                tintColorClassName={iconTint}
              />
            ) : null}
            <AppText
              textRole="footnote"
              className={cn(
                selected
                  ? "font-t3-semibold text-primary-foreground"
                  : environment.online
                    ? "font-t3-medium text-foreground"
                    : "font-t3-medium text-foreground-muted",
              )}
              numberOfLines={1}
            >
              {environment.label}
            </AppText>
            {showStatusDot ? (
              <View
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  environment.online
                    ? "bg-adaptive-emerald-600-400"
                    : "bg-adaptive-neutral-400-500",
                )}
              />
            ) : null}
          </>
        );

        const pill = selected ? (
          <View
            className="h-9 flex-row items-center gap-1.5 rounded-full bg-primary px-3.5"
            style={
              Platform.OS === "ios" && themeAppearance === "light"
                ? {
                    shadowColor: "#000000",
                    shadowOpacity: 0.14,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                  }
                : undefined
            }
          >
            {content}
          </View>
        ) : NATIVE_LIQUID_GLASS_SUPPORTED ? (
          <EnvironmentPillGlass
            isInteractive
            glassEffectStyle="regular"
            colorScheme={themeAppearance}
            className="h-9 flex-row items-center gap-1.5 rounded-full px-3.5"
            style={{ borderRadius: 999, overflow: "hidden" }}
          >
            {content}
          </EnvironmentPillGlass>
        ) : (
          <View className="h-9 flex-row items-center gap-1.5 rounded-full border border-border-subtle bg-grouped-card px-3.5">
            {content}
          </View>
        );

        return (
          <Pressable
            key={environment.environmentId ?? "all-environments"}
            testID={`thread-filter-env-${environment.environmentId ?? "all"}`}
            accessibilityRole="button"
            accessibilityLabel={environment.label}
            accessibilityState={{ selected }}
            className="min-h-11 justify-center active:opacity-80"
            onPress={() => props.onEnvironmentChange(environment.environmentId)}
          >
            {pill}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
