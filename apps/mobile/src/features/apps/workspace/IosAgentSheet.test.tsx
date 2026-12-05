/**
 * [INPUT]: A focused model search and the completion of keyboard dismissal.
 * [OUTPUT]: Coverage of switching tabs while UIKit still owns the search field.
 * [POS]: Checks the search and selection lifetime of the iOS composer sheet.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { createRoot } from "react-dom/client";
import { KeyboardController } from "react-native-keyboard-controller";
import { expect, it, vi } from "vite-plus/test";
import { IosAgentSheet } from "./IosAgentSheet";

vi.mock("react-native", () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardController: { dismiss: vi.fn(async () => undefined) },
}));
vi.mock("../../../components/ui/useBarInset", () => ({ useBarInset: () => 0 }));
vi.mock("./IosAgentUsage", () => ({ IosAgentUsage: () => <output /> }));
vi.mock("../../../components/ui/AppBar", () => ({
  AppBar({
    search,
  }: {
    search: { nativeRef: Ref<{ setActive: (active: boolean) => void }> } | null;
  }) {
    const field = useRef<HTMLInputElement>(null);
    useImperativeHandle(search?.nativeRef, () => ({
      setActive(active: boolean) {
        if (!active) field.current?.blur();
      },
    }));
    return search ? <input ref={field} /> : null;
  },
}));
vi.mock("../../../components/ui/SegmentedControl", () => ({
  SegmentedControl(props: {
    options: { value: string; label: string }[];
    selected: string;
    onSelect: (value: string) => void;
  }) {
    return props.options.map(({ value, label }) => (
      <button
        key={value}
        data-tab={value}
        aria-selected={props.selected === value}
        onClick={() => props.onSelect(value)}
      >
        {label}
      </button>
    ));
  },
}));

it("ends native search before removing its toolbar and honors the last tab tapped during dismissal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    const keyboard = Promise.withResolvers<void>();
    vi.mocked(KeyboardController.dismiss).mockReturnValueOnce(keyboard.promise);
    act(() =>
      root.render(
        <IosAgentSheet
          presentation={{}}
          environmentId={null}
          selection={null}
          onClose={() => {}}
          search={{ value: "", placeholder: "Search", onChangeText: () => {} }}
        >
          Models
        </IosAgentSheet>,
      ),
    );
    const models = host.querySelector<HTMLButtonElement>('[data-tab="models"]')!;
    const usage = host.querySelector<HTMLButtonElement>('[data-tab="usage"]')!;
    const field = host.querySelector("input")!;
    field.focus();
    act(() => usage.click());
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).not.toBe(field);

    act(() => models.click());
    await act(async () => keyboard.resolve());
    expect(models.getAttribute("aria-selected")).toBe("true");
    expect(field.isConnected).toBe(true);

    await act(async () => usage.click());
    expect(field.isConnected).toBe(false);
    expect(host.querySelector("output")).not.toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
