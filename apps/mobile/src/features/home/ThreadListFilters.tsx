/**
 * [INPUT]: Available environments, their machine kinds, and the selected thread scope.
 * [OUTPUT]: The horizontally scrolling environment chips.
 * [POS]: Shows environment filters below the Threads workspace header on both platforms.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { cn } from "../../lib/cn";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import type { HomeListFilterMenuEnvironment } from "./home-list-filter-menu";

interface EnvironmentFilterProps {
  readonly environments: ReadonlyArray<
    HomeListFilterMenuEnvironment & { readonly kind?: EnvironmentMachineKind | undefined }
  >;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
}

export function ThreadEnvironmentFilters(props: EnvironmentFilterProps) {
  const gt = useGT();
  if (props.environments.length <= 1) return null;
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="items-center gap-1 px-2"
    >
      {[
        { environmentId: null, label: gt("All environments"), kind: undefined },
        ...props.environments,
      ].map((environment) => {
        const selected = environment.environmentId === props.selectedEnvironmentId;
        return (
          <Pressable
            key={environment.environmentId ?? "all-environments"}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className="min-h-11 justify-center"
            onPress={() => props.onEnvironmentChange(environment.environmentId)}
          >
            <View
              className={cn(
                "flex-row items-center gap-1.5 rounded-lg px-2.5 py-1.5",
                selected && "bg-subtle",
              )}
            >
              {environment.kind ? (
                <EnvironmentMachineSymbol
                  kind={environment.kind}
                  size={13}
                  tintColorClassName="accent-icon"
                />
              ) : null}
              <AppText
                className={cn(
                  "text-xs",
                  selected ? "font-t3-semibold text-foreground" : "text-foreground-muted",
                )}
                numberOfLines={1}
              >
                {environment.label}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
