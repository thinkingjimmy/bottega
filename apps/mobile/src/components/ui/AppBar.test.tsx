import { act, createContext, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

const header = vi.hoisted(() => ({
  options: {} as Record<string, unknown>,
  mailSearchToolbar: false,
  capturedToolbarItem: null as Record<string, unknown> | null,
}));

vi.mock("react-native", () => ({
  View: (props: { readonly children?: ReactNode }) => props.children,
}));
vi.mock("gt-react-native", () => ({
  useGT: () => (text: unknown) => String(text),
  useLocale: () => "en",
  useMessages: () => (message: string) => message,
}));
vi.mock("@react-navigation/native", () => ({
  NavigationContext: createContext(undefined),
  NavigationRouteContext: createContext(undefined),
}));
// Like React Navigation's setOptions, each write merges over the screen's earlier options.
vi.mock("../../native/StackHeader", () => ({
  NativeStackScreenOptions: (props: { readonly options: Record<string, unknown> }) => {
    header.options = { ...header.options, ...props.options };
    return null;
  },
  useScreenOptionsWriter: () => null,
}));
vi.mock("./Toolbar", () => {
  const Toolbar = () => null;
  return { Toolbar: Object.assign(Toolbar, { Button: () => null, Custom: () => null }) };
});
vi.mock("./AppActivityIndicator", () => ({ AppActivityIndicator: () => null }));
vi.mock("./nativeHeaderMenu.ios", () => ({ createNativeHeaderMenu: () => null }));
vi.mock("./ScreenHeaderButton", () => ({ ScreenHeaderButton: () => null }));
vi.mock("./useControlTheme", () => ({ useControlTheme: () => ({ colors: {} }) }));
vi.mock("../../native/NativeWorkspaceColumns", () => ({
  useNativeWorkspaceColumnsSupported: () => false,
}));
vi.mock("../../native/native-layout-metrics", () => ({ useDeviceType: () => "phone" }));
vi.mock("../../native/use-native-mail-search-toolbar", () => ({
  useNativeMailSearchToolbar: () => header.mailSearchToolbar,
}));
vi.mock("../../features/layout/AdaptiveWorkspaceLayout", () => ({
  useAdaptiveWorkspaceLayout: () => ({ layout: { usesSplitView: false } }),
}));
vi.mock("../../features/layout/useSidebarToggle", () => ({ useSidebarToggle: () => null }));
vi.mock("../../features/layout/inspector-bar-store", () => ({
  InspectorCloseContext: createContext(null),
  // bottega: AppBar reads InspectorOverviewContext for split-inspector overview navigation.
  InspectorOverviewContext: createContext(null),
}));
// bottega: Mock Bottega iOS workspace dock/search helpers and native-glass capability imported by AppBar.tsx.
vi.mock("../../native/native-glass", () => ({
  NATIVE_LIQUID_GLASS_SUPPORTED: true,
}));
vi.mock("../../features/apps/workspace/useIosWorkspaceTabBar", () => ({
  useIosAppBarCompose: () => null,
}));
vi.mock("../../features/apps/workspace/NativeSearchDismissObserver", () => ({
  NativeSearchDismissObserver: () => null,
}));
vi.mock("../../lib/device-type", () => ({
  isDuoDevice: () => false,
}));
vi.mock("../../features/layout/native-mail-search-toolbar", () => ({
  createNativeMailSearchToolbarItem: (input: Record<string, unknown>) => {
    header.capturedToolbarItem = input;
    return input;
  },
  NATIVE_MAIL_SEARCH_TOOLBAR_SUPPORTED: false,
}));
vi.mock("../../features/settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeVariables: {} }),
}));

import { AppBar } from "./AppBar";

let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  header.options = {};
  header.mailSearchToolbar = false;
  header.capturedToolbarItem = null;
});

it("turns swipe-back on again when a guarded form has nothing left to lose", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appBarRoot = createRoot(document.createElement("div"));
  root = appBarRoot;
  const render = (guardBack: boolean) =>
    act(() =>
      appBarRoot.render(<AppBar title="Edit task" onBack={() => {}} guardBack={guardBack} />),
    );

  render(true);
  expect(header.options).toMatchObject({ gestureEnabled: false, headerBackVisible: false });

  render(false);
  expect(header.options).toMatchObject({ gestureEnabled: true, headerBackVisible: true });
});

// bottega: Regression test ensuring compact iOS mail-search filter menus preserve SF Symbol icons.
it("forwards SF Symbol icons into compact iOS mail-search filter menus", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  header.mailSearchToolbar = true;
  const appBarRoot = createRoot(document.createElement("div"));
  root = appBarRoot;
  act(() =>
    appBarRoot.render(
      <AppBar
        title="Archived threads"
        search={{
          value: "",
          onChangeText: () => {},
          placeholder: "Search",
          compactToolbar: true,
        }}
        menus={[
          {
            title: "Archived thread options",
            icon: "line.3.horizontal.decrease.circle",
            items: [
              {
                id: "environment",
                title: "Environment",
                items: [
                  {
                    id: "environment:mini",
                    title: "Mac mini",
                    icon: "macmini",
                    selected: false,
                    onPress: () => {},
                  },
                ],
              },
            ],
          },
        ]}
      />,
    ),
  );
  const toolbarFactory = header.options.unstable_headerToolbarItems as () => unknown[];
  toolbarFactory();
  expect(header.capturedToolbarItem).toMatchObject({
    filterMenu: {
      title: "Archived thread options",
      items: [
        {
          type: "submenu",
          title: "Environment",
          items: [
            {
              type: "action",
              title: "Mac mini",
              icon: { type: "sfSymbol", name: "macmini" },
            },
          ],
        },
      ],
    },
  });
});
