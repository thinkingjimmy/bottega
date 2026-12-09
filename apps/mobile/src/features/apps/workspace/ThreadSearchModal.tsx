/**
 * [INPUT]: Scoped thread search results, Settings search sections, category/query callbacks, and shared floating chrome.
 * [OUTPUT]: Full-screen cross-platform Home and Settings search modal aligned across iOS and Android.
 * [POS]: Opens over Home and Settings on both platforms with category tabs (All, Thread titles, Message content, Settings), scope metadata, and a thumb-reachable floating search bar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { findSearchTokenRanges, splitSearchText } from "@t3tools/shared/paletteSearch";
import { GlassView } from "expo-glass-effect";
import { part, plural, T, useGT, useMessages } from "gt-react-native";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { KeyboardAvoidingView, useKeyboardState } from "react-native-keyboard-controller";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";
import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { useControlTheme } from "../../../components/ui/useControlTheme";
import { cn } from "../../../lib/cn";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { T3KeyboardCommands } from "../../../native/T3KeyboardCommands";
import type { HardwareKeyboardCommand } from "../../keyboard/hardwareKeyboardCommands";
import type { SettingsSearchSection } from "../../settings/settings-search";
import { ThreadSearchMatchExcerpt } from "../../threads/thread-search-match";
import { THREAD_FLOATING_CONTROLS_INSET, useThreadFloatingControls } from "./ThreadHomeChrome";
import {
  buildUnifiedSearchResults,
  threadSearchBottomOffset,
  type SettingsSearchResultItem,
  type ThreadSearchCategory,
  type ThreadSearchResultItem,
} from "./threadSearchModal.logic";
import { useWorkspaceSettingsSearchSections } from "./useWorkspaceSettingsSearchSections";

const SEARCH_MODAL_COMMANDS: ReadonlyArray<HardwareKeyboardCommand> = ["paletteDismiss"];
const StyledGlassView = withUniwind(GlassView, { style: { fromClassName: "className" } });

export type { ThreadSearchResultItem };

export interface ThreadSearchModalProps {
  readonly query: string;
  readonly matchedQuery: string;
  readonly scope: string;
  readonly results: ReadonlyArray<ThreadSearchResultItem>;
  readonly settingsSections?: ReadonlyArray<SettingsSearchSection<SettingsSearchResultItem>>;
  readonly pending: boolean;
  readonly failed: boolean;
  readonly onQuery: (query: string) => void;
  readonly onClose: () => void;
  readonly onOpen: (result: ThreadSearchResultItem, atMessage: boolean) => void;
}

export function ThreadSearchModal(props: ThreadSearchModalProps) {
  const [modalVisible, setModalVisible] = useState(true);
  const [showRevision, setShowRevision] = useState(0);
  const closingRef = useRef(false);
  const dismissedRef = useRef(false);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const dismissFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finishClose = () => {
    if (dismissFallbackRef.current !== null) clearTimeout(dismissFallbackRef.current);
    dismissFallbackRef.current = null;
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    props.onClose();
    pendingActionRef.current?.();
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the iOS modal dismiss fallback timer on unmount
  useEffect(
    () => () => {
      if (dismissFallbackRef.current !== null) clearTimeout(dismissFallbackRef.current);
    },
    [],
  );

  const requestClose = (afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    Keyboard.dismiss();
    if (Platform.OS === "ios") {
      pendingActionRef.current = afterClose ?? null;
      setModalVisible(false);
      // iOS may drop onDismiss during competing transitions; keep a fallback so search never hangs.
      dismissFallbackRef.current = setTimeout(finishClose, 400);
      return;
    }
    props.onClose();
    afterClose?.();
  };

  return (
    <Modal
      visible={modalVisible}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={() => setShowRevision((count) => count + 1)}
      onDismiss={finishClose}
      onRequestClose={() => {
        if (Keyboard.isVisible()) Keyboard.dismiss();
        else requestClose();
      }}
    >
      <SafeAreaProvider>
        <T3KeyboardCommands
          enabledCommands={SEARCH_MODAL_COMMANDS}
          onCommand={(command) => {
            if (command === "paletteDismiss") requestClose();
          }}
        >
          <ThreadSearchModalContent
            {...props}
            showRevision={showRevision}
            onRequestClose={requestClose}
          />
        </T3KeyboardCommands>
      </SafeAreaProvider>
    </Modal>
  );
}

function FloatingControlChrome(props: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  const { colorScheme } = useControlTheme();
  const { controlSurface, controlShadow } = useThreadFloatingControls();
  if (Platform.OS === "ios" && NATIVE_LIQUID_GLASS_SUPPORTED) {
    return (
      <StyledGlassView
        glassEffectStyle="regular"
        colorScheme={colorScheme}
        isInteractive
        className={cn("rounded-full", props.className)}
      >
        {props.children}
      </StyledGlassView>
    );
  }
  return (
    <View className={cn(controlSurface, props.className)} style={controlShadow}>
      {props.children}
    </View>
  );
}

function ThreadSearchModalContent(
  props: ThreadSearchModalProps & {
    readonly showRevision: number;
    readonly onRequestClose: (afterClose?: () => void) => void;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const [category, setCategory] = useState<ThreadSearchCategory>("all");
  // Keep typed input local while Settings is active so thread-message RPCs stay paused.
  const [settingsQuery, setSettingsQuery] = useState("");
  const field = useRef<TextInputInstance>(null);
  const list = useRef<LegendListRef>(null);
  const defaultSettingsSections = useWorkspaceSettingsSearchSections();
  const settingsSections = props.settingsSections ?? defaultSettingsSections;

  const { showRevision } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the native TextInput after Modal.onShow so Android's Dialog window is focusable when showSoftInput runs
  useEffect(() => {
    if (showRevision === 0) return;
    if (Platform.OS !== "android") {
      field.current?.focus();
      return;
    }
    // ReactModalHostView clears FLAG_NOT_FOCUSABLE after Dialog.show(); wait a frame for window
    // focus so InputMethodManager.showSoftInput() opens the keyboard instead of only blinking the cursor.
    const frame = requestAnimationFrame(() => {
      field.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [showRevision]);

  const isSettingsCategory = category === "settings";
  const activeQuery = isSettingsCategory ? settingsQuery : props.query;
  const hasQuery = activeQuery.trim().length > 0;
  const hasSettingsSupport = settingsSections.length > 0;
  const categories: ReadonlyArray<{ id: ThreadSearchCategory; label: string }> = [
    { id: "all", label: gt({ context: "search results filter" })`All` },
    { id: "titles", label: gt`Thread titles` },
    { id: "messages", label: gt`Message content` },
    ...(hasSettingsSupport ? [{ id: "settings" as const, label: gt`Settings` }] : []),
  ];
  const results = useMemo(
    () =>
      buildUnifiedSearchResults({
        threads: props.results,
        settingsSections,
        query: activeQuery,
        category,
        resolve: m,
      }),
    [activeQuery, category, m, props.results, settingsSections],
  );
  const changeQuery = (query: string) => {
    if (isSettingsCategory) setSettingsQuery(query);
    else props.onQuery(query);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const selectCategory = (next: ThreadSearchCategory) => {
    if (next === category) return;
    if (next === "settings") {
      setSettingsQuery(props.query);
      if (props.query.length > 0) props.onQuery("");
    } else if (isSettingsCategory) {
      props.onQuery(settingsQuery);
    }
    setCategory(next);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  const scopeLabel = isSettingsCategory ? gt`Settings` : props.scope;
  const showPending = hasQuery && props.pending && !isSettingsCategory;
  const countLabel = isSettingsCategory
    ? gt`${plural({ count: results.length }, { one: part`${{ count: results.length }} setting`, other: part`${{ count: results.length }} settings` })}`
    : category === "all" && hasSettingsSupport
      ? gt`${plural({ count: results.length }, { one: part`${{ count: results.length }} result`, other: part`${{ count: results.length }} results` })}`
      : gt`${plural({ count: results.length }, { one: part`${{ count: results.length }} thread`, other: part`${{ count: results.length }} threads` })}`;
  const emptyLabel = !hasQuery
    ? isSettingsCategory
      ? gt`Search settings`
      : hasSettingsSupport
        ? gt`Search threads and settings`
        : gt`Search threads`
    : isSettingsCategory
      ? gt`No matching settings`
      : props.pending
        ? gt`Searching thread messages…`
        : props.failed
          ? gt`Couldn't search thread messages`
          : category === "all" && hasSettingsSupport
            ? gt`No matching results`
            : gt`No matching threads`;

  const bottomBarOffset = threadSearchBottomOffset({
    bottomInset: insets.bottom,
    keyboardVisible,
    floatingInset: THREAD_FLOATING_CONTROLS_INSET,
  });

  const handleClose = (afterClose?: () => void) => {
    props.onRequestClose(afterClose);
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-screen" behavior="padding" automaticOffset>
      <View
        className="flex-1"
        style={{
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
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
                onPress={() => selectCategory(item.id)}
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
              {scopeLabel}
            </AppText>
            {hasQuery ? (
              <AppText
                accessibilityLiveRegion="polite"
                className="text-xs tabular-nums text-foreground-muted"
              >
                {countLabel}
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
          contentContainerStyle={{ paddingBottom: bottomBarOffset + 68, flexGrow: 1 }}
          renderItem={({ item }) =>
            item.kind === "setting" ? (
              <SettingsSearchRow
                item={item.setting}
                query={activeQuery}
                onPress={() => handleClose(() => item.setting.onPress())}
              />
            ) : (
              <ThreadSearchRow
                item={item}
                query={activeQuery}
                matchedQuery={props.matchedQuery}
                onPress={() =>
                  handleClose(() =>
                    props.onOpen(
                      item,
                      item.kind === "thread" && (category === "messages" || item.messageOnly),
                    ),
                  )
                }
              />
            )
          }
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center gap-3 px-6">
              {showPending ? (
                <AppActivityIndicator colorClassName="accent-icon-muted" />
              ) : (
                <SymbolView
                  name="magnifyingglass"
                  size={24}
                  tintColorClassName="accent-icon-muted"
                />
              )}
              <AppText className="text-center text-lg font-t3-medium text-foreground">
                {emptyLabel}
              </AppText>
            </View>
          }
        />
        <View
          pointerEvents="box-none"
          className="absolute inset-x-0 items-center px-3"
          style={{ bottom: bottomBarOffset }}
        >
          <View
            pointerEvents="box-none"
            className="w-full max-w-[660px] flex-row items-center gap-2.5"
          >
            <FloatingControlChrome className="min-h-[48px] min-w-0 flex-1 flex-row items-center gap-2 pl-4 pr-1">
              <SymbolView name="magnifyingglass" size={18} tintColorClassName="accent-icon-muted" />
              <TextInput
                ref={field}
                testID="android-thread-search-field"
                accessibilityLabel={
                  hasSettingsSupport ? gt`Search threads and settings` : gt`Search threads`
                }
                placeholder={gt({ context: "search field placeholder" })`Search`}
                placeholderTextColorClassName="accent-placeholder"
                value={activeQuery}
                autoFocus={Platform.OS === "ios"}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="never"
                returnKeyType="search"
                underlineColorAndroid="transparent"
                className="min-h-[44px] min-w-0 flex-1 self-stretch py-0 text-base text-foreground"
                onChangeText={changeQuery}
                onSubmitEditing={() => {
                  Keyboard.dismiss();
                }}
              />
              {activeQuery.length > 0 ? (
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
            </FloatingControlChrome>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Close search`}
              onPress={() => handleClose()}
            >
              <FloatingControlChrome className="size-[48px] items-center justify-center active:opacity-75">
                <SymbolView name="xmark" size={19} tintColorClassName="accent-icon" />
              </FloatingControlChrome>
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function SettingsSearchRow(props: {
  readonly item: SettingsSearchResultItem;
  readonly query: string;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { item } = props;
  const parts = splitSearchText(item.label, findSearchTokenRanges(item.label, props.query));
  const subtitle = item.sectionTitle ? `${gt`Settings`} · ${item.sectionTitle}` : gt`Settings`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.label, item.value, subtitle].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: Boolean(item.disabled) }}
      disabled={item.disabled}
      className={cn(
        "min-h-[65px] w-full max-w-[660px] flex-row items-center gap-3 self-center px-4 py-2 active:bg-subtle",
        item.disabled && "opacity-45",
      )}
      onPress={props.onPress}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <SymbolView name={item.icon} size={18} tintColorClassName="accent-icon-muted" />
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
          {item.value ? (
            <AppText className="text-xs text-foreground-muted" numberOfLines={1}>
              {item.value}
            </AppText>
          ) : null}
        </View>
        <View className="pl-[26px]">
          <AppText className="text-xs text-foreground-muted" numberOfLines={1}>
            {subtitle}
          </AppText>
        </View>
      </View>
      <SymbolView
        name="chevron.right"
        size={14}
        tintColorClassName="accent-chevron"
        type="monochrome"
        weight="semibold"
      />
    </Pressable>
  );
}

function ThreadSearchRow(props: {
  readonly item: ThreadSearchResultItem;
  readonly query: string;
  readonly matchedQuery: string;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { project, projectIconFallbacks, message, timeLabel } = props.item;
  const environmentId =
    props.item.kind === "thread"
      ? props.item.thread.environmentId
      : props.item.pendingTask.environmentId;
  const isDraft = props.item.kind === "pending" && props.item.pendingTask.kind === "draft";
  const isQueued = props.item.kind === "pending" && props.item.pendingTask.kind === "pending";
  const title = props.item.title || gt`New thread`;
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
            environmentId={environmentId}
            projectTitle={project.title}
            workspaceRoot={project.workspaceRoot}
            faviconPath={project.faviconPath}
            projectIcon={project.projectIcon}
            fallbackProjects={projectIconFallbacks}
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
        {isDraft ? (
          <AppText className="text-xs font-t3-bold text-adaptive-amber-700-300">
            <T>Draft</T>
          </AppText>
        ) : timeLabel ? (
          <AppText className="text-xs text-foreground-muted">{timeLabel}</AppText>
        ) : null}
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
        ) : isQueued ? (
          <AppText className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
            <T>Sends on reconnect</T>
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}
