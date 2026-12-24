/**
 * [INPUT]: Base record search items, query highlight state, pagination/loading/error status, and selection callbacks.
 * [OUTPUT]: Native Inset Grouped record search list with matched token highlights, infinite scroll, and native empty/error states.
 * [POS]: Shared body rendered inside BaseRecordSearchSheet across iOS (UIKit FormSheet + SearchBar) and Android (grouped Sheet + SearchField).
 * [PROTOCOL]: Update this header when making changes.
 */

import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import type { BaseSearchResultItem } from "@t3tools/contracts/bottega";
import { findSearchTokenRanges, splitSearchText } from "@t3tools/shared/paletteSearch";
import { part, plural, useGT } from "gt-react-native";
import { useRef } from "react";
import { Platform, View } from "react-native";
import { useResolveClassNames } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { READABLE_WIDTH_STYLE } from "../../components/ui/listMetrics";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useIosAgentSheetSurface, type IosAgentSheetSurface } from "./workspace/iosAgentSheetTheme";

export interface BaseRecordSearchContentProps {
  readonly tableName: string;
  readonly query: string;
  readonly matchedQuery: string;
  readonly items: readonly BaseSearchResultItem[];
  readonly hasMore: boolean;
  readonly filtered: boolean;
  readonly canAdd: boolean;
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly error: string | null;
  readonly pageError: string | null;
  readonly showTableName?: boolean;
  readonly initialScrollOffset?: number;
  readonly bottomContentInset: number;
  readonly onSelectRow: (rowId: string, scrollOffset: number) => void;
  readonly onLoadMore: () => void;
  readonly onRetry: () => void;
  readonly onRetryPage: () => void;
  readonly onAddRow: () => void;
}

function HighlightedText(props: {
  readonly text: string;
  readonly query: string;
  readonly className: string;
  readonly numberOfLines?: number;
}) {
  const parts = splitSearchText(props.text, findSearchTokenRanges(props.text, props.query));
  return (
    <AppText className={props.className} numberOfLines={props.numberOfLines}>
      {parts.map((segment) =>
        segment.highlighted ? (
          <AppText key={segment.start} className="font-t3-bold text-foreground">
            {segment.text}
          </AppText>
        ) : (
          segment.text
        ),
      )}
    </AppText>
  );
}

