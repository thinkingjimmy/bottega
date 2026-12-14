/**
 * [INPUT]: Active Base record search session, query change handler, selection/add/retry callbacks, and close handler.
 * [OUTPUT]: Native iOS FormSheet with V5 Stack header chrome and native UIKit Liquid Glass SearchBar over Inset Grouped results.
 * [POS]: Replaces Base's WebView RecordBrowser on iOS with genuine UIKit sheet and UISearchController chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { maxBaseHeaderTextLength } from "@t3tools/contracts/baseRoutes";
import { useGT } from "gt-react-native";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Keyboard, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { FormSheet, SearchBar, Stack, type SearchBarCommands } from "react-native-screens";

import { BottomSheetContext } from "../../components/ui/BottomSheetContext";
import { RoutedFormSheetContext } from "../../components/ui/RoutedFormSheetContext";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useDeviceType } from "../../native/native-layout-metrics";
import { formSheetDetents } from "../../native/sheet-surface";
import { useNativeMailSearchToolbar } from "../../native/use-native-mail-search-toolbar";
import { NATIVE_MAIL_SEARCH_TOOLBAR_CONTENT_INSET } from "../layout/native-mail-search-toolbar";
import type { BaseRecordSearchSession } from "./baseRecordSearch.logic";
import { BaseRecordSearchContent } from "./BaseRecordSearchContent";
import { useIosAgentSheetSurface } from "./workspace/iosAgentSheetTheme";
import { resolveAppBarSearchDismissAction } from "./workspace/iosSearchDismiss.logic";
import { NativeSearchDismissObserver } from "./workspace/NativeSearchDismissObserver";

export interface BaseRecordSearchSheetProps {
  readonly session: BaseRecordSearchSession;
  readonly onChangeQuery: (query: string) => void;
  readonly onSelectRow: (rowId: string, scrollOffset: number) => void;
  readonly onLoadMore: () => void;
  readonly onRetry: () => void;
  readonly onRetryPage: () => void;
  readonly onAddRow: () => void;
  readonly onClose: () => void;
}

export function BaseRecordSearchSheet(props: BaseRecordSearchSheetProps) {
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
  const shouldAutoFocusOnMount = props.session.items.length === 0 && props.session.query === "";
  const closingRef = useRef(false);
  const dismissedRef = useRef(false);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const dismissFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finishClose = () => {
    if (dismissFallbackRef.current !== null) clearTimeout(dismissFallbackRef.current);
    dismissFallbackRef.current = null;
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (action) {
      action();
    } else {
      props.onClose();
    }
  };

  const requestClose = (afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    pendingActionRef.current = afterClose ?? null;
    Keyboard.dismiss();
    setIsOpen(false);
    dismissFallbackRef.current = setTimeout(finishClose, 400);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the iOS sheet dismiss fallback timer on unmount
  useEffect(
    () => () => {
      if (dismissFallbackRef.current !== null) clearTimeout(dismissFallbackRef.current);
    },
    [],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the native UIKit SearchBar once a fresh sheet mounts so typing starts immediately without covering restored results
  useEffect(() => {
    if (!shouldAutoFocusOnMount) return;
    const timer = setTimeout(() => {
      searchBarRef.current?.focus();
    }, 180);
    return () => clearTimeout(timer);
  }, [shouldAutoFocusOnMount]);

  const searchQuery = props.session.query;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native UIKit SearchBar owns its text; push restored queries or external resets without echoing user typing
  useLayoutEffect(() => {
    if (searchQuery === nativeSearchText.current) return;
    nativeSearchText.current = searchQuery;
    searchBarRef.current?.setText(searchQuery);
  }, [searchQuery]);

  const reportSearchText = (text: string) => {
    if (text === nativeSearchText.current) return;
    nativeSearchText.current = text;
    props.onChangeQuery(text);
  };

  const handleNativeSearchDismiss = ({ text }: { readonly text: string }) => {
    const action = resolveAppBarSearchDismissAction({
      currentText: nativeSearchText.current,
      dismissedText: text,
    });
    if (action === "ignore") return;
    if (action === "clear-native-and-query") searchBarRef.current?.setText("");
    if (nativeSearchText.current !== "") reportSearchText("");
  };

  const headerAppearance = {
    shadowColor: "transparent",
    titleFontSize: 18,
    titleFontWeight: "800" as const,
    titleFontColor: colors["--color-foreground"],
    subtitleFontSize: 13,
    subtitleFontColor: colors["--color-foreground-muted"],
  };

  return (
    <FormSheet
      isOpen={isOpen}
      detents={formSheetDetents(0.65, 0.94)}
      prefersGrabberVisible
      prefersHorizontalBars
      nativeContainerStyle={{ backgroundColor: surface.sheetBg }}
      onDismiss={finishClose}
      onNativeDismiss={finishClose}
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
                  screenKey={`base-record-search-sheet-${screenId}`}
                  activityMode="attached"
                >
                  <Stack.HeaderConfig
                    transparent
                    title={gt`Find records`}
                    subtitle={
                      props.session.tableName
                        ? props.session.tableName.slice(0, maxBaseHeaderTextLength)
                        : undefined
                    }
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
                          placeholder={gt`Search records`}
                          onChangeText={(event) => reportSearchText(event.nativeEvent.text)}
                          onCancelButtonPress={() => reportSearchText("")}
                          onSearchButtonPress={() => searchBarRef.current?.blur()}
                        />
                      ),
                      toolbarItems: usesBottomSearch
                        ? [
                            {
                              type: "item",
                              id: `base-record-search-bar-${screenId}`,
                              identifier: `base-record-search-bar-${screenId}`,
                              searchBarPlacement: true,
                            },
                          ]
                        : [],
                      trailingItems: [
                        {
                          type: "item",
                          id: `base-record-search-close-${screenId}`,
                          identifier: `base-record-search-close-${screenId}`,
                          title: gt`Close search`,
                          icon: { type: "sfSymbol", name: "xmark" },
                          onPress: () => requestClose(),
                        },
                      ],
                      standardAppearance: headerAppearance,
                      scrollEdgeAppearance: headerAppearance,
                    }}
                  />
                  <View className="flex-1" style={{ backgroundColor: surface.sheetBg }}>
                    <BaseRecordSearchContent
                      tableName={props.session.tableName}
                      query={props.session.query}
                      matchedQuery={props.session.matchedQuery}
                      items={props.session.items}
                      hasMore={props.session.hasMore}
                      filtered={props.session.filtered}
                      canAdd={props.session.canAdd}
                      loading={props.session.loading}
                      loadingMore={props.session.loadingMore}
                      error={props.session.error}
                      pageError={props.session.pageError}
                      initialScrollOffset={props.session.savedScrollOffset}
                      bottomContentInset={
                        usesBottomSearch ? NATIVE_MAIL_SEARCH_TOOLBAR_CONTENT_INSET : insets.bottom
                      }
                      onSelectRow={(rowId, scrollOffset) =>
                        requestClose(() => props.onSelectRow(rowId, scrollOffset))
                      }
                      onLoadMore={props.onLoadMore}
                      onRetry={props.onRetry}
                      onRetryPage={props.onRetryPage}
                      onAddRow={() => requestClose(props.onAddRow)}
                    />
                    <NativeSearchDismissObserver
                      syncKey={props.session.query}
                      onDismiss={handleNativeSearchDismiss}
                    />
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
