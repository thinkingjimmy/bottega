/**
 * [INPUT]: Available provider instances, the current model filter and result count.
 * [OUTPUT]: A scrollable filter bar with one selection indicator for All, Favorites or a provider.
 * [POS]: Fixed above the virtualized model list in the iOS Agent sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { ProviderInstanceIcon } from "../../../components/ProviderIcon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import type { ProviderGroup } from "../../../lib/modelOptions";

export function AgentModelScopes(props: {
  readonly groups: ReadonlyArray<ProviderGroup>;
  readonly providerFilter: string | null;
  readonly favoritesOnly: boolean;
  readonly count: number;
  readonly onSelect: (provider: string | null, favorites: boolean) => void;
}) {
  const gt = useGT();
  const iconOnly = props.groups.length >= 6;
  const scopes = [
    { group: null, favorite: false, label: gt`All` },
    { group: null, favorite: true, label: gt`Favorites` },
    ...props.groups.map((group) => ({ group, favorite: false, label: group.providerLabel })),
  ];
  const selectedScope = props.favoritesOnly
    ? gt`Favorites`
    : (props.groups.find((group) => group.providerKey === props.providerFilter)?.providerLabel ??
      gt`All models`);
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="items-center gap-3 px-5"
        accessibilityRole="radiogroup"
        accessibilityLabel={gt`Model filters`}
      >
        {scopes.map(({ group, favorite, label }) => {
          const provider = group?.providerKey ?? null;
          const selected = props.favoritesOnly === favorite && props.providerFilter === provider;
          const model = group?.models[0];
          return (
            <Pressable
              key={group ? `provider:${group.providerKey}` : favorite ? "favorites" : "all"}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected }}
              className="min-h-[44px] min-w-[44px] flex-row items-center justify-center gap-1.5 py-2 active:opacity-60"
              onPress={() => props.onSelect(provider, favorite)}
            >
              {group ? (
                <ProviderInstanceIcon
                  provider={model?.providerDriver ?? provider}
                  {...(model?.providerIconUrl ? { iconUrl: model.providerIconUrl } : {})}
                  displayName={label}
                  {...model?.providerBadge}
                  size={19}
                />
              ) : (
                <SymbolView
                  name={favorite ? "star" : "square.grid.2x2"}
                  size={18}
                  tintColorClassName={selected ? "accent-primary-text" : "accent-icon-muted"}
                />
              )}
              {iconOnly ? null : (
                <Text
                  numberOfLines={1}
                  textRole="body"
                  className={cn(
                    selected ? "font-t3-semibold text-primary-text" : "text-foreground-muted",
                  )}
                >
                  {label}
                </Text>
              )}
              {selected ? (
                <View className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary-text" />
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
      <View className="flex-row items-baseline justify-between gap-2 px-5 pb-1 pt-3">
        <Text
          accessibilityRole="header"
          textRole="footnote"
          className="shrink font-t3-medium text-foreground-muted"
        >
          {selectedScope}
        </Text>
        <Text textRole="footnote" className="tabular-nums text-foreground-muted">
          {props.count}
        </Text>
      </View>
    </View>
  );
}
