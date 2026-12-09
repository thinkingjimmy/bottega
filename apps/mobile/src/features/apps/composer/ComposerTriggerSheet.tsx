/**
 * [INPUT]: Sheet title, search query/placeholder/clear-label/change handler, close callback, and sheet body renderer.
 * [OUTPUT]: iOS native FormSheet with V5 Stack header chrome and native bottom Liquid Glass search bar matching All models.
 * [POS]: Hosts the expanded `@`, `/`, and `$` directory on iOS with searchable bottom toolbar chrome and Inset Grouped canvas.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet, SearchBar, Stack, type SearchBarCommands } from "react-native-screens";

import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { useDeviceType } from "../../../native/native-layout-metrics";
import { formSheetDetents } from "../../../native/sheet-surface";
import { useNativeMailSearchToolbar } from "../../../native/use-native-mail-search-toolbar";
import { NATIVE_MAIL_SEARCH_TOOLBAR_CONTENT_INSET } from "../../layout/native-mail-search-toolbar";
import { useIosAgentSheetSurface } from "../workspace/iosAgentSheetTheme";

export interface ComposerTriggerSheetProps {
  readonly title: string;
  readonly searchQuery: string;
  readonly searchPlaceholder: string;
  readonly clearSearchAccessibilityLabel: string;
  readonly onChangeSearchQuery: (query: string) => void;
  readonly onClose: () => void;
  readonly renderContent: (options: { readonly bottomContentInset: number }) => ReactNode;
}

export function ComposerTriggerSheet(props: ComposerTriggerSheetProps) {
  const gt = useGT();
  const screenId = useId();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const surface = useIosAgentSheetSurface();
  const deviceType = useDeviceType();
  const usesBottomSearch = useNativeMailSearchToolbar() && deviceType !== "pad";
  const [isOpen, setIsOpen] = useState(true);
  const searchBarRef = useRef<SearchBarCommands>(null);
  const nativeSearchText = useRef("");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native search bar owns its text; push initial/external values without echoing user edits
  useLayoutEffect(() => {
    if (props.searchQuery === nativeSearchText.current) return;
    if (searchBarRef.current) {
      nativeSearchText.current = props.searchQuery;
      searchBarRef.current.setText(props.searchQuery);
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (props.searchQuery === nativeSearchText.current || !searchBarRef.current) return;
      nativeSearchText.current = props.searchQuery;
      searchBarRef.current.setText(props.searchQuery);
    });
    return () => cancelAnimationFrame(frame);
  }, [props.searchQuery]);

  const reportSearchText = (text: string) => {
    nativeSearchText.current = text;
    props.onChangeSearchQuery(text);
  };

  const headerAppearance = {
    shadowColor: "transparent",
    titleFontSize: 18,
    titleFontWeight: "800" as const,
    titleFontColor: colors["--color-foreground"],
  };

  return (
    <FormSheet
      isOpen={isOpen}
      detents={formSheetDetents(0.5, 0.9)}
      prefersGrabberVisible
      prefersHorizontalBars
      nativeContainerStyle={{ backgroundColor: surface.sheetBg }}
      onDismiss={props.onClose}
      onNativeDismiss={props.onClose}
    >
      <BottomSheetContext value>
        <RoutedFormSheetContext value={false}>
          <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>
            {/* Flex children are not bounded by the FormSheet host, so pin to its edges. */}
            <View
              collapsable={false}
              className="absolute inset-0"
              style={{ backgroundColor: surface.sheetBg }}
            >
              <Stack.Host>
                <Stack.Screen
                  screenKey={`composer-trigger-sheet-${screenId}`}
                  activityMode="attached"
                >
                  <Stack.HeaderConfig
                    transparent
                    title={props.title}
                    backButtonHidden
                    ios={{
                      tintColor: colors["--color-foreground"],
                      searchBar: (
                        <SearchBar
                          ref={searchBarRef}
                          autoCapitalize="none"
                          hideNavigationBar={false}
                          hideWhenScrolling={false}
                          allowToolbarIntegration
                          obscureBackground={false}
                          placement={usesBottomSearch ? "integrated" : "automatic"}
                          placeholder={props.searchPlaceholder}
                          onChangeText={(event) => reportSearchText(event.nativeEvent.text)}
                          onCancelButtonPress={() => reportSearchText("")}
                        />
                      ),
                      toolbarItems: usesBottomSearch
                        ? [
                            {
                              type: "item",
                              id: `composer-trigger-sheet-search-${screenId}`,
                              identifier: `composer-trigger-sheet-search-${screenId}`,
                              searchBarPlacement: true,
                            },
                          ]
                        : [],
                      trailingItems: [
                        {
                          type: "item",
                          id: `composer-trigger-sheet-close-${screenId}`,
                          identifier: `composer-trigger-sheet-close-${screenId}`,
                          title: gt`Close ${{ title: props.title }}`,
                          icon: { type: "sfSymbol", name: "xmark" },
                          onPress: () => setIsOpen(false),
                        },
                      ],
                      standardAppearance: headerAppearance,
                      scrollEdgeAppearance: headerAppearance,
                    }}
                  />
                  <View className="flex-1" style={{ backgroundColor: surface.sheetBg }}>
                    {props.renderContent({
                      bottomContentInset: usesBottomSearch
                        ? NATIVE_MAIL_SEARCH_TOOLBAR_CONTENT_INSET
                        : 0,
                    })}
                  </View>
                </Stack.Screen>
              </Stack.Host>
            </View>
          </SafeAreaInsetsContext>
        </RoutedFormSheetContext>
      </BottomSheetContext>
    </FormSheet>
  );
}
