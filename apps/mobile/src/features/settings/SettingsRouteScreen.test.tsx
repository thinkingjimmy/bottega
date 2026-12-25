/**
 * [INPUT]: The mobile Settings index with and without Bottega Connect.
 * [OUTPUT]: Coverage of the connection settings a user can open in each build.
 * [POS]: Exercises the Settings list at the boundary where Clerk is optional.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { WorkspaceSettingsList } from "./SettingsRouteScreen";

const { childrenOnly, hasCloudPublicConfig, navigate, useAuth, useUser } = vi.hoisted(() => ({
  childrenOnly: ({ children }: { children?: ReactNode }) => children,
  hasCloudPublicConfig: vi.fn<() => boolean>(),
  navigate: vi.fn(),
  useAuth: vi.fn(),
  useUser: vi.fn(),
}));
vi.mock("../apps/connect/MobileSettingsAccountCard", () => ({
  MobileSettingsAccountCard: () => {
    const configured = hasCloudPublicConfig();
    if (configured) {
      useAuth();
      useUser();
    }
    return (
      <button
        data-testid="mobile-account-hero"
        disabled={!configured}
        onClick={() => navigate(configured ? "SettingsAuth" : "SettingsEnvironments")}
      >
        {configured ? "Sign in to Bottega" : "Account unavailable"}
      </button>
    );
  },
}));
vi.mock("../apps/workspace/WorkspaceSearchModal", () => ({
  WorkspaceSearchModal: () => null,
}));
vi.mock("../cloud/publicConfig", () => ({ hasCloudPublicConfig }));
vi.mock("../layout/account-presentation", () => ({ openAccount: vi.fn() }));
vi.mock("@clerk/expo", () => ({ useAuth, useUser }));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate }),
  useNavigationState: () => null,
  useRoute: () => ({ name: "Settings" }),
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, View: childrenOnly }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/ui/Pane", () => ({ usePaneRole: () => null }));
vi.mock("../../components/ui/ScreenScrollView", () => ({ ScreenScrollView: childrenOnly }));
vi.mock("../../native/native-layout-metrics", () => ({ useNativeColumnLayoutMetrics: () => null }));
vi.mock("../../state/use-remote-environment-registry", () => ({
  useSavedRemoteConnections: () => ({ savedConnectionsById: {} }),
}));
vi.mock("../layout/adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({ layout: { usesSplitView: false } }),
}));
vi.mock("../layout/workspace/navigation-tabs", () => ({
  useNavigationTabOrder: () => [],
  useHiddenNavigationTabs: () => [],
}));
vi.mock("../layout/workspace/useSelectWorkspaceTab", () => ({ useSelectWorkspaceTab: () => null }));
vi.mock("../layout/workspace/workspace-selection-store", () => ({
  currentWorkspaceSelections: () => ({}),
}));
vi.mock("../layout/workspace/WorkspaceTabsContext", () => ({
  useWorkspaceTabControls: () => null,
  useWorkspaceTabsSelector: () => "",
}));
vi.mock("./settings-environment-filter", () => ({
  useSettingsEnvironmentFilter: () => ({ selectedTargets: [], projectGroups: [] }),
}));
vi.mock("./components/SettingsScreen", () => ({ SettingsScreen: childrenOnly }));
vi.mock("./components/SettingsEnvironmentFilterHeader", () => ({
  useSettingsEnvironmentMenu: () => null,
}));
vi.mock("./components/SettingsSection", async () => ({
  SettingsSidebarContext: (await import("react")).createContext(null),
  SettingsSection: ({ title, children }: { title?: string; children: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("../../components/ui/ListRowLayout", () => ({ ListRowLayout: () => null }));
vi.mock("../../components/ui/RowPressable", () => ({ RowPressable: childrenOnly }));
vi.mock("../../components/ui/ListRow", () => ({
  ListRow: (props: { label: string; disabled?: boolean; onPress?: () => void }) => (
    <button disabled={props.disabled} onClick={props.onPress}>
      {props.label}
    </button>
  ),
}));
vi.mock("./settings-navigation", () => ({
  openSettings: (navigation: { navigate: (page: string) => void }, page: string) =>
    navigation.navigate(page),
}));

it.each([false, true])(
  "shows the top Account Hero Card with Connect configured = %s",
  (configured) => {
    hasCloudPublicConfig.mockReturnValue(configured);
    useAuth.mockReset().mockReturnValue({ isLoaded: true, isSignedIn: false });
    useUser.mockReset().mockReturnValue({ user: null });
    navigate.mockClear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      act(() => root.render(<WorkspaceSettingsList />));
      const hero = host.querySelector<HTMLButtonElement>('[data-testid="mobile-account-hero"]');
      expect(hero).not.toBeNull();
      expect(hero!.disabled).toBe(!configured);
      const sections = Array.from(host.querySelectorAll("section"));
      expect(sections.some((section) => section.getAttribute("aria-label") === "Connections")).toBe(
        false,
      );
      if (configured) {
        hero!.click();
        expect(navigate).toHaveBeenCalledWith("SettingsAuth");
      } else {
        expect(useAuth).not.toHaveBeenCalled();
        expect(useUser).not.toHaveBeenCalled();
      }
    } finally {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
