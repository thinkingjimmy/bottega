/**
 * [INPUT]: A draft editor, thread lifecycle updates, and the result of a reopen request.
 * [OUTPUT]: Coverage of the settled composer and focus after reopening.
 * [POS]: Exercises the iOS thread footer across command and projection updates.
 * [PROTOCOL]: Update this header when making changes.
 */
import { act, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { ThreadComposerDock, type SettledComposerState } from "./ThreadComposerDock";

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
}));
vi.mock("../../../components/ComposerSurface", () => ({
  COMPOSER_BOTTOM_GUTTER: 6,
  ComposerSurface: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../../components/ui/Button", () => ({
  Button: (props: {
    label: string;
    loading?: boolean;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button disabled={props.loading || props.disabled} onClick={props.onPress}>
      {props.label}
    </button>
  ),
}));

function mountDock() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  function Thread({ settled }: { settled: SettledComposerState | null }) {
    const input = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState("");
    return (
      <ThreadComposerDock
        settled={settled}
        chrome={{ borderRadius: 27, paddingVertical: 5 }}
        onFocusEditor={() => input.current?.focus()}
      >
        <input ref={input} value={draft} onInput={(event) => setDraft(event.currentTarget.value)} />
      </ThreadComposerDock>
    );
  }
  return {
    host,
    show: (settled: SettledComposerState | null) =>
      act(() => root.render(<Thread settled={settled} />)),
    [Symbol.dispose]() {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    },
  };
}

it.each(["command first", "thread update first"])(
  "restores the draft and focuses it once the user reopens the thread (%s)",
  async (order) => {
    using dock = mountDock();
    const reply = Promise.withResolvers<boolean>();
    const reopen = vi.fn(() => reply.promise);
    dock.show(null);
    const editor = dock.host.querySelector("input")!;
    act(() => {
      editor.value = "Unsent draft";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    dock.show({
      settledAt: "2026-01-01T10:00:00Z",
      now: "2026-01-01T10:15:00Z",
      canUnsettle: true,
      onUnsettle: reopen,
    });
    expect(dock.host.querySelector("input")).toBeNull();
    const button = dock.host.querySelector("button")!;
    act(() => button.click());
    act(() => button.click());
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);

    if (order === "thread update first") {
      dock.show(null);
      expect(document.activeElement).not.toBe(dock.host.querySelector("input"));
    }
    await act(async () => reply.resolve(true));
    if (order === "command first") {
      expect(dock.host.querySelector("input")).toBeNull();
      dock.show(null);
    }
    const input = dock.host.querySelector("input")!;
    expect(input.value).toBe("Unsent draft");
    expect(document.activeElement).toBe(input);
  },
);

it("allows a retry after failure and leaves the keyboard closed for a remote reopen", async () => {
  using dock = mountDock();
  const reopen = vi.fn(async () => false);
  const state = {
    settledAt: null,
    now: "2026-01-01T10:00:00Z",
    canUnsettle: false,
    onUnsettle: reopen,
  };
  dock.show(state);
  const button = dock.host.querySelector("button")!;
  act(() => button.click());
  expect(reopen).not.toHaveBeenCalled();
  dock.show({ ...state, canUnsettle: true });
  await act(async () => button.click());
  expect(reopen).toHaveBeenCalledOnce();
  expect(button.disabled).toBe(false);
  expect(dock.host.querySelector("input")).toBeNull();
  dock.show(null);
  expect(document.activeElement).not.toBe(dock.host.querySelector("input"));
});
