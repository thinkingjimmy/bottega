/**
 * [INPUT]: ComposerCommandPopover rendered across portrait soft-keyboard, cramped landscape, and hardware-keyboard viewports.
 * [OUTPUT]: Interactive state-transition tests for popover/strip/sheet switching, editor blur/dismissal, focus gating, transient empty refresh resilience, sheet search lifecycle, and dismiss/re-wake flows.
 * [POS]: Verifies Bottega's adaptive `@`, `/`, and `$` composer trigger transitions across iOS and Android test platforms.
 * [PROTOCOL]: Update this header when making changes.
 */

import { act, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const viewport = vi.hoisted(() => ({
  platform: process.env.T3_MOBILE_TEST_PLATFORM === "android" ? "android" : "ios",
  windowHeight: 852,
  topBarInset: 103,
  keyboardVisible: true,
  keyboardHeight: 336,
  keyboardControllerDismiss: vi.fn(() => Promise.resolve()),
}));

vi.mock("react-native", () => ({
  Platform: {
    OS: viewport.platform,
    select: (obj: Record<string, unknown>) => obj[viewport.platform] ?? obj.default,
  },
  Pressable: (props: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
  }) => (
    <button
      type="button"
      data-testid={props.testID}
      aria-label={props.accessibilityLabel}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  ),
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  StyleSheet: { hairlineWidth: 1 },
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  useWindowDimensions: () => ({ width: 393, height: viewport.windowHeight }),
}));

