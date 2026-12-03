/**
 * [INPUT]: Scoped thread search results, result open actions, and the shared floating control style.
 * [OUTPUT]: Full-screen Android search with result categories and themed floating search controls.
 * [POS]: Opens above the Android thread list at either window width.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadSearchMatch } from "@t3tools/client-runtime/state/thread-search";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import {
  findSearchTokenRanges,
  foldSearchQuery,
  rankSearchItems,
  scoreSearchTerms,
  splitSearchText,
} from "@t3tools/shared/paletteSearch";
import { useGT, plural, part } from "gt-react-native";
import { useMemo, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { ThreadSearchMatchExcerpt } from "../../threads/thread-search-match";
import { THREAD_FLOATING_CONTROLS_INSET, useThreadFloatingControls } from "./ThreadHomeChrome";

export interface AndroidThreadSearchResult {
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly project: EnvironmentProject | null;
  readonly timeLabel: string;
  readonly message?: EnvironmentThreadSearchMatch | undefined;
  readonly messageOnly: boolean;
}

type SearchCategory = "all" | "titles" | "messages";

export function AndroidThreadSearch(props: {
  readonly query: string;
  readonly matchedQuery: string;
  readonly scope: string;
  readonly results: ReadonlyArray<AndroidThreadSearchResult>;
  readonly pending: boolean;
  readonly failed: boolean;
  readonly onQuery: (query: string) => void;
  readonly onClose: () => void;
  readonly onOpen: (result: AndroidThreadSearchResult, atMessage: boolean) => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { controlSurface, controlShadow } = useThreadFloatingControls();
  const [category, setCategory] = useState<SearchCategory>("all");
  const field = useRef<TextInputInstance>(null);
  const list = useRef<LegendListRef>(null);
  const hasQuery = props.query.trim().length > 0;
  const categories: ReadonlyArray<{ id: SearchCategory; label: string }> = [
    { id: "all", label: gt({ context: "search results filter" })`All` },
    { id: "titles", label: gt`Thread titles` },
    { id: "messages", label: gt`Message content` },
  ];
  const results = useMemo(() => {
    if (!hasQuery) return [];
    if (category === "all") return props.results;
    if (category === "messages")
      return props.results.filter((result) => result.message !== undefined);
    const query = foldSearchQuery(props.query);
    if (query.length === 0) return [];
    return rankSearchItems(props.results, (result, options) =>
      scoreSearchTerms(query, [result.thread.title], options),
    ).map(({ item }) => item);
  }, [category, hasQuery, props.query, props.results]);
  const changeQuery = (query: string) => {
    props.onQuery(query);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const emptyLabel = !hasQuery
    ? gt`Search threads`
    : props.pending
      ? gt`Searching thread messages…`
      : props.failed
        ? gt`Couldn't search thread messages`
        : gt`No matching threads`;

  return (
    <Modal
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        if (Keyboard.isVisible()) Keyboard.dismiss();
        else props.onClose();
      }}
    >
      <KeyboardAvoidingView className="flex-1 bg-screen" behavior="padding" automaticOffset>
        <View className="flex-1" style={{ paddingTop: insets.top }}>
          <View className="w-full max-w-[660px] self-center gap-2 px-4 pb-1 pt-2">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-1"
            >
              {categories.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: category === item.id }}
                  className={cn(
                    "min-h-11 justify-center rounded-full px-3.5",
                    category === item.id && "bg-subtle",
                  )}
                  onPress={() => {
                    setCategory(item.id);
                    list.current?.scrollToOffset({ offset: 0, animated: false });
                  }}
                >
                  <AppText
                    className={cn(
                      "text-sm",
                      category === item.id
                        ? "font-t3-semibold text-foreground"
                        : "text-foreground-muted",
                    )}
                  >
                    {item.label}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
            <View className="flex-row items-center justify-between gap-3">
              <AppText className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
                {props.scope}
              </AppText>
              {hasQuery ? (
                <AppText
                  accessibilityLiveRegion="polite"
                  className="text-xs tabular-nums text-foreground-muted"
                >
                  {gt`${plural({ count: results.length }, { one: part`${{ count: results.length }} thread`, other: part`${{ count: results.length }} threads` })}`}
                </AppText>
              ) : null}
            </View>
          </View>
          <LegendList
            ref={list}
            renderScrollComponent={NativeScrollView}
            estimatedItemSize={65}
            data={results}
            keyExtractor={(item) => item.key}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingBottom: insets.bottom + 84, flexGrow: 1 }}
            renderItem={({ item }) => (
              <AndroidSearchRow
                item={item}
                query={props.query}
                matchedQuery={props.matchedQuery}
                onPress={() => props.onOpen(item, category === "messages" || item.messageOnly)}
              />
            )}
            ListEmptyComponent={
              <View className="flex-1 items-center justify-center gap-3 px-4">
                <SymbolView
                  name="magnifyingglass"
                  size={24}
                  tintColorClassName="accent-icon-muted"
                />
                <AppText className="text-lg font-t3-medium text-foreground">{emptyLabel}</AppText>
              </View>
            }
          />
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 items-center px-3"
            style={{ bottom: insets.bottom + THREAD_FLOATING_CONTROLS_INSET }}
          >
            <View
              pointerEvents="box-none"
              className="w-full max-w-[660px] flex-row items-center gap-2.5"
            >
              <View
                className={cn(
                  "min-h-[48px] min-w-0 flex-1 flex-row items-center gap-2 pl-4 pr-1",
                  controlSurface,
                )}
                style={controlShadow}
              >
                <SymbolView
                  name="magnifyingglass"
                  size={18}
                  tintColorClassName="accent-icon-muted"
                />
                <TextInput
                  ref={field}
                  testID="android-thread-search-field"
                  accessibilityLabel={gt`Search threads`}
                  placeholder={gt({ context: "search field placeholder" })`Search`}
                  placeholderTextColorClassName="accent-placeholder"
                  value={props.query}
                  autoFocus
                  autoCorrect={false}
                  returnKeyType="search"
                  underlineColorAndroid="transparent"
                  className="min-h-[44px] min-w-0 flex-1 self-stretch py-0 text-base text-foreground"
                  onChangeText={changeQuery}
                  onSubmitEditing={Keyboard.dismiss}
                />
                {props.query.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={gt`Clear search`}
                    className="size-[44px] items-center justify-center rounded-full active:opacity-70"
                    onPress={() => {
                      changeQuery("");
                      field.current?.focus();
                    }}
                  >
                    <SymbolView
                      name="xmark.circle.fill"
                      size={22}
                      tintColorClassName="accent-icon-muted"
                    />
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Close search`}
                className={cn(
                  "size-[48px] items-center justify-center active:bg-subtle",
                  controlSurface,
                )}
                style={controlShadow}
                onPress={props.onClose}
              >
                <SymbolView name="xmark" size={19} tintColorClassName="accent-icon" />
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function AndroidSearchRow(props: {
  readonly item: AndroidThreadSearchResult;
  readonly query: string;
  readonly matchedQuery: string;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { thread, project, message, timeLabel } = props.item;
  const title = thread.title || gt`New thread`;
  const parts = splitSearchText(title, findSearchTokenRanges(title, props.query));
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-[65px] w-full max-w-[660px] justify-center gap-0.5 self-center px-4 py-2 active:bg-subtle"
      onPress={props.onPress}
    >
      <View className="flex-row items-center gap-2">
        {project ? (
          <ProjectFavicon
            size={18}
            environmentId={thread.environmentId}
            projectTitle={project.title}
            workspaceRoot={project.workspaceRoot}
            faviconPath={project.faviconPath}
            projectIcon={project.projectIcon}
          />
        ) : (
          <SymbolView name="text.bubble" size={18} tintColorClassName="accent-icon-muted" />
        )}
        <AppText
          className="min-w-0 flex-1 text-base font-t3-medium text-foreground"
          numberOfLines={1}
        >
          {parts.map((part) => (
            <AppText key={part.start} className={part.highlighted ? "font-t3-bold" : undefined}>
              {part.text}
            </AppText>
          ))}
        </AppText>
        <AppText className="text-xs text-foreground-muted">{timeLabel}</AppText>
      </View>
      <View className="min-w-0 flex-row items-center gap-1.5 pl-[26px]">
        {project ? (
          <AppText className="max-w-[40%] text-xs text-foreground-muted" numberOfLines={1}>
            {project.title}
          </AppText>
        ) : null}
        {message ? (
          <View className="min-w-0 flex-1">
            <ThreadSearchMatchExcerpt match={message} query={props.matchedQuery} />
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
