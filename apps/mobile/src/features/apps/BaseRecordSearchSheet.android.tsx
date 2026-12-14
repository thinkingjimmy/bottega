/**
 * [INPUT]: Active Base record search session, query change handler, selection/add/retry callbacks, and close handler.
 * [OUTPUT]: Native Android grouped Sheet with top SearchField pill and Inset Grouped record results.
 * [POS]: Replaces Base's WebView RecordBrowser on Android using the shared native Sheet and SearchField chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { Keyboard, View, type TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { READABLE_WIDTH_STYLE } from "../../components/ui/listMetrics";
import { SearchField } from "../../components/ui/SearchField";
import { Sheet } from "../../components/ui/Sheet";
import type { BaseRecordSearchSheetProps } from "./BaseRecordSearchSheet";
import { BaseRecordSearchContent } from "./BaseRecordSearchContent";
import { useIosAgentSheetSurface } from "./workspace/iosAgentSheetTheme";

export function BaseRecordSearchSheet(props: BaseRecordSearchSheetProps) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const surface = useIosAgentSheetSurface();
  const searchInputRef = useRef<TextInputInstance>(null);
  const [sheetOpen, setSheetOpen] = useState(true);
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
    setSheetOpen(false);
    dismissFallbackRef.current = setTimeout(finishClose, 300);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the Android sheet dismiss fallback timer on unmount
  useEffect(
    () => () => {
      if (dismissFallbackRef.current !== null) clearTimeout(dismissFallbackRef.current);
    },
    [],
  );

  return (
    <Sheet
      title={gt`Find records`}
      headerStyle="centered-close"
      surfaceTone="grouped"
      initialDetent={0.65}
      open={sheetOpen}
      onClose={finishClose}
    >
      <View className="flex-1">
        <View className="px-4 pb-2" style={{ backgroundColor: surface.sheetBg }}>
          <View style={READABLE_WIDTH_STYLE} className="flex-row items-center">
            <SearchField
              autoFocus={props.session.items.length === 0 && props.session.query === ""}
              inputRef={searchInputRef}
              accessibilityLabel={gt`Search records`}
              clearAccessibilityLabel={gt`Clear search`}
              placeholder={gt`Search records`}
              value={props.session.query}
              onChangeText={props.onChangeQuery}
            />
          </View>
        </View>
        <View className="flex-1">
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
            showTableName
            initialScrollOffset={props.session.savedScrollOffset}
            bottomContentInset={insets.bottom}
            onSelectRow={(rowId, scrollOffset) =>
              requestClose(() => props.onSelectRow(rowId, scrollOffset))
            }
            onLoadMore={props.onLoadMore}
            onRetry={props.onRetry}
            onRetryPage={props.onRetryPage}
            onAddRow={() => requestClose(props.onAddRow)}
          />
        </View>
      </View>
    </Sheet>
  );
}
