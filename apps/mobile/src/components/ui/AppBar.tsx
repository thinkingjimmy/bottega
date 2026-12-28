/**
 * [INPUT]: Screen titles, actions, search, and workspace navigation contexts.
 * [OUTPUT]: Native iOS header options and toolbar controls.
 * [POS]: Adapts the shared mobile AppBar contract to UIKit.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT, useLocale, useMessages } from "gt-react-native";

import { Toolbar } from "./Toolbar";
import { AppActivityIndicator } from "./AppActivityIndicator";
import type {
  HeaderBarButtonMailSearchToolbarItem,
  SearchBarCommands,
  StackHeaderMenuIOS,
} from "react-native-screens";
import { NavigationContext, NavigationRouteContext } from "@react-navigation/native";
import { use, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { View } from "react-native";
import { createNativeHeaderMenu } from "./nativeHeaderMenu.ios";
import { ScreenHeaderButton } from "./ScreenHeaderButton";
import { NativeStackScreenOptions, useScreenOptionsWriter } from "../../native/StackHeader";
import { useNativeWorkspaceColumnsSupported } from "../../native/NativeWorkspaceColumns";
import { useDeviceType } from "../../native/native-layout-metrics";
import { isDuoDevice } from "../../lib/device-type";
import { useAdaptiveWorkspaceLayout } from "../../features/layout/AdaptiveWorkspaceLayout";
import { useSidebarToggle } from "../../features/layout/useSidebarToggle";
import {
  InspectorCloseContext,
  InspectorOverviewContext,
} from "../../features/layout/inspector-bar-store";
import {
  createNativeMailSearchToolbarItem,
  NATIVE_MAIL_SEARCH_TOOLBAR_SUPPORTED,
} from "../../features/layout/native-mail-search-toolbar";
import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import type { AppBarAction, AppBarMenu, AppBarMenuItem, AppBarProps } from "./AppBar.types";
import type { AppSymbolName } from "./AppSymbol";
import { useNativeMailSearchToolbar } from "../../native/use-native-mail-search-toolbar";
import { useControlTheme } from "./useControlTheme";
// bottega: Share iOS workspace compose ownership with the workspace dock and native columns.
import { useIosAppBarCompose } from "../../features/apps/workspace/useIosWorkspaceTabBar";
// bottega: Sync controlled search text when iOS 27's integrated close button skips UISearchBarDelegate callbacks.
import { NativeSearchDismissObserver } from "../../features/apps/workspace/NativeSearchDismissObserver";
import { resolveAppBarSearchDismissAction } from "../../features/apps/workspace/iosSearchDismiss.logic";
// bottega: Size iOS title-menu truncation to Bottega's native title font, bar margins, and live button counts.
import { formatIosAppBarTitleMenu } from "../../features/apps/workspace/iosThreadMenuTitle.logic";
// bottega: Forward SF Symbol icons to compact iOS mail-search filter menus so environment choices show machine icons.
import { toIosMailFilterMenuItems } from "../../features/apps/workspace/iosMailFilterMenu.logic";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";

export const listSearchMode = "inline";

function iosIcon(icon: AppSymbolName) {
  return typeof icon === "string" ? icon : icon.ios;
}

function titleMenu(items: ReadonlyArray<AppBarMenuItem>, id: string): StackHeaderMenuIOS {
  return {
    id,
    type: "menu",
    children: items.map((item) => {
      const childId = `${id}:${item.id}`;
      const icon = item.icon ? { type: "sfSymbol" as const, name: item.icon } : undefined;
      return "items" in item
        ? { ...titleMenu(item.items, childId), title: item.title, icon }
        : { ...item, id: childId, type: "menuItem", itemType: "action", icon };
    }),
  };
}

type MailMenu = NonNullable<HeaderBarButtonMailSearchToolbarItem["filterMenu"]>;
function mailMenuItems(items: ReadonlyArray<AppBarMenuItem>): MailMenu["items"] {
  // bottega: Forward SF Symbol icons to compact iOS mail-search filter menus so environment choices show machine icons.
  return toIosMailFilterMenuItems(items);
}

export function AppBar(props: AppBarProps) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const deviceType = useDeviceType();
  const headerId = useId();
  const { layout } = useAdaptiveWorkspaceLayout();
  const sidebarToggle = useSidebarToggle();
  const closeInspector = use(InspectorCloseContext);
  const openInspectorOverview = use(InspectorOverviewContext);
  const setOptions = useScreenOptionsWriter();
  const ownsInspectorBar = closeInspector !== null && !props.embedded && !props.sheet;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an inspector pane that stops drawing its bar must not leave it in the out-of-tree inspector bar
  useLayoutEffect(() => {
    if (!ownsInspectorBar || !setOptions) return;
    setOptions({ headerShown: true });
    return () => setOptions({ headerShown: false });
  }, [ownsInspectorBar, setOptions]);
  const splitBackPress = props.backInSplitView?.onPress ?? props.onBack;
  const splitBack =
    layout.usesSplitView && props.backInSplitView && splitBackPress
      ? { ...props.backInSplitView, onPress: splitBackPress }
      : null;
  const navigation = use(NavigationContext);
  const route = use(NavigationRouteContext);
  // A thread opened from another thread sits on it, not beside the list, so it keeps Back.
  const threadBelow = useSyncExternalStore(
    (onChange) => navigation?.addListener("state", onChange) ?? (() => {}),
    () => {
      const routes = navigation?.getState()?.routes;
      const index = routes?.findIndex((candidate) => candidate.key === route?.key) ?? -1;
      return route?.name === "Thread" && index > 0 && routes?.[index - 1]?.name === "Thread";
    },
  );
  const listBeside = layout.usesSplitView && props.onBackToList !== undefined && !threadBelow;
  // bottega: Prefer an explicit inspector Back handler (such as child subagent -> Agents) over jumping straight to the surface launcher.
  const rootBack =
    ownsInspectorBar && props.onBack
      ? props.onBack
      : (openInspectorOverview ??
        (!layout.usesSplitView && props.onBackToList && navigation?.canGoBack() === false
          ? props.onBackToList
          : props.guardBack && props.onBack
            ? props.onBack
            : null));
  // bottega: Suppress header New chat whenever the iOS workspace dock or Duo column bar owns it.
  const compose = useIosAppBarCompose(props.onCompose);
  const { themeVariables } = useAppearancePreferences();
  const { colors } = useControlTheme();
  const usesNativeMailSearchToolbar = useNativeMailSearchToolbar();
  // bottega: Null relinquishes the search toolbar when a sibling tab uses the same route.
  const search = props.search ?? undefined;
  const { menus } = props;
  const menu = menus?.[0];
  const localSearchBarRef = useRef<SearchBarCommands>(null);
  const searchBarRef = search?.nativeRef ?? localSearchBarRef;
  const nativeSearchText = useRef(search?.value ?? "");
  const searchValue = search?.value;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native search bar keeps its own text; a value the caller changes (a reset) has to be pushed into it
  useLayoutEffect(() => {
    if (searchValue === undefined || searchValue === nativeSearchText.current) return;
    nativeSearchText.current = searchValue;
    searchBarRef.current?.setText(searchValue);
  }, [searchValue, searchBarRef]);
  const reportSearchText = (text: string) => {
    nativeSearchText.current = text;
    search?.onChangeText(text);
  };
  // bottega: Clear both the native field and controlled query when iOS 27's integrated close button dismisses UISearchController.
  const handleNativeSearchDismiss = ({ text }: { readonly text: string }) => {
    const action = resolveAppBarSearchDismissAction({
      currentText: nativeSearchText.current,
      dismissedText: text,
    });
    if (action === "ignore") return;
    if (action === "clear-native-and-query") searchBarRef.current?.setText("");
    if (nativeSearchText.current !== "") reportSearchText("");
  };
  const compactSearch =
    search !== undefined &&
    (search.compactToolbar ?? !layout.usesSplitView) &&
    usesNativeMailSearchToolbar;
  const trailingMenus = compactSearch ? (menus?.slice(1) ?? []) : (menus ?? []);
  // The Duo's vertical bar never overflows: items that don't fit slide under the workspace tabs,
  // and a Live Activity pushes them down further. More than one tool shares one menu there.
  const groupTrailing =
    usesNativeWorkspaceColumns &&
    isDuoDevice(deviceType) &&
    props.onClose === undefined &&
    (props.actions?.length ?? 0) + trailingMenus.length > 1;
  const inOverflow = (action: AppBarAction) => groupTrailing || action.overflowOnly === true;
  const actions = (props.actions ?? []).filter((action) => !inOverflow(action));
  const overflowItems = (props.actions ?? []).filter(inOverflow).map((action) => ({
    id: action.accessibilityLabel,
    title: action.accessibilityLabel,
    icon: iosIcon(action.icon),
    subtitle: action.subtitle,
    disabled: action.disabled || action.loading,
    selected: action.selected,
    destructive: action.destructive,
    onPress: action.onPress,
  }));
  const overflowMenu = trailingMenus.find((menu) => menu.icon === "ellipsis");
  const visibleMenus: ReadonlyArray<AppBarMenu> = groupTrailing
    ? [
        {
          title: gt`More actions`,
          icon: "ellipsis",
          items: [
            ...overflowItems,
            ...trailingMenus.map((menu) => ({
              id: menu.title,
              title: menu.title,
              icon: iosIcon(menu.icon),
              items: menu.items,
            })),
          ],
        },
      ]
    : overflowItems.length === 0
      ? trailingMenus
      : overflowMenu
        ? trailingMenus.map((menu) =>
            menu === overflowMenu ? { ...menu, items: [...menu.items, ...overflowItems] } : menu,
          )
        : [...trailingMenus, { title: gt`More actions`, icon: "ellipsis", items: overflowItems }];
  // Where the mail toolbar isn't used, the Duo keeps search at the bottom of the pane like its
  // workspace lists; elsewhere inline search is a button in the bar.
  const duoBottomSearch =
    search !== undefined &&
    !compactSearch &&
    NATIVE_MAIL_SEARCH_TOOLBAR_SUPPORTED &&
    isDuoDevice(deviceType);
  if (props.embedded || props.sheet) return null;
  // bottega: Size iOS title-menu truncation to Bottega's native title font, bar margins, and live button counts.
  const { title, subtitle } =
    props.titleMenu?.items.length && !groupTrailing
      ? formatIosAppBarTitleMenu({
          title: props.title,
          subtitle: props.subtitle ?? "",
          paneWidth: props.titleMenu.paneWidth,
          subtitleAccent: props.subtitleAccent,
          nativeSubtitleSupported: NATIVE_LIQUID_GLASS_SUPPORTED,
          hasClose: props.onClose !== undefined,
          hasLeadingAction: props.leadingAction !== undefined,
          hasRootBack: rootBack !== null,
          hasSplitBack: splitBack !== null,
          hasSidebarToggle: sidebarToggle !== null,
          hasCompose: compose !== undefined,
          hasOpenInspectorOverview: openInspectorOverview !== null,
          listBeside,
          guardBack: Boolean(props.guardBack && props.onBack),
          canGoBack: navigation?.canGoBack() !== false,
          hasCloseInspector: closeInspector !== null,
          actionCount: actions.length,
          menuCount: visibleMenus.length,
          hasConfirm: props.confirm !== undefined,
        })
      : props;
  return (
    <>
      <NativeStackScreenOptions
        optionsVersion={[props.optionsVersion, compactSearch ? menu : undefined, locale]}
        options={{
          headerShown: true,
          headerBackVisible:
            props.onClose === undefined &&
            splitBack === null &&
            openInspectorOverview === null &&
            !listBeside &&
            !(props.guardBack && props.onBack),
          // bottega: Restore swipe-back when guardBack returns to false on the same route.
          ...(props.guardBack !== undefined ? { gestureEnabled: !props.guardBack } : undefined),
          // bottega: UIKit lays out the title and subtitle together on iOS.
          title,
          headerTitleMenu: props.titleMenu?.items.length
            ? titleMenu(props.titleMenu.items, headerId)
            : undefined,
          unstable_headerSubtitle: subtitle || undefined,
          // Always set, so a header that drops the accent goes back to the system style.
          headerSubtitleStyle: props.subtitleAccent
            ? { color: colors["--color-primary-text"], fontSize: 13 }
            : undefined,
          ...(props.matchSearchSurface
            ? { contentStyle: { backgroundColor: themeVariables["--color-sheet-solid"] } }
            : undefined),
          ...(search
            ? {
                unstable_headerToolbarItems: compactSearch
                  ? () => [
                      createNativeMailSearchToolbarItem(
                        {
                          showsSearchDismissButton: true,
                          placeholder: search.compactPlaceholder ?? search.placeholder,
                          // bottega: Echo only changes made outside the native field, preserving its selection and IME.
                          onSearchTextChange: reportSearchText,
                          searchTextChangeId: `${headerId}-search-text`,
                          ...(menu
                            ? {
                                filterButtonId: `${headerId}-filter`,
                                filterSystemImageName: iosIcon(menu.icon),
                                filterMenu: { title: menu.title, items: mailMenuItems(menu.items) },
                              }
                            : undefined),
                        },
                        m,
                      ),
                    ]
                  : () => [],
                headerSearchBarOptions: compactSearch
                  ? search.nativeRef && { ref: search.nativeRef, obscureBackground: false }
                  : {
                      allowToolbarIntegration: true,
                      ...(duoBottomSearch
                        ? { placement: "integrated" as const }
                        : NATIVE_MAIL_SEARCH_TOOLBAR_SUPPORTED && search.mode === "inline"
                          ? { placement: "integratedButton" as const }
                          : undefined),
                      autoCapitalize: "none",
                      hideNavigationBar: false,
                      ...(search.mode === "inline" || duoBottomSearch
                        ? { obscureBackground: false }
                        : undefined),
                      placeholder: search.placeholder,
                      ref: searchBarRef,
                      onChangeText: (event) => reportSearchText(event.nativeEvent.text),
                      onCancelButtonPress: () => reportSearchText(""),
                    },
              }
            : props.search === null
              ? { unstable_headerToolbarItems: () => [], headerSearchBarOptions: undefined }
              : undefined),
        }}
      />
      {props.onClose ? (
        <Toolbar placement="left">
          <Toolbar.Button
            icon="xmark"
            accessibilityLabel={props.closeAccessibilityLabel ?? gt`Close`}
            onPress={props.onClose}
          />
        </Toolbar>
      ) : props.leadingAction || rootBack || splitBack || sidebarToggle || compose ? (
        <Toolbar placement="left">
          {/* bottega: Place an inspector leading action (e.g., maximize) in the first left slot before Back. */}
          {props.leadingAction ? (
            <ScreenHeaderButton
              {...props.leadingAction}
              icon={iosIcon(props.leadingAction.icon)}
              separateBackground
            />
          ) : null}
          {rootBack ? (
            <ScreenHeaderButton
              accessibilityLabel={gt`Back`}
              icon="chevron.left"
              onPress={rootBack}
              separateBackground
            />
          ) : null}
          {splitBack ? <ScreenHeaderButton {...splitBack} /> : null}
          {sidebarToggle ? (
            <ScreenHeaderButton
              axisBehavior={usesNativeWorkspaceColumns ? "horizontalOnly" : undefined}
              accessibilityLabel={sidebarToggle.accessibilityLabel}
              icon={sidebarToggle.icon}
              onPress={sidebarToggle.onPress}
              separateBackground={splitBack ? splitBack.separateBackground : true}
            />
          ) : null}
          {compose ? (
            <ScreenHeaderButton
              accessibilityLabel={gt`New task`}
              label={gt`New task`}
              icon="square.and.pencil"
              onPress={compose}
              separateBackground
            />
          ) : null}
        </Toolbar>
      ) : null}
      {actions.length ||
      visibleMenus.length ||
      props.trailing ||
      props.confirm ||
      closeInspector ? (
        <Toolbar placement="right">
          {/* bottega: UIKit places rightBarButtonItems[0] at the far right, so keep inspector close outermost. */}
          {closeInspector ? (
            <ScreenHeaderButton
              accessibilityLabel={gt`Close inspector`}
              icon="xmark"
              onPress={closeInspector}
              separateBackground
            />
          ) : null}
          {actions.map(({ loading, ...action }) =>
            loading ? (
              <Toolbar.Custom key={action.accessibilityLabel}>
                <View
                  accessibilityLabel={action.accessibilityLabel}
                  className="size-9 items-center justify-center"
                >
                  <AppActivityIndicator color={action.tintColor} />
                </View>
              </Toolbar.Custom>
            ) : (
              <ScreenHeaderButton
                key={action.accessibilityLabel}
                {...action}
                icon={iosIcon(action.icon)}
                separateBackground={action.separateBackground ?? true}
              />
            ),
          )}
          {visibleMenus.map(createNativeHeaderMenu)}
          {props.trailing}
          {props.confirm?.loading ? (
            <Toolbar.Custom>
              <View
                className="size-11 items-center justify-center"
                accessible
                accessibilityLabel={props.confirm.label}
                accessibilityState={{ busy: true }}
              >
                <AppActivityIndicator colorClassName="accent-prominent-action" />
              </View>
            </Toolbar.Custom>
          ) : props.confirm ? (
            <Toolbar.Button
              icon={props.confirm.forward ? "arrow.right" : "checkmark"}
              variant="prominent"
              visibilityPriority="high"
              tintColor={colors["--color-prominent-action"]}
              accessibilityLabel={props.confirm.label}
              disabled={props.confirm.disabled}
              onPress={props.confirm.onPress}
            />
          ) : null}
        </Toolbar>
      ) : null}
      {duoBottomSearch ? (
        <Toolbar placement="bottom">
          <Toolbar.SearchBarSlot />
        </Toolbar>
      ) : null}
      {/* bottega: Track native UISearchController dismissal on iOS 27 so controlled search bars clear on close. */}
      {search ? (
        <NativeSearchDismissObserver
          syncKey={`${searchValue ?? ""}:${compactSearch ? "compact" : "inline"}`}
          onDismiss={handleNativeSearchDismiss}
        />
      ) : null}
    </>
  );
}

export type {
  AppBarAction,
  AppBarConfirm,
  AppBarMenu,
  AppBarMenuItem,
  AppBarProps,
  AppBarSearch,
} from "./AppBar.types";
