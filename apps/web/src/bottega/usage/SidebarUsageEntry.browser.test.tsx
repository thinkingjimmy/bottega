/**
 * [INPUT]: SidebarUsageEntry, mocked environment presentations, client settings test setter, and vitest browser userEvent.
 * [OUTPUT]: Browser tests covering S2 horizontal agent usage rings, single-agent flat card, multi-agent cascade interaction, P2 pending usage-access flows (mixed & all-pending), narrow/short viewport bounds, footer width budgeting, untouched full buckets, and quota removal reset.
 * [POS]: Browser coverage for apps/web/src/bottega/usage/SidebarUsageEntry.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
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
      readonly serverConfig: {
        readonly providers: readonly ServerProvider[];
        readonly settings: {
          readonly providerInstances: Readonly<
            Record<string, { readonly driver: string; readonly usageAccess?: "allowed" | "denied" }>
          >;
        };
      };
    }
  > = new Map();
  let manageableEnvironments: ReadonlySet<string> = new Set(["local"]);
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
          readonly serverConfig: {
            readonly providers: readonly ServerProvider[];
            readonly settings: {
              readonly providerInstances: Readonly<
                Record<
                  string,
                  { readonly driver: string; readonly usageAccess?: "allowed" | "denied" }
                >
              >;
            };
          };
        }
      >,
    ) {
      snapshot = next;
      for (const listener of listeners) {
        listener();
      }
    },
    getManageableEnvironments() {
      return manageableEnvironments as ReadonlySet<EnvironmentId>;
    },
    setManageableEnvironments(next: ReadonlySet<EnvironmentId>) {
      manageableEnvironments = next;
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

vi.mock("~/state/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/session")>();
  return {
    ...actual,
    useEnvironmentsWithScope: () =>
      useSyncExternalStore(testState.subscribe, testState.getManageableEnvironments),
  };
});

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

function setProviders(
  providers: readonly ServerProvider[],
  providerInstances: Readonly<
    Record<string, { readonly driver: string; readonly usageAccess?: "allowed" | "denied" }>
  > = {},
) {
  testState.setSnapshot(
    new Map([
      [
        EnvironmentId.make("local"),
        {
          entry: { target: { label: "Local" } },
          serverConfig: {
            providers,
            settings: { providerInstances },
          },
        },
      ],
    ]),
  );
}

function setManageable(canManage: boolean) {
  testState.setManageableEnvironments(
    canManage ? new Set([EnvironmentId.make("local")]) : new Set(),
  );
}

function makeProvider(input: {
  readonly id: string;
  readonly driver: string;
  readonly displayName?: string;
  readonly plan?: string;
  readonly needsUsageAccess?: boolean;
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
      ...(input.needsUsageAccess ? { needsUsageAccess: true } : {}),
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

    // Keyboard open via Enter opens Level 1 and focuses the trigger's option without auto-opening Level 2.
    codexRing.element().focus();
    await userEvent.keyboard("{Enter}");
    const listbox = page.getByRole("listbox", { name: "Agent usage" });
    await expect.element(listbox).toBeVisible();
    await expect.element(page.getByRole("option", { name: /Codex/ })).toHaveFocus();
    await expect
      .element(page.getByRole("option", { name: /Codex/ }))
      .toHaveAttribute("aria-selected", "false");
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    await expect.element(page.getByText("13% left", { exact: true })).not.toBeInTheDocument();

    // Moving between Level 1 rows keeps Level 2 closed until explicitly opened.
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option", { name: /Claude/ })).toHaveFocus();
    await expect.element(page.getByRole("region", { name: "Claude" })).not.toBeInTheDocument();

    // ArrowRight opens Level 2 for the focused row; arrows then sync Level 2 and ArrowLeft closes it.
    await userEvent.keyboard("{ArrowRight}");
    await expect
      .element(page.getByRole("option", { name: /Claude/ }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(page.getByText("66% left", { exact: true })).toBeVisible();
    await expect.element(page.getByText("82% left", { exact: true })).toBeVisible();

    await userEvent.keyboard("{ArrowUp}");
    await expect.element(page.getByRole("option", { name: /Codex/ })).toHaveFocus();
    await expect.element(page.getByText("13% left", { exact: true })).toBeVisible();

    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    await expect.element(listbox).toBeVisible();
    await expect.element(page.getByRole("option", { name: /Codex/ })).toHaveFocus();

    // Escape closes the popover and returns focus to the opener ring trigger.
    await userEvent.keyboard("{Escape}");
    await expect.element(listbox).not.toBeInTheDocument();
    await expect.element(codexRing).toHaveFocus();

    // Mouse click opens Level 1 without Level 2; hover reveals Level 2 without shifting Level 1; clicking a footer ring closes cleanly.
    await userEvent.click(codexRing);
    await expect.element(listbox).toBeVisible();
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    const level1Card = listbox.element().parentElement!;
    const anchorRect = codexRing.element().getBoundingClientRect();
    await vi.waitFor(
      () => {
        const rect = level1Card.getBoundingClientRect();
        expect(Math.abs(rect.left - anchorRect.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.bottom - (anchorRect.top - 8))).toBeLessThanOrEqual(1);
      },
      { timeout: 3000 },
    );

    await userEvent.hover(page.getByRole("option", { name: /Claude/ }));
    await expect.element(page.getByText("82% left", { exact: true })).toBeVisible();
    await vi.waitFor(
      () => {
        const rect = level1Card.getBoundingClientRect();
        expect(Math.abs(rect.left - anchorRect.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.bottom - (anchorRect.top - 8))).toBeLessThanOrEqual(1);
      },
      { timeout: 3000 },
    );

    await userEvent.click(claudeRing);
    await expect.element(listbox).not.toBeInTheDocument();

    // Reopening starts with Level 2 closed again, and clicking the opener ring toggles it closed.
    await userEvent.click(codexRing);
    await expect.element(listbox).toBeVisible();
    await expect.element(page.getByRole("region", { name: "Claude" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    await userEvent.click(codexRing);
    await expect.element(listbox).not.toBeInTheDocument();

    // Follow the quiet "View all" link to /settings/usage.
    await userEvent.click(claudeRing);
    await expect.element(page.getByRole("region", { name: "Claude" })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("link", { name: "View all" }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.router?.state.location.pathname).toBe("/settings/usage");
    await expect.element(listbox).not.toBeInTheDocument();
  });

  it("stacks inside narrow viewports, scrolls tall quota lists in short viewports, keeps percentages unclipped on long labels, and omits signed-in source and bogus Reset", async () => {
    setProviders([
      ...SAMPLE_PROVIDERS,
      makeProvider({
        id: "antigravity-1",
        driver: "antigravity",
        displayName: "Antigravity",
        windows: [
          { id: "gemini-weekly", kind: "weekly", label: "Gemini Models · Weekly", usedPercent: 0 },
          {
            id: "gemini-5h",
            kind: "session",
            label: "Gemini Models · 5-hour",
            usedPercent: 4,
            resetsAt: "2099-01-01T05:00:00.000Z",
          },
          {
            id: "3p-weekly",
            kind: "weekly",
            label: "Claude and GPT models · Weekly",
            usedPercent: 25,
            resetsAt: "2099-01-05T00:00:00.000Z",
          },
          {
            id: "3p-5h",
            kind: "session",
            label: "Claude and GPT models · 5-hour",
            usedPercent: 40,
            resetsAt: "2099-01-01T05:00:00.000Z",
          },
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
    await expect.element(detail).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("option", { name: /Antigravity/ }));
    await expect.element(detail).toBeVisible();
    await expect.element(page.getByText("Gemini Models · Weekly", { exact: true })).toBeVisible();
    await expect.element(page.getByText("100% left", { exact: true })).toBeVisible();
    const longRowPercent = page.getByText("96% left", { exact: true });
    await expect.element(longRowPercent).toBeVisible();
    // Signed-in accounts are the default source and must not repeat "From Signed-in accounts" on every row.
    await expect.element(page.getByText(/Signed-in accounts/)).not.toBeInTheDocument();
    // An untouched full bucket without resetsAt must not display a bogus "Reset" label.
    await expect.element(page.getByText("Reset", { exact: true })).not.toBeInTheDocument();

    // Wait for Floating UI to finish repositioning the stacked detail card before checking bounds and row layout.
    await vi.waitFor(
      () => {
        const longPercentEl = longRowPercent.element() as HTMLElement;
        expect(longPercentEl.scrollWidth).toBeLessThanOrEqual(longPercentEl.clientWidth + 1);
        const detailRect = detail.element().getBoundingClientRect();
        expect(detailRect.left).toBeGreaterThanOrEqual(0);
        expect(detailRect.top).toBeGreaterThanOrEqual(0);
        expect(detailRect.right).toBeLessThanOrEqual(640);
        expect(detailRect.bottom).toBeLessThanOrEqual(380);
        expect(longPercentEl.getBoundingClientRect().right).toBeLessThanOrEqual(detailRect.right);
        const longWindowRow = longPercentEl.closest<HTMLElement>("[data-composer-usage-window]")!;
        const longRowReset = Array.from(longWindowRow.querySelectorAll("span")).find((el) =>
          /^Resets in /.test(el.textContent ?? ""),
        );
        expect(longRowReset).toBeDefined();
        expect(longRowReset!.getBoundingClientRect().top).toBeGreaterThan(
          longPercentEl.getBoundingClientRect().bottom,
        );
        const listScrollContainer = detail.element().lastElementChild as HTMLElement;
        expect(listScrollContainer.scrollHeight).toBeGreaterThan(listScrollContainer.clientHeight);
      },
      { timeout: 3000 },
    );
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
    await expect.element(page.getByRole("region")).not.toBeInTheDocument();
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

  it("opens a direct single flat card without a listbox when only one agent has usage data", async () => {
    setManageable(true);
    setProviders([SAMPLE_PROVIDERS[1]!]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    const onNavigate = vi.fn();
    await using screen = await renderEntry({ onNavigate });

    const codexRing = screen.getByRole("button", { name: "Codex usage: 13% left" });
    await expect.element(codexRing).toBeVisible();

    // Keyboard open skips any redundant overview list and focuses View all directly.
    codexRing.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("region", { name: "Codex" })).toBeVisible();
    await expect
      .element(page.getByRole("listbox", { name: "Agent usage" }))
      .not.toBeInTheDocument();
    await expect.element(page.getByText("Weekly", { exact: true })).toBeVisible();
    await expect.element(page.getByText("13% left", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "View all" })).toHaveFocus();

    // Escape closes the flat card and returns focus to the ring button.
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    await expect.element(codexRing).toHaveFocus();

    // Follow View all to /settings/usage.
    await userEvent.click(codexRing);
    await userEvent.click(page.getByRole("link", { name: "View all" }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.router?.state.location.pathname).toBe("/settings/usage");
  });

  it("shows a pending-access strip when another agent needs permission, isolates open dialog prompts, and clears cleanly on scope loss", async () => {
    setManageable(true);
    const claudePending = makeProvider({
      id: "claudeAgent",
      driver: "claudeAgent",
      displayName: "Claude",
      needsUsageAccess: true,
      windows: [],
    });
    setProviders([SAMPLE_PROVIDERS[1]!, claudePending]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    await using screen = await renderEntry();

    // Only the authorized agent renders as a ring.
    const codexRing = screen.getByRole("button", {
      name: "Codex usage: 13% left · 1 more agent needs permission",
    });
    await expect.element(codexRing).toBeVisible();
    expect(screen.container.querySelectorAll("[data-sidebar-usage-ring]")).toHaveLength(1);

    await userEvent.click(codexRing);
    await expect.element(page.getByText("1 more agent needs permission")).toBeVisible();
    const allowBtn = page.getByRole("button", { name: "Allow" });
    await expect.element(allowBtn).toBeVisible();

    // Clicking Allow closes the popover and opens UsageAccessDialog instead of granting inline.
    await userEvent.click(allowBtn);
    await expect.element(page.getByRole("region", { name: "Codex" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByText("Show agent usage?")).toBeVisible();
    await expect.element(page.getByRole("switch", { name: "Claude" })).toBeVisible();

    // Another agent becoming pending while the dialog is open must not sneak into the open confirmation.
    setProviders([
      SAMPLE_PROVIDERS[1]!,
      claudePending,
      makeProvider({
        id: "cursor",
        driver: "cursor",
        displayName: "Cursor",
        needsUsageAccess: true,
        windows: [],
      }),
    ]);
    await expect.element(page.getByRole("switch", { name: "Claude" })).toBeVisible();
    await expect.element(page.getByRole("switch", { name: "Cursor" })).not.toBeInTheDocument();

    // Revoking manage scope while open closes the dialog; restoring scope must not reopen it.
    setManageable(false);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    setManageable(true);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    // Read-only sessions keep the pending notice but omit the clickable Allow button.
    setManageable(false);
    setProviders([SAMPLE_PROVIDERS[1]!, claudePending]);
    await userEvent.click(codexRing);
    await expect.element(page.getByText("1 more agent needs permission")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("shows the Usage button and scrollable pending card when all connected agents need permission", async () => {
    setManageable(true);
    setProviders([
      makeProvider({
        id: "codex",
        driver: "codex",
        displayName: "Codex",
        needsUsageAccess: true,
        windows: [],
      }),
      makeProvider({
        id: "claudeAgent",
        driver: "claudeAgent",
        displayName: "Claude",
        needsUsageAccess: true,
        windows: [],
      }),
    ]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      sidebarUsageStyle: "rings",
    });
    await page.viewport(640, 260);
    await using screen = await renderEntry();

    const trigger = screen.getByRole("button", { name: "Usage · Needs permission" });
    await expect.element(trigger).toBeVisible();

    await userEvent.click(trigger);
    await expect.element(page.getByRole("region", { name: "Usage" })).toBeVisible();
    await expect
      .element(page.getByText("Codex, Claude need permission to show quota."))
      .toBeVisible();
    const viewAll = page.getByRole("link", { name: "View all" });
    await expect.element(viewAll).toBeVisible();
    expect(viewAll.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(260);

    const needsPermissionBtn = page.getByRole("button", { name: "Needs permission" });
    await expect.element(needsPermissionBtn).toBeVisible();
    await userEvent.click(needsPermissionBtn);

    await expect.element(page.getByRole("region", { name: "Usage" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByText("Show agent usage?")).toBeVisible();
    await expect.element(page.getByRole("switch", { name: "Codex" })).toBeVisible();
    await expect.element(page.getByRole("switch", { name: "Claude" })).toBeVisible();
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
