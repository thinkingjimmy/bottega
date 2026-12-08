/**
 * [INPUT]: SidebarUsageEntry, mocked environment presentations, client settings test setter, and vitest browser userEvent.
 * [OUTPUT]: Browser tests covering horizontal agent usage rings, keyboard/mouse cascade interaction, narrow/short viewport bounds, footer width budgeting, untouched full buckets, and quota removal reset.
 * [POS]: Browser coverage for apps/web/src/bottega/usage/SidebarUsageEntry.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const testState = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let snapshot: ReadonlyMap<
    EnvironmentId,
    {
      readonly entry: { readonly target: { readonly label: string } };
      readonly serverConfig: { readonly providers: readonly ServerProvider[] };
    }
  > = new Map();
  return {
    presentationsAtom: Symbol("presentationsWithProvidersAtom"),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
    setSnapshot(
      next: ReadonlyMap<
        EnvironmentId,
        {
          readonly entry: { readonly target: { readonly label: string } };
          readonly serverConfig: { readonly providers: readonly ServerProvider[] };
        }
      >,
    ) {
      snapshot = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
});

vi.mock("~/state/presentation", () => ({
  environmentPresentations: {
    presentationsWithProvidersAtom: testState.presentationsAtom,
  },
}));

vi.mock("@effect/atom-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: (atom: unknown, ...rest: ReadonlyArray<unknown>) => {
      if (atom === testState.presentationsAtom) {
        return useSyncExternalStore(testState.subscribe, testState.getSnapshot);
      }
      return (actual.useAtomValue as (...args: ReadonlyArray<unknown>) => unknown)(atom, ...rest);
    },
  };
});

import "~/index.css";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "~/components/ui/sidebar";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { render } from "../../../test/render";
import { SidebarUsageEntry } from "./SidebarUsageEntry";

function setProviders(providers: readonly ServerProvider[]) {
  testState.setSnapshot(
    new Map([
      [
        EnvironmentId.make("local"),
        {
          entry: { target: { label: "Local" } },
          serverConfig: { providers },
        },
      ],
    ]),
  );
}

function makeProvider(input: {
  readonly id: string;
  readonly driver: string;
  readonly displayName?: string;
  readonly plan?: string;
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly kind: "session" | "weekly" | "monthly" | "credits";
    readonly label: string;
    readonly usedPercent: number;
    readonly resetsAt?: string;
  }>;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.id),
    driver: ProviderDriverKind.make(input.driver),
    displayName: input.displayName,
    enabled: true,
    installed: true,
    status: "ready",
    auth: {
      status: "authenticated",
      label: input.plan,
    },
    usageLimits: {
      checkedAt: "2026-12-08T09:56:00.000Z",
      windows: input.windows,
    },
  } as unknown as ServerProvider;
}

const SAMPLE_PROVIDERS: ServerProvider[] = [
  makeProvider({
    id: "claude-1",
    driver: "claudeAgent",
    displayName: "Claude",
    plan: "Ultra",
    windows: [
      {
        id: "weekly",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 34,
        resetsAt: "2099-01-05T00:00:00.000Z",
      },
      {
        id: "session",
        kind: "session",
        label: "5h",
        usedPercent: 18,
        resetsAt: "2099-01-01T05:00:00.000Z",
      },
    ],
  }),
  makeProvider({
    id: "codex-1",
    driver: "codex",
    displayName: "Codex",
    plan: "ChatGPT Pro Subscription",
    windows: [
      {
        id: "weekly",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 87,
        resetsAt: "2099-01-06T00:00:00.000Z",
      },
    ],
  }),
];

function renderEntry(
  options: { readonly onNavigate?: () => void; readonly footerWidthPx?: number } = {},
) {
  const onNavigate = options.onNavigate ?? vi.fn();
  return render(
    <SidebarProvider>
      <div className="flex h-screen items-end p-4">
        <div
          style={
            options.footerWidthPx ? { width: `${options.footerWidthPx}px` } : { width: "260px" }
          }
          className="px-2"
        >
          <SidebarMenu className="flex-row items-center">
            <SidebarMenuItem className="shrink-0">
              <SidebarMenuButton size="icon" aria-label="Settings">
                S
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarUsageEntry onNavigate={onNavigate} />
            <SidebarMenuItem className="ml-auto shrink-0">
              <SidebarMenuButton size="icon" aria-label="Updates">
                U
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
      </div>
    </SidebarProvider>,
  );
}

describe("SidebarUsageEntry", () => {
  it("supports mouse and keyboard navigation (Enter, arrows, Escape returning focus) and View all navigation", async () => {
    setProviders(SAMPLE_PROVIDERS);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    const onNavigate = vi.fn();
    await using screen = await renderEntry({ onNavigate });

    const codexRing = screen.getByRole("button", { name: "Codex usage: 13% left" });
    const claudeRing = screen.getByRole("button", { name: "Claude usage: 66% left" });
    await expect.element(codexRing).toBeVisible();
    await expect.element(claudeRing).toBeVisible();

    // Keyboard open via Enter focuses the selected option so arrow keys work immediately.
    codexRing.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("listbox", { name: "Agent usage" })).toBeVisible();
    await expect.element(page.getByRole("option", { name: /Codex/ })).toHaveFocus();
    await expect.element(page.getByText("Weekly · 13% left")).toBeVisible();

    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option", { name: /Claude/ })).toHaveFocus();
    await expect.element(page.getByText("Weekly · 66% left")).toBeVisible();
    await expect.element(page.getByText("5h · 82% left")).toBeVisible();

    // Escape closes the popover and returns focus to the opener ring trigger.
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();
    await expect.element(codexRing).toHaveFocus();

    // Mouse click opens, hover switches agents, clicking active ring closes cleanly.
    await userEvent.click(codexRing);
    await userEvent.hover(page.getByRole("option", { name: /Claude/ }));
    await expect.element(page.getByText("5h · 82% left")).toBeVisible();
    await userEvent.click(claudeRing);
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();

    // Follow the quiet "View all" link to /settings/usage.
    await userEvent.click(claudeRing);
    await userEvent.click(page.getByRole("link", { name: "View all" }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.router?.state.location.pathname).toBe("/settings/usage");
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();
  });

  it("stacks inside narrow viewports, scrolls tall quota lists in short viewports, and omits bogus Reset on untouched full buckets", async () => {
    setProviders([
      ...SAMPLE_PROVIDERS,
      makeProvider({
        id: "antigravity-1",
        driver: "antigravity",
        displayName: "Antigravity",
        windows: [
          { id: "gemini-weekly", kind: "weekly", label: "Gemini · Weekly", usedPercent: 0 },
          { id: "gemini-5h", kind: "session", label: "Gemini · 5h", usedPercent: 10 },
          { id: "3p-weekly", kind: "weekly", label: "Claude/GPT · Weekly", usedPercent: 25 },
          { id: "3p-5h", kind: "session", label: "Claude/GPT · 5h", usedPercent: 40 },
        ],
      }),
    ]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(640, 380);
    await using screen = await renderEntry();

    const antigravityRing = screen.getByRole("button", { name: "Antigravity usage: 60% left" });
    await userEvent.click(antigravityRing);

    const detail = page.getByRole("region", { name: "Antigravity" });
    await expect.element(detail).toBeVisible();
    await expect.element(page.getByText("Gemini · Weekly · 100% left")).toBeVisible();
    // An untouched full bucket without resetsAt must not display a bogus "Reset" label.
    await expect.element(page.getByText("Reset", { exact: true })).not.toBeInTheDocument();

    const detailRect = detail.element().getBoundingClientRect();
    expect(detailRect.left).toBeGreaterThanOrEqual(0);
    expect(detailRect.top).toBeGreaterThanOrEqual(0);
    expect(detailRect.right).toBeLessThanOrEqual(640);
    expect(detailRect.bottom).toBeLessThanOrEqual(380);
    const listScrollContainer = detail.element().lastElementChild as HTMLElement;
    expect(listScrollContainer.scrollHeight).toBeGreaterThan(listScrollContainer.clientHeight);
  });

  it("reduces visible rings on narrow 208px sidebars so Updates stays inside the footer", async () => {
    setProviders([
      ...SAMPLE_PROVIDERS,
      makeProvider({
        id: "antigravity-1",
        driver: "antigravity",
        displayName: "Antigravity",
        windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 77 }],
      }),
      makeProvider({
        id: "cursor-1",
        driver: "cursor",
        displayName: "Cursor",
        windows: [{ id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 95 }],
      }),
      makeProvider({
        id: "opencode-1",
        driver: "opencode",
        displayName: "OpenCode",
        windows: [{ id: "session", kind: "session", label: "5h", usedPercent: 100 }],
      }),
    ]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    await using screen = await renderEntry({ footerWidthPx: 208 });

    const overflowBtn = screen.getByRole("button", { name: "Show 3 more agents' usage" });
    await expect.element(overflowBtn).toBeVisible();

    const updatesBtn = screen.getByRole("button", { name: "Updates" });
    const footerBox = screen.container.querySelector("ul")!.getBoundingClientRect();
    expect(updatesBtn.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      footerBox.right + 1,
    );

    await userEvent.click(overflowBtn);
    await expect.element(page.getByRole("option", { name: /OpenCode/ })).toBeVisible();
  });

  it("clears popup state when quota data disappears while open so it does not reopen on its own", async () => {
    setProviders(SAMPLE_PROVIDERS);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    await using screen = await renderEntry();

    await userEvent.click(screen.getByRole("button", { name: "Codex usage: 13% left" }));
    await expect.element(page.getByRole("listbox", { name: "Agent usage" })).toBeVisible();

    // Quota disappears while popover is open -> falls back to classic Usage button.
    setProviders([]);
    await expect.element(screen.getByRole("button", { name: "Usage" })).toBeVisible();
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();

    // Quota returns -> rings render closed instead of reopening the old popover.
    setProviders(SAMPLE_PROVIDERS);
    await expect
      .element(screen.getByRole("button", { name: "Codex usage: 13% left" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();
  });

  it("falls back to the classic Usage icon button when style is button", async () => {
    setProviders(SAMPLE_PROVIDERS);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "button",
    });
    await page.viewport(1280, 900);
    const onNavigate = vi.fn();
    await using screen = await renderEntry({ onNavigate });

    const button = screen.getByRole("button", { name: "Usage" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.router?.state.location.pathname).toBe("/settings/usage");
  });
});
