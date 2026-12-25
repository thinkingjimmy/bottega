/**
 * [INPUT]: SheetProps for Bottega centered-close sheets on iOS.
 * [OUTPUT]: Native iOS FormSheet backed by V5 Stack.Host + Stack.HeaderConfig with optional Back, a trailing close button and scroll-to-expand.
 * [POS]: Delegated from Sheet.tsx when headerStyle="centered-close" so Bottega sheets get iOS 26+ scroll-to-expand while inherited Sheet callers keep NativeScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useId, useState } from "react";
import { Platform, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet, Stack } from "react-native-screens";
import { useResolveClassNames } from "uniwind";

import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import type { SheetProps } from "../../../components/ui/Sheet.types";
import { SheetOpenContext } from "../../../components/ui/SheetOpenContext";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { NativeScrollEdgeEffectsContext } from "../../../native/NativeScrollViewMarker";
import { nativeHeaderScrollEdgeEffects } from "../../../native/StackHeader";
import { formSheetDetents } from "../../../native/sheet-surface";
import { useIosAgentSheetSurface } from "./iosAgentSheetTheme";

const HEADER_SCROLL_EDGE_EFFECTS = nativeHeaderScrollEdgeEffects(Platform.OS, Platform.Version);

export function IosCenteredSheet(props: SheetProps) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const defaultContainerStyle = useResolveClassNames("bg-sheet");
  const groupedSurface = useIosAgentSheetSurface();
  const grouped = props.surfaceTone === "grouped";
  const containerStyle = grouped
    ? { backgroundColor: groupedSurface.sheetBg }
    : defaultContainerStyle;
  const screenId = useId();
  const [isOpen, setIsOpen] = useState(true);
  const open = isOpen && props.open !== false;
  const close = () => {
    if (!props.dismissDisabled) setIsOpen(false);
  };
  const headerAppearance = {
    shadowColor: "transparent",
    titleFontSize: 18,
    titleFontWeight: "800" as const,
    titleFontColor: colors["--color-foreground"],
  };

  return (
    <FormSheet
      isOpen={open}
      detents={formSheetDetents(props.initialDetent ?? 0.5, 0.9)}
      prefersGrabberVisible
      prefersScrollingExpandsWhenScrolledToEdge
      preventNativeDismiss={props.dismissDisabled}
      prefersHorizontalBars
      nativeContainerStyle={containerStyle}
      onDismiss={props.onClose}
      onNativeDismiss={props.onClose}
    >
      <BottomSheetContext value>
        <RoutedFormSheetContext value={false}>
          <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>
            {/* Flex children are not bounded by the FormSheet host, so pin to its edges. */}
            <View
              collapsable={false}
              className={grouped ? "absolute inset-0" : "absolute inset-0 bg-sheet"}
              style={grouped ? { backgroundColor: groupedSurface.sheetBg } : undefined}
            >
              <Stack.Host>
                <Stack.Screen screenKey={`app-sheet-${screenId}`} activityMode="attached">
                  <Stack.HeaderConfig
                    transparent
                    title={props.title}
                    backButtonHidden
                    ios={{
                      tintColor: colors["--color-foreground"],
                      leadingItems: props.onBack
                        ? [
                            {
                              type: "item",
                              id: `app-sheet-back-${screenId}`,
                              identifier: `app-sheet-back-${screenId}`,
                              title: gt`Back`,
                              icon: { type: "sfSymbol", name: "chevron.backward" },
                              disabled: props.dismissDisabled,
                              onPress: props.dismissDisabled ? undefined : props.onBack,
                            },
                          ]
                        : [],
                      trailingItems: [
                        {
                          type: "item",
                          id: `app-sheet-close-${screenId}`,
                          identifier: `app-sheet-close-${screenId}`,
                          title: gt`Close ${{ title: props.title }}`,
                          icon: { type: "sfSymbol", name: "xmark" },
                          disabled: props.dismissDisabled,
                          onPress: props.dismissDisabled ? undefined : close,
                        },
                      ],
                      standardAppearance: headerAppearance,
                      scrollEdgeAppearance: headerAppearance,
                    }}
                  />
                  <NativeScrollEdgeEffectsContext value={HEADER_SCROLL_EDGE_EFFECTS}>
                    <View
                      className={grouped ? "flex-1" : "flex-1 bg-sheet"}
                      style={grouped ? { backgroundColor: groupedSurface.sheetBg } : undefined}
                    >
                      <SheetOpenContext value={open}>{props.children}</SheetOpenContext>
                    </View>
                  </NativeScrollEdgeEffectsContext>
                </Stack.Screen>
              </Stack.Host>
            </View>
          </SafeAreaInsetsContext>
        </RoutedFormSheetContext>
      </BottomSheetContext>
    </FormSheet>
  );
}
