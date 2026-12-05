/**
 * [INPUT]: The iOS Agent sheet root with navigation-bar tab control and Done confirmation.
 * [OUTPUT]: Coverage of navigation bar wiring, tab switching, usage percent badge, and Done dismissal.
 * [POS]: Verifies the root navigation bar contract and tab state of IosAgentSheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import { IosAgentSheet } from "./IosAgentSheet";

const appBarPropsSpy = vi.fn();

vi.mock("react-native", () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("./IosAgentUsage", () => ({
  IosAgentUsage: () => <output data-testid="usage-view">Usage view</output>,
}));
vi.mock("./iosAgentSheetTheme", () => ({
  useIosAgentSheetSurface: () => ({
    sheetBg: "#f5f5f5",
    cardBg: "#ffffff",
    selectedBg: "#efefef",
    iconTileBg: "#f5f5f5",
    borderColor: "rgba(10,10,10,0.06)",
    separatorColor: "rgba(10,10,10,0.08)",
    progressTrackColor: "rgba(10,10,10,0.08)",
  }),
}));
vi.mock("../../../components/ui/AppBar", () => ({
  AppBar(props: {
    readonly onClose?: () => void;
    readonly search?: unknown;
    readonly confirm?: { readonly label: string; readonly onPress: () => void };
  }) {
    appBarPropsSpy(props);
    return props.confirm ? (
      <button type="button" data-confirm onClick={props.confirm.onPress}>
        {props.confirm.label}
      </button>
    ) : null;
  },
}));
vi.mock("../../../native/StackHeader", () => ({
  NativeStackScreenOptions(props: {
    readonly options?: {
      readonly headerTitle?: () => ReactNode;
    };
  }) {
    return <header>{props.options?.headerTitle?.()}</header>;
  },
}));
vi.mock("../../../components/ui/SegmentedControl", () => ({
  SegmentedControl(props: {
    readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
    readonly selected: string;
    readonly onSelect: (value: string) => void;
  }) {
    return (
      <div>
        {props.options.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            data-tab={value}
            aria-selected={props.selected === value}
            onClick={() => props.onSelect(value)}
          >
            {label}
          </button>
        ))}
      </div>
    );
  },
}));

it("places Models/Usage tabs in the header, omits cancel/search, and wires Done confirm", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  appBarPropsSpy.mockClear();
  const onClose = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        <IosAgentSheet
          presentation={{
            contextWindow: {
              usedTokens: 42_000,
              maxTokens: 100_000,
              remainingTokens: 58_000,
              usedPercentage: 42,
              remainingPercentage: 58,
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          }}
          environmentId={null}
          selection={null}
          onClose={onClose}
        >
          <section data-testid="models-root">Models body</section>
        </IosAgentSheet>,
      ),
    );

    const lastAppBar = appBarPropsSpy.mock.calls.at(-1)?.[0] as {
      onClose?: unknown;
      search?: unknown;
    };
    expect(lastAppBar.onClose).toBeUndefined();
    expect(lastAppBar.search).toBeNull();

    const modelsTab = host.querySelector<HTMLButtonElement>('[data-tab="models"]')!;
    const usageTab = host.querySelector<HTMLButtonElement>('[data-tab="usage"]')!;
    const confirmBtn = host.querySelector<HTMLButtonElement>("[data-confirm]")!;

    expect(modelsTab.getAttribute("aria-selected")).toBe("true");
    expect(usageTab.textContent).toBe("Usage 42%");
    expect(host.querySelector('[data-testid="models-root"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="usage-view"]')).toBeNull();

    act(() => usageTab.click());
    expect(usageTab.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-testid="models-root"]')).toBeNull();
    expect(host.querySelector('[data-testid="usage-view"]')).not.toBeNull();

    act(() => confirmBtn.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
