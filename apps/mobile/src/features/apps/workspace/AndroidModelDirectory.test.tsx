/**
 * [INPUT]: The Android model directory, provider IDs, and model favorites.
 * [OUTPUT]: Interaction coverage for switching between Favorites and provider tabs.
 * [POS]: Regression tests for the mobile composer's model picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderInstanceId } from "@t3tools/contracts";
import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import { groupByProvider, type ModelOption } from "../../../lib/modelOptions";
import { AndroidModelDirectory } from "./AndroidModelDirectory";

const { Children } = vi.hoisted(() => ({
  Children: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("react-native", () => ({
  View: Children,
  ScrollView: Children,
  TextInput: () => null,
  Pressable: (props: {
    accessibilityLabel?: string;
    onPress: () => void;
    children?: ReactNode;
  }) => (
    <button aria-label={props.accessibilityLabel} onClick={props.onPress}>
      {props.children}
    </button>
  ),
}));
vi.mock("@legendapp/list/react-native", () => ({
  LegendList: ({ data }: { data: ReadonlyArray<ModelOption> }) => (
    <ul>
      {data.map((model) => (
        <li key={model.key}>{model.label}</li>
      ))}
    </ul>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../../components/ProviderIcon", () => ({ ProviderIcon: () => null }));
vi.mock("../../../components/ui/AppText", () => ({ AppText: Children }));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/Menu", () => ({ Menu: Children }));
vi.mock("../../../native/NativeScrollViewMarker", () => ({ NativeScrollView: Children }));
vi.mock("./AndroidPickerOverlay", () => ({ AndroidPickerOverlay: Children }));
vi.mock("./AndroidReasoningSlider", () => ({ AndroidReasoningSlider: () => null }));

function model(provider: string, name: string): ModelOption {
  return {
    key: provider + ":" + name,
    slug: name,
    label: name,
    subtitle: "",
    providerKey: provider,
    providerLabel: provider,
    providerDriver: "codex",
    capabilities: null,
    isDefault: false,
    isLegacy: false,
    selection: { instanceId: ProviderInstanceId.make(provider), model: name },
  };
}

it("opens empty and populated Favorites and can switch back to a provider", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const primary = model("codex", "Primary");
  const other = model("codex", "Other");
  const work = model("codex_work", "Work");
  const groups = groupByProvider([primary, other, work]);
  const unused = vi.fn();
  function Directory({ favorites }: { favorites: ReadonlySet<string> }) {
    const [tab, selectTab] = useState<string | null>();
    // The session validates the provider before starting a workspace model scan.
    const providerFilter = tab == null ? null : ProviderInstanceId.make(tab);
    return (
      <AndroidModelDirectory
        groups={groups}
        selected={primary.selection}
        reportedSelection={null}
        descriptors={[]}
        reasoningLocked={false}
        favoriteKeys={favorites}
        favoritesLoaded
        favoritesOnly={tab === null}
        providerFilter={providerFilter}
        query=""
        showLegacy={false}
        hasLegacy={false}
        onSelectTab={selectTab}
        onQuery={unused}
        onShowLegacy={unused}
        onSelect={unused}
        onFavorite={unused}
        onOption={unused}
        onClose={unused}
      />
    );
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  const listed = () => Array.from(container.querySelectorAll("li"), (row) => row.textContent);
  const press = (label: string) =>
    act(() =>
      container.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!.click(),
    );
  try {
    act(() => root.render(<Directory favorites={new Set()} />));
    expect(listed()).toEqual(["Primary", "Other"]);
    press("Favorites");
    expect(listed()).toEqual([]);
    act(() => root.render(<Directory favorites={new Set([primary.key, work.key])} />));
    expect(listed()).toEqual(["Primary", "Work"]);
    press("codex_work");
    expect(listed()).toEqual(["Work"]);
    press("Favorites");
    expect(listed()).toEqual(["Primary", "Work"]);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
