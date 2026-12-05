/**
 * [INPUT]: Model directories with five or six provider instances.
 * [OUTPUT]: Coverage for visible scope names and accessibility in the compact rail.
 * [POS]: Regression test for the iOS Agent sheet's provider-count threshold.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";
import { AgentModelScopes } from "./AgentModelScopes";

const { Children } = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("react-native", () => ({
  ScrollView: Children,
  View: Children,
  Pressable: (props: { accessibilityLabel: string; children?: ReactNode }) => (
    <button aria-label={props.accessibilityLabel}>{props.children}</button>
  ),
}));
vi.mock("../../../components/ui/AppText", () => ({ AppText: Children }));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => <i /> }));
vi.mock("../../../components/ProviderIcon", () => ({
  ProviderIcon: () => <i />,
  ProviderInstanceIcon: () => <i />,
}));

it.each([5, 6])("keeps every scope accessible with %i providers", (count) => {
  const groups = Array.from({ length: count }, (_, i) => ({
    providerKey: String(i),
    providerLabel: `Provider ${i}`,
    models: [],
  }));
  const html = renderToStaticMarkup(
    <AgentModelScopes
      groups={groups}
      favoritesOnly={false}
      providerFilter="1"
      count={3}
      onSelect={() => undefined}
    />,
  );
  for (const name of ["All", "Favorites", ...groups.map((group) => group.providerLabel)]) {
    expect(html).toContain(`aria-label="${name}"><i></i>${count < 6 ? name : ""}</button>`);
  }
  expect(html).toContain("Provider 1");
});
