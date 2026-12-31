/**
 * [INPUT]: SidebarUsageEntry, mocked environment presentations, client settings test setter, and vitest browser userEvent.
 * [OUTPUT]: Browser coverage for the usage rings, single scrollable quota panel, keyboard and pointer access, pending permissions, footer overflow, and quota removal.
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

vi.mock("~/hooks/useNowMinute", () => ({ useNowMinute: () => "2026-12-08T10:00" }));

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
  readonly checkedAt?: string;
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly kind: "session" | "weekly" | "monthly" | "credits";
    readonly label: string;
    readonly usedPercent: number;
    readonly resetsAt?: string;
    readonly windowDurationMins?: number;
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
      checkedAt: input.checkedAt ?? "2026-12-08T09:56:00.000Z",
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
    checkedAt: "2026-12-08T09:59:40.000Z",
    driver: "codex",
    displayName: "Codex",
    plan: "ChatGPT Pro Subscription",
    windows: [
      {
        id: "weekly",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 87,
        resetsAt: "2026-12-14T10:00:00.000Z",
        windowDurationMins: 10080,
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
  it("opens all providers together, returns focus on Escape and opens usage from the heading", async () => {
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

    const panel = page.getByRole("dialog", { name: "Agent usage" });
    const codex = page.getByRole("region", { name: "Codex" });
    const claude = page.getByRole("region", { name: "Claude" });
    const heading = page.getByRole("link", { name: "Remaining quota" });
    codexRing.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(panel).toBeVisible();
    await expect.element(codex.getByText("13%")).toBeVisible();
    await expect.element(claude.getByText("66%")).toBeVisible();
    await expect.element(claude.getByText("82%")).toBeVisible();
    await expect.element(codex.getByText("Updated just now")).toBeVisible();
    await expect.element(claude.getByText("Updated 4m ago")).toBeVisible();
    await expect.element(heading).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await expect.element(panel).not.toBeInTheDocument();
    await expect.element(codexRing).toHaveFocus();

    await userEvent.click(claudeRing);
    await expect.element(codex).toBeVisible();
    await expect.element(claude).toBeVisible();
    await userEvent.hover(codex);
    await expect.element(claude).toBeVisible();
    await userEvent.click(claudeRing);
    await expect.element(panel).not.toBeInTheDocument();

    await userEvent.click(codexRing);
    await userEvent.click(heading);
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.router?.state.location.pathname).toBe("/settings/usage");
    await expect.element(panel).not.toBeInTheDocument();
  });

  it("keeps the heading fixed and brings the chosen agent into view in one short, narrow panel", async () => {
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
    await page.viewport(390, 310);
    await using screen = await renderEntry();

    const antigravityRing = screen.getByRole("button", { name: "Antigravity usage: 60% left" });
    antigravityRing.element().focus();
    await userEvent.keyboard("{Enter}");

    const panel = page.getByRole("dialog", { name: "Agent usage" });
    const heading = page.getByRole("link", { name: "Remaining quota" });
    const detail = page.getByRole("region", { name: "Antigravity" });
    const percent = detail.getByText("96%", { exact: true });
    await expect.element(percent).toBeVisible();
    const scroll = detail.element().parentElement!;
    await expect.element(scroll).toHaveFocus();
    await vi.waitFor(() => {
      const bounds = panel.element().getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(390);
      expect(bounds.bottom).toBeLessThanOrEqual(310);
      expect(scroll.scrollTop).toBeGreaterThan(0);
      expect(scroll.scrollWidth).toBe(scroll.clientWidth);
      expect(percent.element().scrollWidth).toBeLessThanOrEqual(percent.element().clientWidth);
      expect(detail.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
        heading.element().getBoundingClientRect().bottom,
      );
      expect(detail.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        scroll.getBoundingClientRect().bottom + 1,
      );
    });
    await Promise.all(
      panel
        .element()
        .getAnimations()
        .map((animation) => animation.finished),
    );
    const headingTop = heading.element().getBoundingClientRect().top;
    const reachedTop = new Promise<void>((resolve) => {
      scroll.addEventListener("scrollend", () => resolve(), { once: true });
    });
    await userEvent.keyboard("{Home}");
    await reachedTop;
    expect(scroll.scrollTop).toBe(0);
    await expect.element(scroll).toHaveFocus();
    await userEvent.keyboard("{End}");
    await vi.waitFor(() =>
      expect(scroll.scrollTop + scroll.clientHeight).toBeGreaterThanOrEqual(
        scroll.scrollHeight - 1,
      ),
    );
    expect(heading.element().getBoundingClientRect().top).toBe(headingTop);
    await expect.element(detail.getByText("100%", { exact: true })).toBeVisible();
    await expect.element(page.getByText(/Signed-in accounts/)).not.toBeInTheDocument();
    await expect.element(page.getByText("Reset", { exact: true })).not.toBeInTheDocument();
    const codexRing = screen.getByRole("button", { name: "Codex usage: 13% left" });
    await userEvent.click(codexRing);
    await expect.element(panel).toBeVisible();
    await vi.waitFor(() => expect(scroll.scrollTop).toBe(0));
    await userEvent.keyboard("{Escape}");
    await expect.element(codexRing).toHaveFocus();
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
    await expect.element(page.getByRole("region", { name: "OpenCode" })).toBeVisible();
    await expect.element(page.getByRole("region", { name: "Codex" })).toBeVisible();
    expect(
      page.getByRole("dialog", { name: "Agent usage" }).element().clientHeight,
    ).toBeLessThanOrEqual(384);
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
    await expect.element(page.getByRole("dialog", { name: "Agent usage" })).toBeVisible();

    // Quota disappears while popover is open -> falls back to classic Usage button.
    setProviders([]);
    await expect.element(screen.getByRole("button", { name: "Usage" })).toBeVisible();
    await expect.element(page.getByRole("dialog", { name: "Agent usage" })).not.toBeInTheDocument();

    // Quota returns -> rings render closed instead of reopening the old popover.
    setProviders(SAMPLE_PROVIDERS);
    await expect
      .element(screen.getByRole("button", { name: "Codex usage: 13% left" }))
      .toBeVisible();
    await expect.element(page.getByRole("dialog", { name: "Agent usage" })).not.toBeInTheDocument();
  });

  it("keeps the single-provider heading and meters in sync with the used quota setting", async () => {
    setManageable(true);
    setProviders([SAMPLE_PROVIDERS[1]!]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      usageLimitsShowUsed: true,
      sidebarUsageStyle: "rings",
    });
    await page.viewport(1280, 900);
    await using screen = await renderEntry();

    const codexRing = screen.getByRole("button", { name: "Codex usage: 13% left" });
    await expect.element(codexRing).toBeVisible();

    codexRing.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("region", { name: "Codex" })).toBeVisible();
    const weekly = page.getByRole("meter", { name: "Weekly" });
    await expect.element(weekly).toHaveAttribute("aria-valuenow", "87");
    await expect.element(weekly.getByText("Ahead of pace")).toBeVisible();
    await expect.element(page.getByText("87%", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "Used quota" })).toHaveFocus();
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
    const viewAll = page.getByRole("link", { name: "Usage" });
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
