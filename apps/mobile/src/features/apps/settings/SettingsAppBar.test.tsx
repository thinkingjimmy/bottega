/**
 * [INPUT]: SettingsAppBar with modal search trigger, sheet-backed filter menu, and NativeHeaderToolbar.
 * [OUTPUT]: Regression coverage proving SettingsAppBar passes flat keyed toolbar buttons that NativeHeaderToolbar materializes.
 * [POS]: Guards against Fragment-wrapped trailing items being silently dropped by iOS native header toolbars.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NativeStackHeaderItem } from "@react-navigation/native-stack";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { AppBarProps } from "../../../components/ui/AppBar.types";

type HeaderOptions = {
  unstable_headerRightItems?: () => NativeStackHeaderItem[];
};

const harness = vi.hoisted(() => ({
  rightItems: [] as NativeStackHeaderItem[],
  receivedSearch: undefined as AppBarProps["search"],
}));

vi.mock("@react-navigation/native", async () => {
  const { createContext, use } = await vi.importActual<typeof import("react")>("react");
  const navigation = {
    setOptions(options: HeaderOptions) {
      if (options.unstable_headerRightItems) {
        harness.rightItems = options.unstable_headerRightItems();
      }
    },
  };
  const navigationContext = createContext<typeof navigation | undefined>(navigation);
  return {
    NavigationRouteContext: createContext(undefined),
    NavigationContext: navigationContext,
    useNavigation: () => use(navigationContext) ?? navigation,
    useRoute: () => ({ key: "settings", name: "Settings", params: undefined }),
  };
});

vi.mock("../../../components/ui/Toolbar", async () => {
  const { NativeHeaderToolbar } = await import("../../../native/NativeHeaderToolbar");
  return { Toolbar: NativeHeaderToolbar };
});

vi.mock("../../../components/ui/AppBar", async () => {
  const { NativeHeaderToolbar } = await import("../../../native/NativeHeaderToolbar");
  return {
    AppBar: (props: AppBarProps) => {
      harness.receivedSearch = props.search;
      return <NativeHeaderToolbar placement="right">{props.trailing}</NativeHeaderToolbar>;
    },
  };
});

vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({
    colors: {
      "--color-primary": "#111111",
      "--color-primary-foreground": "#ffffff",
    },
  }),
}));

vi.mock("../../../native/native-glass", () => ({
  NATIVE_LIQUID_GLASS_SUPPORTED: true,
}));

import { NativeHeaderToolbar } from "../../../native/NativeHeaderToolbar";
import { SettingsAppBar } from "./SettingsAppBar";
import { createSettingsFilterToolbarButton } from "./settingsFilterToolbarButton";

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  harness.rightItems = [];
  harness.receivedSearch = undefined;
  vi.unstubAllGlobals();
});

it("materializes modal search and sheet-backed filter buttons in NativeHeaderToolbar", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  root = createRoot(host);
  const onOpenSearch = vi.fn();
  const onOpenFilter = vi.fn();

  act(() =>
    root!.render(
      <SettingsAppBar
        title="Settings"
        search={{
          mode: "trigger",
          testID: "workspace-settings-search",
          value: "",
          onChangeText: () => {},
          placeholder: "Search settings",
          accessibilityLabel: "Search settings",
          onOpen: onOpenSearch,
        }}
        menus={[
          {
            title: "Filters, 2 active",
            icon: "line.3.horizontal.decrease",
            badge: "2",
            testID: "workspace-settings-filter",
            items: [],
            onPress: onOpenFilter,
            sheet: <div data-testid="settings-filter-sheet" />,
          },
          {
            title: "Hidden filter",
            icon: "line.3.horizontal.decrease",
            hidden: true,
            items: [],
            onPress: vi.fn(),
          },
        ]}
      />,
    ),
  );

  expect(harness.receivedSearch).toBeUndefined();
  expect(harness.rightItems).toHaveLength(2);
  expect(harness.rightItems[0]).toMatchObject({
    type: "button",
    identifier: "workspace-settings-search",
    accessibilityLabel: "Search settings",
    sharesBackground: true,
  });
  expect(harness.rightItems[1]).toMatchObject({
    type: "button",
    identifier: "workspace-settings-filter",
    accessibilityLabel: "Filters, 2 active",
    sharesBackground: true,
    badge: { value: "2" },
  });

  if (harness.rightItems[0]?.type === "button") harness.rightItems[0].onPress();
  if (harness.rightItems[1]?.type === "button") harness.rightItems[1].onPress();
  expect(onOpenSearch).toHaveBeenCalledTimes(1);
  expect(onOpenFilter).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[data-testid="settings-filter-sheet"]')).not.toBeNull();
});

it("materializes createSettingsFilterToolbarButton directly inside NativeHeaderToolbar", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  root = createRoot(host);
  const onOpenFilter = vi.fn();
  const colors = {
    "--color-primary": "#111111",
    "--color-primary-foreground": "#ffffff",
  };

  act(() =>
    root!.render(
      <NativeHeaderToolbar placement="right">
        {createSettingsFilterToolbarButton(
          {
            title: "Filters, 1 active",
            icon: "line.3.horizontal.decrease",
            badge: "1",
            items: [],
            onPress: onOpenFilter,
          },
          {
            colors,
            defaultIdentifier: "workspace-settings-filter",
            separateBackground: false,
          },
        )}
        {createSettingsFilterToolbarButton(
          {
            title: "Hidden filter",
            icon: "line.3.horizontal.decrease",
            hidden: true,
            items: [],
            onPress: vi.fn(),
          },
          { colors, separateBackground: true },
        )}
      </NativeHeaderToolbar>,
    ),
  );

  expect(harness.rightItems).toHaveLength(1);
  expect(harness.rightItems[0]).toMatchObject({
    type: "button",
    identifier: "workspace-settings-filter",
    accessibilityLabel: "Filters, 1 active",
    sharesBackground: true,
    badge: { value: "1" },
  });
  if (harness.rightItems[0]?.type === "button") harness.rightItems[0].onPress();
  expect(onOpenFilter).toHaveBeenCalledTimes(1);
});
