import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { FormSheet } from "react-native-screens";
import { useResolveClassNames } from "uniwind";
import { AppBar } from "./AppBar";
import { BottomSheetContext } from "./BottomSheetContext";
import { RoutedFormSheetContext } from "./RoutedFormSheetContext";
import { ScreenContent } from "./ScreenContent";
import { SheetOpenContext } from "./SheetOpenContext";
import type { SheetProps } from "./Sheet.types";
// bottega: Support opt-in centered-title + trailing-close header chrome and iOS Inset Grouped canvas tone on Android sheets.
import { AndroidCenteredSheetHeader } from "../../features/apps/workspace/AndroidCenteredSheetHeader";
import { useIosAgentSheetSurface } from "../../features/apps/workspace/iosAgentSheetTheme";
export type { SheetProps } from "./Sheet.types";

export function Sheet(props: SheetProps) {
  const centeredClose = props.headerStyle === "centered-close";
  // bottega: Use the shared iOS grouped canvas color when surfaceTone="grouped".
  const grouped = props.surfaceTone === "grouped";
  const groupedSurface = useIosAgentSheetSurface();
  const defaultContainerStyle = useResolveClassNames(
    centeredClose ? "bg-sheet-solid" : "bg-header",
  );
  const containerStyle = grouped
    ? { backgroundColor: groupedSurface.sheetBg }
    : defaultContainerStyle;
  const gt = useGT();
  const [kept, setKept] = useState(true);
  const isOpen = kept && props.open !== false;
  const { confirm, page } = props;
  // bottega: System Back should follow the same steps as the centered header.
  const onBack = centeredClose ? props.onBack : page?.onBack;
  const close = props.dismissDisabled ? undefined : () => setKept(false);
  return (
    <FormSheet
      // bottega: Support cross-platform controlled dismissal and tuned initial detent height.
      isOpen={isOpen && props.androidOpen !== false}
      detents={props.fullHeight ? [0.9] : [props.initialDetent ?? 0.5, 0.9]}
      prefersGrabberVisible={false}
      // bottega: Leave the current step before dismissing the sheet.
      preventNativeDismiss={props.dismissDisabled || onBack !== undefined}
      onNativeDismissPrevented={onBack}
      nativeContainerStyle={containerStyle}
      onDidAppear={props.onShown}
      onDismiss={props.onClose}
      onNativeDismiss={props.onClose}
    >
      <BottomSheetContext value>
        <RoutedFormSheetContext value={false}>
          {/* Android FormSheet does not bound flex children. */}
          {centeredClose ? (
            // bottega: Apply the shared iOS Inset Grouped canvas tone when surfaceTone="grouped".
            <View
              collapsable={false}
              className={grouped ? "absolute inset-0" : "absolute inset-0 bg-sheet-solid"}
              style={grouped ? { backgroundColor: groupedSurface.sheetBg } : undefined}
            >
              <AndroidCenteredSheetHeader
                title={props.title}
                // bottega: Keep earlier steps available in a multi-step sheet.
                onBack={props.onBack}
                dismissDisabled={props.dismissDisabled}
                onClose={() => setKept(false)}
              />
              <View className="flex-1">
                <SheetOpenContext value={isOpen}>{props.children}</SheetOpenContext>
              </View>
            </View>
          ) : (
            <View collapsable={false} className="absolute inset-0 bg-header">
              {page ? (
                <AppBar sheet title={page.title} onBack={page.onBack} hideBottomBorder />
              ) : (
                <AppBar
                  sheet
                  title={props.title}
                  hideBottomBorder
                  {...(confirm
                    ? { confirm, onClose: close, closeAccessibilityLabel: gt`Cancel` }
                    : { onBack: close })}
                />
              )}
              <ScreenContent>
                <SheetOpenContext value={isOpen}>
                  {/* Stays mounted under a page, so the form keeps its scroll position. */}
                  <View collapsable={false} className={page ? "hidden" : "flex-1"}>
                    {props.children}
                  </View>
                  {page?.children}
                </SheetOpenContext>
              </ScreenContent>
              <View
                pointerEvents="none"
                className="absolute top-1 h-1 w-8 self-center rounded-full bg-header-foreground/40"
              />
            </View>
          )}
        </RoutedFormSheetContext>
      </BottomSheetContext>
    </FormSheet>
  );
}