function BaseRecordSearchRow(props: {
  readonly item: BaseSearchResultItem;
  readonly matchedQuery: string;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly surface: IosAgentSheetSurface;
  readonly rippleColor: string | undefined;
  readonly onPress: () => void;
}) {
  const { item, matchedQuery, isFirst, isLast, surface, rippleColor } = props;
  const accessibilityLabel = [item.title, item.subtitle, item.meta].filter(Boolean).join(", ");

  return (
    <View style={READABLE_WIDTH_STYLE} className="px-4">
      <View
        className={cn(
          "overflow-hidden",
          isFirst && "rounded-t-[16px]",
          isLast && "rounded-b-[16px]",
        )}
        style={{
          backgroundColor: surface.cardBg,
          borderTopWidth: isFirst ? 0 : 0.5,
          borderTopColor: surface.separatorColor,
        }}
      >
        <RowPressable
          testID={`base-record-search-row-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          android_ripple={rippleColor ? { color: rippleColor } : undefined}
          unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
          onPress={props.onPress}
        >
          <View className="min-h-[54px] flex-row items-center gap-3 px-4 py-2.5">
            <View className="min-w-0 flex-1 gap-0.5">
              <View className="flex-row items-baseline gap-2">
                <View className="min-w-0 flex-1">
                  <HighlightedText
                    text={item.title}
                    query={matchedQuery}
                    numberOfLines={1}
                    className="text-base font-t3-medium text-foreground"
                  />
                </View>
                {item.meta ? (
                  <AppText
                    numberOfLines={1}
                    className="shrink-0 text-xs tabular-nums text-foreground-muted"
                  >
                    {item.meta}
                  </AppText>
                ) : null}
              </View>
              {item.subtitle ? (
                <HighlightedText
                  text={item.subtitle}
                  query={matchedQuery}
                  numberOfLines={2}
                  className="text-xs leading-4 text-foreground-muted"
                />
              ) : null}
            </View>
            <SymbolView
              name="chevron.right"
              size={13}
              tintColorClassName="accent-chevron"
              type="monochrome"
              weight="semibold"
            />
          </View>
        </RowPressable>
      </View>
    </View>
  );
}

export function BaseRecordSearchContent(props: BaseRecordSearchContentProps) {
  const gt = useGT();
  const surface = useIosAgentSheetSurface();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const rippleColor =
    typeof rippleStyle.backgroundColor === "string" ? rippleStyle.backgroundColor : undefined;
  const listRef = useRef<LegendListRef>(null);
  const scrollOffsetRef = useRef(props.initialScrollOffset ?? 0);

  const hasQuery = props.query.trim().length > 0;
  const itemCount = props.items.length;
  const countLabel = props.hasMore
    ? gt`${{ count: itemCount }}+ records`
    : gt`${plural({ count: itemCount }, { one: part`${{ count: itemCount }} record`, other: part`${{ count: itemCount }} records` })}`;
  const contextLabel = props.filtered
    ? props.showTableName && props.tableName
      ? gt`${{ table: props.tableName }} · Filtered view`
      : gt`Filtered view`
    : props.showTableName && props.tableName
      ? props.tableName
      : "";

  const extraData = {
    matchedQuery: props.matchedQuery,
    itemCount,
    surface,
    rippleColor,
  };

  return (
    <LegendList
      ref={listRef}
      renderScrollComponent={NativeScrollView}
      data={props.items}
      extraData={extraData}
      estimatedItemSize={60}
      keyExtractor={(item) => item.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentInsetAdjustmentBehavior="automatic"
      initialScrollOffset={props.initialScrollOffset || undefined}
      onScroll={(event) => {
        scrollOffsetRef.current = Math.max(0, event.nativeEvent.contentOffset.y);
      }}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (
          props.hasMore &&
          !props.loading &&
          !props.loadingMore &&
          !props.error &&
          !props.pageError
        ) {
          props.onLoadMore();
        }
      }}
      contentContainerStyle={{
        paddingTop: 4,
        paddingBottom: props.bottomContentInset + 16,
      }}
      ListHeaderComponent={
        contextLabel || itemCount > 0 || (props.loading && itemCount > 0) ? (
          <View
            style={READABLE_WIDTH_STYLE}
            className="flex-row items-center justify-between gap-3 px-5 pb-2 pt-1"
          >
            <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs text-foreground-muted">
              {contextLabel}
            </AppText>
            <View className="flex-row items-center gap-2">
              {props.loading && itemCount > 0 ? (
                <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
              ) : null}
              {itemCount > 0 ? (
                <AppText
                  accessibilityLiveRegion="polite"
                  className="text-xs tabular-nums text-foreground-muted"
                >
                  {countLabel}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : null
      }
      renderItem={({ item, index }) => (
        <BaseRecordSearchRow
          item={item}
          matchedQuery={props.matchedQuery}
          isFirst={index === 0}
          isLast={index === itemCount - 1}
          surface={surface}
          rippleColor={rippleColor}
          onPress={() => props.onSelectRow(item.id, scrollOffsetRef.current)}
        />
      )}
      ListFooterComponent={
        props.loadingMore ? (
          <View className="items-center py-4">
            <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
          </View>
        ) : props.pageError && itemCount > 0 ? (
          <View className="items-center gap-2 px-6 py-4">
            <AppText className="text-center text-xs text-foreground-muted">
              {props.pageError}
            </AppText>
            <View>
              <Button
                label={gt`Try again`}
                size="compact"
                tone="contrast"
                onPress={props.onRetryPage}
              />
            </View>
          </View>
        ) : null
      }
      ListEmptyComponent={
        <View className="items-center gap-3 px-6 pb-10 pt-14">
          {props.error ? (
            <>
              <SymbolView
                name="exclamationmark.triangle"
                size={26}
                tintColorClassName="accent-icon-muted"
              />
              <AppText className="text-center text-base font-t3-medium text-foreground">
                {props.error}
              </AppText>
              <View className="mt-1">
                <Button
                  label={gt`Try again`}
                  size="compact"
                  tone="contrast"
                  onPress={props.onRetry}
                />
              </View>
            </>
          ) : props.loading ? (
            <>
              <AppActivityIndicator colorClassName="accent-icon-muted" />
              <AppText className="text-center text-sm text-foreground-muted">
                {hasQuery ? gt`Searching records…` : gt`Loading records…`}
              </AppText>
            </>
          ) : (
            <>
              <SymbolView name="magnifyingglass" size={26} tintColorClassName="accent-icon-muted" />
              <View className="items-center gap-1">
                <AppText className="text-center text-base font-t3-medium text-foreground">
                  {hasQuery ? gt`No matching records` : gt`No records yet`}
                </AppText>
                {props.filtered ? (
                  <AppText className="text-center text-xs text-foreground-muted">
                    {gt`Filters from the current view are applied.`}
                  </AppText>
                ) : null}
              </View>
              {props.canAdd ? (
                <View className="mt-1">
                  <Button
                    label={gt`Add row`}
                    icon="plus"
                    size="compact"
                    tone="contrast"
                    onPress={props.onAddRow}
                  />
                </View>
              ) : null}
            </>
          )}
        </View>
      }
    />
  );
}
