/**
 * [INPUT]: A resource title, symbol, accessible label, and optional open action.
 * [OUTPUT]: The compact conversation button used for Base and Design results.
 * [POS]: Shared presentation of native conversation links to workspace resources.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Pressable, View } from "react-native";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

const CARD_SURFACE_CLASS_NAME =
  "min-h-9 max-w-full flex-row items-center gap-2 rounded-lg border border-input-border bg-input px-3 py-1.5";
const CARD_HIT_SLOP = { top: 4, bottom: 4, left: 0, right: 0 } as const;

export function ResourceOpenButton({
  title,
  icon,
  label,
  onPress,
}: {
  title: string;
  icon: AppSymbolName;
  label: string;
  onPress?: (() => void) | undefined;
}) {
  const cardContent = (
    <>
      <View className="shrink-0">
        <SymbolView
          name={icon}
          size={15}
          weight="medium"
          accessible={false}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      </View>
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        className="min-w-0 shrink font-t3-medium text-sm text-foreground"
      >
        {title}
      </Text>
      <View className="shrink-0">
        <SymbolView
          name="arrow.up.right"
          size={14}
          weight="medium"
          accessible={false}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      </View>
    </>
  );

  return (
    <View className="min-w-0 items-start py-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={!onPress}
        accessibilityState={{ disabled: !onPress }}
        hitSlop={CARD_HIT_SLOP}
        className={cn(CARD_SURFACE_CLASS_NAME, onPress ? "active:bg-subtle" : "opacity-60")}
        onPress={onPress}
      >
        {cardContent}
      </Pressable>
    </View>
  );
}
