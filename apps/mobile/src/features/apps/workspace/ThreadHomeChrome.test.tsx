/**
 * [INPUT]: ThreadWorkspaceBrand rendered with mobile theme and mocked native primitives.
 * [OUTPUT]: Coverage verifying the home header wordmark renders as a static header without a menu.
 * [POS]: Guards against reintroducing a dropdown menu on the iOS Home top-left logo.
 * [PROTOCOL]: Update this header when making changes.
 */

import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { ThreadWorkspaceBrand } from "./ThreadHomeChrome";

vi.mock("react-native", () => ({
  Image: () => <img alt="" />,
  Platform: { OS: "ios", Version: 26 },
  Pressable: ({ children }: { readonly children?: ReactNode }) => <button>{children}</button>,
  View: (props: { readonly accessibilityRole?: string; readonly children?: ReactNode }) => (
    <div data-role={props.accessibilityRole}>{props.children}</div>
  ),
}));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../../components/ui/Menu", () => ({
  Menu: ({ children }: { readonly children?: ReactNode }) => (
    <div data-testid="workspace-brand-menu">{children}</div>
  ),
}));
vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({
    colorScheme: "light",
    colors: { "--color-drawer-foreground": "#111111" },
  }),
}));
vi.mock("../../../components/ui/useToolbarLayout", () => ({
  useToolbarLayout: () => ({ height: 48, paddingTop: 0 }),
}));
vi.mock("../../layout/adaptive-workspace-context", () => ({
  useAdaptiveWorkspaceLayout: () => ({ layout: { usesSplitView: false } }),
}));
vi.mock("../../layout/workspace/useSelectWorkspaceTab", () => ({
  useSelectWorkspaceTab: () => () => undefined,
}));
vi.mock("./ThreadFilterSheet", () => ({ ThreadFilterSheet: () => null }));
vi.mock("./AndroidHomeDock", () => ({ AndroidHomeDock: () => null }));

function mountBrand(maxWidth?: number) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => {
    root.render(<ThreadWorkspaceBrand maxWidth={maxWidth} />);
  });
  return {
    host,
    [Symbol.dispose]() {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("renders the home wordmark as a static header without a dropdown menu", () => {
  using view = mountBrand(200);
  expect(view.host.querySelector('[data-testid="workspace-brand-menu"]')).toBeNull();
  expect(view.host.querySelector('[data-role="button"]')).toBeNull();
  expect(view.host.querySelector('[data-role="header"]')).not.toBeNull();
});