vi.mock("react-native-keyboard-controller", () => ({
  KeyboardController: { dismiss: viewport.keyboardControllerDismiss },
  useKeyboardState: (selector: (s: { isVisible: boolean; height: number }) => unknown) =>
    selector({ isVisible: viewport.keyboardVisible, height: viewport.keyboardHeight }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock("../../../components/ui/useBarInset", () => ({
  useBarInset: () => viewport.topBarInset,
  usePreventHeaderMinimization: () => {},
}));

vi.mock("../../../components/ui/useControlTheme", () => ({
  useControlTheme: () => ({
    colorScheme: "light",
    colors: {
      "--color-foreground": "#111111",
      "--color-drawer": "#1c1c1e",
      "--color-subtle": "#f2f2f7",
      "--color-card": "#ffffff",
      "--color-composer-surface": "#ffffff",
      "--color-thread-selected": "#e5e5ea",
    },
  }),
}));

vi.mock("../../../components/ui/GlassSurface", () => ({
  GlassSurface: ({ children }: { children?: ReactNode }) => (
    <div data-testid="glass-surface">{children}</div>
  ),
}));

vi.mock("../../../components/ui/AppSymbol", () => ({
  SymbolView: () => <span />,
}));

vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

vi.mock("../../../components/PierreEntryIcon", () => ({
  PierreEntryIcon: () => <span />,
}));

vi.mock("../../../components/ProviderIcon", () => ({
  ProviderIcon: () => <span />,
}));

vi.mock("./ComposerTriggerSheet", () => ({
  ComposerTriggerSheet: (props: {
    title: string;
    searchQuery: string;
    onChangeSearchQuery: (query: string) => void;
    onClose: () => void;
    renderContent: (options: { readonly bottomContentInset: number }) => ReactNode;
  }) => (
    <div data-testid="composer-slash-sheet" data-title={props.title}>
      <button type="button" data-testid="sheet-close" onClick={props.onClose}>
        Close
      </button>
      <span data-testid="sheet-search-value">{props.searchQuery}</span>
      <button
        type="button"
        data-testid="sheet-search-type-auth"
        onClick={() => props.onChangeSearchQuery("auth")}
      >
        Search auth
      </button>
      <button
        type="button"
        data-testid="sheet-search-type-at"
        onClick={() => props.onChangeSearchQuery("@")}
      >
        Search @
      </button>
      {props.renderContent({ bottomContentInset: 0 })}
    </div>
  ),
}));

vi.mock("../../threads/slashMenu/composerTriggerMru", () => ({
  useMobileComposerTriggerMru: () => ({
    atByScope: { "scope:1": ["skill:bottega-pr-review", "path:src/app.tsx"] },
    slash: [],
  }),
}));

import type { ComposerCommandItem } from "../../threads/composerCommandItem";
import { ComposerCommandPopover } from "../../threads/ComposerCommandPopover";

const MENTION_ITEMS: ComposerCommandItem[] = [
  {
    id: "path:src/app.tsx",
    type: "path",
    path: "src/app.tsx",
    kind: "file",
    label: "app.tsx",
    description: "src",
  },
  {
    id: "path:src/auth.ts",
    type: "path",
    path: "src/auth.ts",
    kind: "file",
    label: "auth.ts",
    description: "src",
  },
  {
    id: "skill:bottega-pr-review",
    type: "skill",
    skill: {
      name: "bottega-pr-review",
      description: "Review changes before PR",
      path: "/skills/bottega-pr-review/SKILL.md",
      enabled: true,
    },
    label: "bottega-pr-review",
    description: "Review changes before PR",
  },
];

function StatefulPopoverHost(props: {
  readonly items: ReadonlyArray<ComposerCommandItem>;
  readonly triggerKind: "path" | "slash-command";
  readonly triggerQuery: string;
  readonly atMessageStart?: boolean;
  readonly composerHeight: number;
  readonly editorFocused: boolean;
  readonly isLoading?: boolean;
  readonly onDismissEditor?: () => void;
  readonly onSelect?: (item: ComposerCommandItem) => void;
}) {
  const [sheetSearchQuery, setSheetSearchQuery] = useState<string | null>(null);
  return (
    <ComposerCommandPopover
      items={props.items}
      triggerKind={props.triggerKind}
      triggerQuery={props.triggerQuery}
      atMessageStart={props.atMessageStart ?? false}
      scopeKey="scope:1"
      providerName="Codex"
      composerHeight={props.composerHeight}
      editorFocused={props.editorFocused}
      sheetSearchQuery={sheetSearchQuery}
      onSheetSearchQueryChange={setSheetSearchQuery}
      onDismissEditor={props.onDismissEditor}
      isLoading={props.isLoading ?? false}
      onSelect={props.onSelect ?? vi.fn()}
    />
  );
}

describe("ComposerCommandPopover adaptive presentation", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    viewport.windowHeight = 852;
    viewport.topBarInset = 103;
    viewport.keyboardVisible = true;
    viewport.keyboardHeight = 336;
    viewport.keyboardControllerDismiss.mockClear();
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("keeps the keyboard open on portrait phones and blurs the custom native editor when expanded", () => {
    const onSelect = vi.fn();
    const onDismissEditor = vi.fn();
    act(() =>
      root.render(
        <StatefulPopoverHost
          items={MENTION_ITEMS}
          triggerKind="path"
          triggerQuery=""
          composerHeight={104}
          editorFocused
          onDismissEditor={onDismissEditor}
          onSelect={onSelect}
        />,
      ),
    );

    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();
    expect(host.querySelector('[data-testid="composer-trigger-strip"]')).toBeNull();
    expect(viewport.keyboardControllerDismiss).not.toHaveBeenCalled();
    expect(onDismissEditor).not.toHaveBeenCalled();

    const expandButton = host.querySelector<HTMLButtonElement>(
      '[data-testid="composer-trigger-popover-expand"]',
    );
    expect(expandButton).not.toBeNull();

    act(() => expandButton?.click());
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();
    expect(viewport.keyboardControllerDismiss).toHaveBeenCalledWith({ animated: true });
    expect(onDismissEditor).toHaveBeenCalledOnce();
  });

  it("requires composer focus to auto-open the cramped sheet, then latches open across blur and keyboard dismissal", () => {
    viewport.windowHeight = 720;
    viewport.topBarInset = 88;
    viewport.keyboardVisible = true;
    viewport.keyboardHeight = 310;

    const onSelect = vi.fn();
    const onDismissEditor = vi.fn();
    const render = (editorFocused: boolean) =>
      act(() =>
        root.render(
          <StatefulPopoverHost
            items={MENTION_ITEMS}
            triggerKind="path"
            triggerQuery=""
            composerHeight={112}
            editorFocused={editorFocused}
            onDismissEditor={onDismissEditor}
            onSelect={onSelect}
          />,
        ),
      );

    // Another input (e.g., sidebar search in split view) opening the keyboard must not open the sheet.
    render(false);
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();
    expect(host.querySelector('[data-testid="glass-surface"]')).toBeNull();
    expect(onDismissEditor).not.toHaveBeenCalled();

    // Focusing the composer opens and latches the sheet.
    render(true);
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();
    expect(viewport.keyboardControllerDismiss).toHaveBeenCalledOnce();
    expect(onDismissEditor).toHaveBeenCalledOnce();

    // Blurring the editor and dismissing the soft keyboard keeps the latched sheet open.
    viewport.keyboardVisible = false;
    viewport.keyboardHeight = 0;
    render(false);
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();

    // Closing the sheet does not loop back open even if focus and keyboard return.
    // Typing only `@` keeps raw `@` in the search field while keeping root Recent + categories visible.
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="sheet-search-type-at"]')?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("@");
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')?.textContent).toContain(
      "Recent",
    );

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="sheet-close"]')?.click());
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();

    viewport.keyboardVisible = true;
    viewport.keyboardHeight = 310;
    render(true);
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();
  });

  it("keeps an open sheet mounted with an empty state when items disappear transiently, then repopulates", () => {
    const renderWithItems = (items: ReadonlyArray<ComposerCommandItem>, isLoading: boolean) =>
      act(() =>
        root.render(
          <StatefulPopoverHost
            items={items}
            triggerKind="path"
            triggerQuery=""
            composerHeight={104}
            editorFocused
            isLoading={isLoading}
          />,
        ),
      );

    // Unexpanded trigger with no items stays hidden.
    renderWithItems([], false);
    expect(host.querySelector('[data-testid="glass-surface"]')).toBeNull();
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();

    // Expand to sheet while items are present.
    renderWithItems(MENTION_ITEMS, false);
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[data-testid="composer-trigger-popover-expand"]')
        ?.click(),
    );
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();

    // Transient empty refresh keeps the sheet open with its empty/loading message.
    renderWithItems([], true);
    const emptySheet = host.querySelector('[data-testid="composer-slash-sheet"]');
    expect(emptySheet).not.toBeNull();
    expect(emptySheet?.textContent).toContain("Searching files");

    // Even when stale path items are still present while path search is pending on the draft query,
    // the open @ sheet withholds file rows until loading finishes while keeping local skills visible.
    renderWithItems(MENTION_ITEMS, true);
    const pendingSheet = host.querySelector('[data-testid="composer-slash-sheet"]');
    expect(pendingSheet?.textContent).not.toContain("app.tsx");
    expect(pendingSheet?.textContent).toContain("bottega-pr-review");

    // Returning settled results repopulate the same open sheet with selectable file rows.
    renderWithItems(MENTION_ITEMS, false);
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')?.textContent).toContain(
      "app.tsx",
    );
  });

  it("uses the 44pt Quick Strip when cramped search has room and falls back to the sheet when less than 44pt remains", () => {
    viewport.windowHeight = 720;
    viewport.topBarInset = 88;
    viewport.keyboardVisible = true;
    viewport.keyboardHeight = 310;

    const onSelect = vi.fn();
    act(() =>
      root.render(
        <StatefulPopoverHost
          items={MENTION_ITEMS}
          triggerKind="path"
          triggerQuery="app"
          composerHeight={112}
          editorFocused
          onSelect={onSelect}
        />,
      ),
    );

    expect(host.querySelector('[data-testid="composer-trigger-strip"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();
    expect(viewport.keyboardControllerDismiss).not.toHaveBeenCalled();

    const matchChip = host.querySelector<HTMLButtonElement>('button[aria-label="app.tsx"]');
    expect(matchChip).not.toBeNull();
    act(() => matchChip?.click());
    expect(onSelect).toHaveBeenCalledWith(MENTION_ITEMS[0]);

    // When a taller draft leaves < 44pt above the keyboard, even filtered search falls back to the sheet.
    act(() =>
      root.render(
        <StatefulPopoverHost
          items={MENTION_ITEMS}
          triggerKind="path"
          triggerQuery="app"
          composerHeight={270}
          editorFocused
          onSelect={onSelect}
        />,
      ),
    );
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="composer-trigger-strip"]')).toBeNull();
  });

  it("keeps the Expand button available with a hardware keyboard", () => {
    viewport.windowHeight = 744;
    viewport.topBarInset = 74;
    viewport.keyboardVisible = true;
    viewport.keyboardHeight = 60;

    act(() =>
      root.render(
        <StatefulPopoverHost
          items={MENTION_ITEMS}
          triggerKind="path"
          triggerQuery=""
          composerHeight={110}
          editorFocused
        />,
      ),
    );

    expect(host.querySelector('[data-testid="composer-trigger-strip"]')).toBeNull();
    const expandButton = host.querySelector<HTMLButtonElement>(
      '[data-testid="composer-trigger-popover-expand"]',
    );
    expect(expandButton).not.toBeNull();
    act(() => expandButton?.click());
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).not.toBeNull();
  });

  it("stays dismissed after closing, resets sheet search to the draft query on reopen, and wakes on trigger change", () => {
    const slashItems: ComposerCommandItem[] = [
      {
        id: "cmd:model",
        type: "slash-command",
        command: "model",
        label: "/model",
        description: "Switch model",
      },
    ];
    const renderTrigger = (
      triggerKind: "path" | "slash-command",
      query: string,
      items: ReadonlyArray<ComposerCommandItem>,
    ) =>
      act(() =>
        root.render(
          <StatefulPopoverHost
            items={items}
            triggerKind={triggerKind}
            triggerQuery={query}
            atMessageStart
            composerHeight={104}
            editorFocused
          />,
        ),
      );

    // Expanding from an active query pre-fills it, edits live inside the sheet, and resets on close.
    renderTrigger("path", "app", MENTION_ITEMS);
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[data-testid="composer-trigger-popover-expand"]')
        ?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("app");
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="sheet-search-type-auth"]')?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("auth");

    // Typing only `@` keeps raw `@` in the search field while keeping root Recent + categories visible.
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="sheet-search-type-at"]')?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("@");
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')?.textContent).toContain(
      "Recent",
    );

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="sheet-close"]')?.click());
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')).toBeNull();
    expect(host.querySelector('[data-testid="glass-surface"]')).toBeNull();

    // Changing the draft query wakes the inline popover, and reopening uses the new draft query rather than stale "auth".
    renderTrigger("path", "", MENTION_ITEMS);
    expect(host.querySelector('[data-testid="glass-surface"]')).not.toBeNull();
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[data-testid="composer-trigger-popover-expand"]')
        ?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("");
    // Typing only `@` keeps raw `@` in the search field while keeping root Recent + categories visible.
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="sheet-search-type-at"]')?.click(),
    );
    expect(host.querySelector('[data-testid="sheet-search-value"]')?.textContent).toBe("@");
    expect(host.querySelector('[data-testid="composer-slash-sheet"]')?.textContent).toContain(
      "Recent",
    );

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="sheet-close"]')?.click());
    expect(host.querySelector('[data-testid="glass-surface"]')).toBeNull();

    // Switching from bare @ to bare / wakes the menu back up.
    renderTrigger("slash-command", "", slashItems);
    expect(host.querySelector('[data-testid="glass-surface"]')).not.toBeNull();
  });
});
