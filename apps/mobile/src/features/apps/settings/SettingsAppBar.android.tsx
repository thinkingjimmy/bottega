/**
 * [INPUT]: Settings AppBar props, search state, menus, actions, and split-panel contexts.
 * [OUTPUT]: An iOS-style centered navigation bar for Android Settings screens and split panels.
 * [POS]: Replaces the Material TopAppBar inside SettingsScreen on Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { Fragment, type RefObject, use, useRef, useState } from "react";
import { Keyboard, Pressable, type TextInputInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidAnchoredMenu } from "../../../components/ui/AndroidAnchoredMenu.android";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import type {
  AppBarMenuItem,
  AppBarProps,
  AppBarSearch,
} from "../../../components/ui/AppBar.types";
import { SymbolView, type AppSymbolName } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { BottomSheetContext } from "../../../components/ui/BottomSheetContext";
import { Button } from "../../../components/ui/Button";
import { splitAndroidHeaderActions } from "../../../components/ui/headerMenu.android";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../../components/ui/menuActionItems";
import { AndroidWorkspaceDetailPanelContext } from "../../../components/ui/Pane";
import { RoutedFormSheetContext } from "../../../components/ui/RoutedFormSheetContext";
import { SearchField } from "../../../components/ui/SearchField";
import { useAndroidControlSizing } from "../../../components/ui/useAndroidControlSizing";
import { useHardwareBack } from "../../../lib/backHandler";
import { cn } from "../../../lib/cn";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { InspectorCloseContext, InspectorOverviewContext } from "../../layout/inspector-bar-store";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";

function selectMenuItem(items: ReadonlyArray<AppBarMenuItem>, id: string) {
  const action = findAppBarMenuItem(items, id);
  if (action && !action.disabled) action.onPress();
}

interface SearchState {
  readonly searching: boolean;
  readonly open: () => void;
  readonly close: () => void;
  readonly inputRef: RefObject<TextInputInstance | null>;
}

function IosHeaderIconButton(props: {
  readonly testID?: string | undefined;
  readonly accessibilityLabel: string;
  readonly icon: AppSymbolName;
  readonly badge?: string | undefined;
  readonly onPress?: () => void;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  readonly iconScale?: number;
  readonly pill?: boolean;
  readonly iconSize?: number;
  readonly opticalOffsetX?: number;
}) {
  const disabled = Boolean(props.disabled);
  const pill = props.pill ?? true;
  const glyphSize = (props.iconSize ?? 18) * (props.iconScale ?? 1);
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled, selected: props.selected }}
      disabled={disabled}
      hitSlop={4}
      onPress={props.onPress}
      className={cn(
        "relative size-10 items-center justify-center rounded-full",
        pill ? "bg-grouped-card active:opacity-65" : "active:bg-thread-hover",
        disabled && "opacity-45",
      )}
    >
      <View
        style={
          props.opticalOffsetX ? { transform: [{ translateX: props.opticalOffsetX }] } : undefined
        }
      >
        <SymbolView
          name={props.icon}
          size={glyphSize}
          tintColorClassName={disabled ? "accent-icon-subtle" : "accent-icon"}
          type="monochrome"
        />
      </View>
      {props.badge ? (
        <View
          pointerEvents="none"
          className={cn(
            "absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 bg-primary px-1",
            pill ? "border-screen" : "border-drawer",
          )}
        >
          <AppText
            allowFontScaling={false}
            className="text-[10px] leading-3 font-t3-bold tabular-nums text-primary-foreground"
          >
            {props.badge}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

export function SettingsAppBar(barProps: AppBarProps) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const props: AppBarProps = {
    ...barProps,
    onBack:
      barProps.onBack ??
      (layout.usesSplitView ? barProps.backInSplitView?.onPress : barProps.onBackToList),
  };
  return props.search && props.search.mode !== "trigger" ? (
    <SearchableSettingsAppBar {...props} search={props.search} />
  ) : (
    <SettingsAppBarView {...props} />
  );
}

function SearchableSettingsAppBar(props: AppBarProps & { readonly search: AppBarSearch }) {
  const { search } = props;
  const [searchOpen, setSearchOpen] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  const inline = search.mode === "inline";
  const controlled = search.active !== undefined;
  const searching =
    inline || (controlled ? search.active === true : searchOpen || search.value.length > 0);
  const open = () => {
    if (!controlled) setSearchOpen(true);
    search.onOpen?.();
    inputRef.current?.focus();
  };
  const close = () => {
    if (!controlled) {
      search.onChangeText("");
      setSearchOpen(false);
      Keyboard.dismiss();
    }
    search.onClose?.();
  };
  useHardwareBack(searching && !inline && !controlled, () => {
    close();
    return true;
  });
  return <SettingsAppBarView {...props} searchState={{ searching, open, close, inputRef }} />;
}

function SettingsAppBarView(props: AppBarProps & { readonly searchState?: SearchState }) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { scale } = useAndroidControlSizing();
  const { search, searchState } = props;
  const inFormSheet = use(RoutedFormSheetContext);
  const inBottomSheet = use(BottomSheetContext);
  const inDetailPanel = use(AndroidWorkspaceDetailPanelContext);
  const closeInspector = use(InspectorCloseContext);
  const openInspectorOverview = use(InspectorOverviewContext);
  const { themeVariables } = useAppearancePreferences();

  const [headerWidth, setHeaderWidth] = useState(0);
  const [leadingWidth, setLeadingWidth] = useState(0);
  const [trailingWidth, setTrailingWidth] = useState(0);

  const panel =
    props.androidPanel ??
    (inDetailPanel && !props.sheet && !inFormSheet && !inBottomSheet ? "content" : undefined);
  const isSidebar = panel === "sidebar";
  const pillButtons = !isSidebar;
  const barHeight = Math.max(48, Math.round(48 * scale));
  const paddingTop = panel
    ? 0
    : props.sheet || inFormSheet
      ? Math.round(8 * scale)
      : Math.max(insets.top, Math.round(8 * scale));
  const paddingBottom = Math.round(4 * scale);

  const inline = search?.mode === "inline";
  const triggerSearch = search?.mode === "trigger";
  const searching = !triggerSearch && searchState?.searching === true;
  const openSearch = () => (triggerSearch ? search?.onOpen?.() : searchState?.open());
  const closeSearch = () => searchState?.close();

  const rawActions = props.refresh
    ? [
        ...(props.actions ?? []),
        { ...props.refresh, icon: "arrow.clockwise" as const, overflowOnly: !inBottomSheet },
      ]
    : (props.actions ?? []);
  const { visibleActions, overflowActions } = splitAndroidHeaderActions(
    rawActions,
    headerWidth >= 600,
  );

  const searchLabel = search?.accessibilityLabel ?? search?.placeholder ?? "";
  const searchAction =
    search && !inline
      ? {
          testID: search.testID,
          accessibilityLabel: searchLabel,
          icon: "magnifyingglass" as const,
          onPress: openSearch,
        }
      : undefined;

  const searchField =
    search && searchState ? (
      <SearchField
        inputRef={searchState.inputRef}
        accessibilityLabel={searchLabel}
        clearAccessibilityLabel={search.clearAccessibilityLabel ?? gt`Clear search`}
        placeholder={
          search.compactToolbar
            ? (search.compactPlaceholder ?? search.placeholder)
            : search.placeholder
        }
        value={search.value}
        onChangeText={search.onChangeText}
        autoFocus={!inline}
      />
    ) : null;

  const activeMenus = props.menus?.filter((menu) => !menu.hidden);
  const menuView = activeMenus?.map((menu) =>
    menu.onPress ? (
      <IosHeaderIconButton
        key={menu.testID ?? menu.title}
        testID={menu.testID}
        accessibilityLabel={menu.title}
        icon={menu.icon}
        badge={menu.badge}
        pill={pillButtons}
        onPress={menu.onPress}
      />
    ) : (
      <AndroidAnchoredMenu
        key={menu.title}
        actions={menuActionsFromAppBarItems(menu.items)}
        title={menu.status ?? menu.title}
        onPressAction={({ nativeEvent }) => selectMenuItem(menu.items, nativeEvent.event)}
      >
        {(open) => (
          <IosHeaderIconButton
            accessibilityLabel={menu.title}
            icon={menu.icon}
            pill={pillButtons}
            onPress={open}
          />
        )}
      </AndroidAnchoredMenu>
    ),
  );
  const menuSheets = props.menus?.map((menu, index) =>
    menu.sheet ? (
      <Fragment key={menu.testID ?? `${menu.title}-${index}`}>{menu.sheet}</Fragment>
    ) : null,
  );

  const confirmButton = props.confirm ? (
    <View className="self-center">
      <Button
        label={props.confirm.label}
        tone="text"
        loading={props.confirm.loading}
        disabled={props.confirm.disabled}
        onPress={props.confirm.onPress}
      />
    </View>
  ) : null;

  const options =
    props.embedded || props.sheet || isSidebar ? null : (
      <NativeStackScreenOptions
        options={{
          ...(props.matchSearchSurface
            ? { contentStyle: { backgroundColor: themeVariables["--color-screen"] } }
            : undefined),
          headerShown: false,
          title: props.title,
        }}
        optionsVersion={props.optionsVersion}
      />
    );

  const effectiveBack = props.onClose
    ? undefined
    : (props.onBack ?? openInspectorOverview ?? undefined);
  const leadingSlot = props.onClose ? (
    <IosHeaderIconButton
      accessibilityLabel={props.closeAccessibilityLabel ?? gt`Close`}
      icon="xmark"
      pill={pillButtons}
      onPress={props.onClose}
    />
  ) : props.leading ? (
    props.leading
  ) : effectiveBack ? (
    <IosHeaderIconButton
      accessibilityLabel={gt`Back`}
      icon="chevron.left"
      iconSize={20}
      opticalOffsetX={-1}
      pill={pillButtons}
      onPress={effectiveBack}
    />
  ) : null;
  const sidebarTitleSlot =
    isSidebar && !leadingSlot && props.title ? (
      <AppText
        textRole="headline"
        numberOfLines={1}
        ellipsizeMode="tail"
        className="px-1 font-t3-semibold text-foreground"
      >
        {props.title}
      </AppText>
    ) : null;

  const hasTrailing =
    visibleActions.length > 0 ||
    overflowActions.length > 0 ||
    (menuView?.length ?? 0) > 0 ||
    Boolean(searchAction) ||
    Boolean(props.trailing) ||
    Boolean(confirmButton) ||
    Boolean(closeInspector);

  const trailingSlot = hasTrailing ? (
    <View className="flex-row items-center gap-1.5">
      {visibleActions.map((action) =>
        action.loading ? (
          <View
            key={action.accessibilityLabel}
            accessibilityLabel={action.accessibilityLabel}
            className="size-10 items-center justify-center"
          >
            <AppActivityIndicator colorClassName="accent-icon" />
          </View>
        ) : (
          <IosHeaderIconButton
            key={action.accessibilityLabel}
            accessibilityLabel={action.accessibilityLabel}
            disabled={action.disabled}
            selected={action.selected}
            icon={action.icon}
            iconScale={action.iconScale}
            pill={pillButtons}
            onPress={action.onPress}
          />
        ),
      )}
      {menuView}
      {searchAction ? (
        <IosHeaderIconButton
          testID={searchAction.testID}
          accessibilityLabel={searchAction.accessibilityLabel}
          icon={searchAction.icon}
          pill={pillButtons}
          onPress={searchAction.onPress}
        />
      ) : null}
      {overflowActions.length > 0 ? (
        <AndroidAnchoredMenu
          actions={overflowActions.map((action, index) => ({
            id: String(index),
            title: action.accessibilityLabel,
            subtitle: action.subtitle,
            state: action.selected ? "on" : undefined,
            attributes: {
              disabled: Boolean(action.disabled),
              destructive: action.destructive,
            },
          }))}
          onPressAction={({ nativeEvent }) => overflowActions[Number(nativeEvent.event)]?.onPress()}
        >
          {(open) => (
            <IosHeaderIconButton
              accessibilityLabel={gt`More actions`}
              icon="ellipsis"
              pill={pillButtons}
              onPress={open}
            />
          )}
        </AndroidAnchoredMenu>
      ) : null}
      {props.trailing}
      {confirmButton}
      {closeInspector ? (
        <IosHeaderIconButton
          accessibilityLabel={gt`Close inspector`}
          icon="xmark"
          pill={pillButtons}
          onPress={closeInspector}
        />
      ) : null}
    </View>
  ) : null;

  const sideInset = Math.max(
    leadingSlot ? Math.max(leadingWidth, 40) : 0,
    hasTrailing ? Math.max(trailingWidth, 40) : 0,
  );

  if (search && searching) {
    return (
      <>
        {options}
        <View
          className={isSidebar ? "" : "bg-screen"}
          style={{ paddingTop, paddingBottom, paddingHorizontal: 12 }}
        >
          <View className="flex-row items-center gap-2" style={{ minHeight: barHeight }}>
            {inline ? (
              props.onClose ? (
                <IosHeaderIconButton
                  accessibilityLabel={props.closeAccessibilityLabel ?? gt`Close`}
                  icon="xmark"
                  pill={pillButtons}
                  onPress={props.onClose}
                />
              ) : effectiveBack ? (
                <IosHeaderIconButton
                  accessibilityLabel={gt`Back`}
                  icon="chevron.left"
                  iconSize={20}
                  opticalOffsetX={-1}
                  pill={pillButtons}
                  onPress={effectiveBack}
                />
              ) : null
            ) : (
              <IosHeaderIconButton
                accessibilityLabel={search.closeAccessibilityLabel ?? gt`Close search`}
                icon="chevron.left"
                iconSize={20}
                opticalOffsetX={-1}
                pill={pillButtons}
                onPress={closeSearch}
              />
            )}
            {searchField}
            {inline ? menuView : null}
            {inline ? confirmButton : null}
          </View>
        </View>
        {menuSheets}
      </>
    );
  }

  return (
    <>
      {options}
      <View
        onLayout={(event) => setHeaderWidth(event.nativeEvent.layout.width)}
        className={isSidebar ? "" : "bg-screen"}
        style={{ paddingTop, paddingBottom }}
      >
        {inFormSheet ? (
          <View
            pointerEvents="none"
            className="absolute top-1 h-1 w-8 self-center rounded-full bg-foreground-muted/35"
          />
        ) : null}
        <View className="relative flex-row items-center px-3" style={{ height: barHeight }}>
          <View
            collapsable={false}
            className="min-w-0 shrink flex-row items-center"
            onLayout={(event) => setLeadingWidth(event.nativeEvent.layout.width)}
          >
            {leadingSlot ?? sidebarTitleSlot}
          </View>
          <View className="flex-1" />
          <View
            collapsable={false}
            className="shrink-0 flex-row items-center"
            onLayout={(event) => setTrailingWidth(event.nativeEvent.layout.width)}
          >
            {trailingSlot}
          </View>
          {!isSidebar && (props.titleContent || props.title) ? (
            <View
              pointerEvents={props.titleContent ? "box-none" : "none"}
              className="absolute inset-y-0 items-center justify-center"
              style={{ left: sideInset + 16, right: sideInset + 16 }}
            >
              {props.titleContent ? (
                props.titleContent
              ) : (
                <>
                  <AppText
                    textRole="headline"
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    className="text-center font-t3-semibold text-foreground"
                  >
                    {props.title}
                  </AppText>
                  {props.subtitle ? (
                    <AppText
                      textRole="caption"
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      className="text-center text-foreground-muted"
                    >
                      {props.subtitle}
                    </AppText>
                  ) : null}
                </>
              )}
            </View>
          ) : null}
        </View>
      </View>
      {menuSheets}
    </>
  );
}
