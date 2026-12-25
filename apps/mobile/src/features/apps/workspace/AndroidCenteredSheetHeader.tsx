/**
 * [INPUT]: Sheet title, close handler, optional back action and dismiss guard.
 * [OUTPUT]: An Android sheet header with a centered drag handle, centered title, and trailing circular close button.
 * [POS]: Opt-in header chrome for Android FormSheet surfaces that mirror iOS grouped sheets.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";

export function AndroidCenteredSheetHeader(props: {
  readonly title: string;
  readonly dismissDisabled?: boolean | undefined;
  readonly onClose: () => void;
  readonly onBack?: (() => void) | undefined;
}) {
  const gt = useGT();

  return (
    <>
      <View className="items-center pt-2.5 pb-0.5">
        <View pointerEvents="none" className="h-1 w-9 rounded-full bg-foreground/20" />
      </View>
      <View className="relative h-[52px] flex-row items-center justify-center px-3">
        <AppText numberOfLines={1} className="px-12 text-lg font-t3-bold text-foreground">
          {props.title}
        </AppText>
        {props.onBack && !props.dismissDisabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Back`}
            onPress={props.onBack}
            className="absolute left-2.5 size-11 items-center justify-center rounded-full active:opacity-70"
          >
            <View className="size-8 items-center justify-center rounded-full bg-foreground/[0.07]">
              <SymbolView name="chevron.left" size={18} tintColorClassName="accent-foreground" />
            </View>
          </Pressable>
        ) : null}
        {props.dismissDisabled ? null : (
          <Pressable
            testID="sheet-centered-close"
            accessibilityRole="button"
            accessibilityLabel={gt`Close ${{ title: props.title }}`}
            onPress={props.onClose}
            className="absolute right-2.5 size-11 items-center justify-center rounded-full active:opacity-70"
          >
            <View className="size-8 items-center justify-center rounded-full bg-foreground/[0.07]">
              <SymbolView
                name="xmark"
                size={15}
                tintColorClassName="accent-foreground"
                type="monochrome"
                weight="semibold"
              />
            </View>
          </Pressable>
        )}
      </View>
    </>
  );
}
