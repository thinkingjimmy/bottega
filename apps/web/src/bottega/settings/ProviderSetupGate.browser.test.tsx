/**
 * [INPUT]: ProviderSetupGate with stubbed server config, provider install/auth queries & commands, ScrollArea, and CommandTerminal.
 * [OUTPUT]: Browser tests covering flat inline GuidedAgentSetup reuse (Claude, Codex, Antigravity), Sign in with Google and Other ways -> Use Gemini API key, desktop/mobile centering and zero overflow, and legacy fallbacks with zero extra chrome.
 * [POS]: Covers apps/web/src/bottega/settings/ProviderSetupGate.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthState, ProviderInstallState } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ScrollArea } from "../../components/ui/scroll-area";

const setup = vi.hoisted(() => ({
  refresh: vi.fn(),
  startInstall: vi.fn(),
  startAuth: vi.fn(),
  cancelAuth: vi.fn(),
  auth: null as ProviderAuthState | null,
  installation: null as ProviderInstallState | null,
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const config = Atom.make({
    cwd: "/work",
    keybindings: [],
    environment: { platform: { os: "darwin" } },
    settings: { providerInstances: {} },
  });
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => config) as never,
      providerAuthState: (() => "auth") as never,
      providerInstallState: (() => "installation") as never,
      startProviderInstall: setup.startInstall as never,
      startProviderAuth: setup.startAuth as never,
      cancelProviderAuth: setup.cancelAuth as never,
      refreshProviders: Object.assign(setup.refresh, {
        permissionAtom: () => Atom.make(true),
      }) as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command ?? vi.fn()) as never,
}));
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((atom: string) => ({
    data: atom === "auth" ? setup.auth : setup.installation,
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));
vi.mock(import("../notices/CommandTerminal"), () => ({
  CommandTerminal: (({ command }: { command: string }) => (
    <p data-testid="terminal">{command}</p>
  )) as never,
}));

import { ProviderSetupGate } from "./ProviderSetupGate";

const environmentId = EnvironmentId.make("local");
const claude: ServerProvider = {
  instanceId: ProviderInstanceId.make("claude"),
  driver: ProviderDriverKind.make("claudeAgent"),
  enabled: true,
  installed: true,
  version: "2.1.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
};

function resetGuidedState(provider: ServerProvider) {
  setup.refresh.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  setup.startInstall.mockReset().mockResolvedValue({
    _tag: "Success",
    value: {
      driver: provider.driver,
      operationId: "op-1",
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      version: null,
      installedVersion: null,
      canRemove: false,
      message: null,
    },
  });
  setup.startAuth.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  setup.cancelAuth.mockReset().mockResolvedValue({ _tag: "Success", value: { ok: true } });
  setup.auth = {
    instanceId: provider.instanceId,
    phase: "idle",
    flowId: null,
    authorizationUrl: null,
    expiresAt: null,
    message: null,
    methods: [],
  };
  setup.installation = {
    driver: provider.driver,
    operationId: null,
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: null,
    version: null,
    installedVersion: null,
    canRemove: false,
    message: null,
  };
}

function gate(
  provider: ServerProvider,
  options?: {
    binaryPath?: string;
    onUseBuiltInCodex?: () => void;
    onUseGeminiApiKey?: () => void;
    antigravityAuthMethod?: "oauth-personal" | "gemini-api-key";
    authOverride?: Partial<ProviderAuthState>;
  },
) {
  resetGuidedState(provider);
  if (options?.authOverride && setup.auth) {
    setup.auth = { ...setup.auth, ...options.authOverride };
  }
  const displayName =
    provider.displayName ??
    (provider.driver === "codex"
      ? "Codex"
      : provider.driver === "antigravity"
        ? "Antigravity"
        : "Claude");
  return render(
    <ProviderSetupGate
      environmentId={environmentId}
      environmentLabel="This Mac"
      instanceId={provider.instanceId}
      provider={provider}
      displayName={displayName}
      icon={null}
      binaryPath={options?.binaryPath}
      antigravityAuthMethod={options?.antigravityAuthMethod ?? "oauth-personal"}
      managedCodex={false}
      enabled
      readOnly={false}
      onUseBuiltInCodex={options?.onUseBuiltInCodex}
      onUseGeminiApiKey={options?.onUseGeminiApiKey}
      onStartManagedSignIn={vi.fn()}
    >
      <p>Full settings</p>
    </ProviderSetupGate>,
  );
}

describe("ProviderSetupGate", () => {
  it("renders centered GuidedAgentSetup when a CLI supports guided install without Show all settings", async () => {
    await using screen = await gate({
      ...claude,
      installed: false,
      version: null,
      status: "error",
      auth: { status: "unknown" },
      setup: { canInstall: true, canAuthenticate: true },
    });

    expect(screen.container.querySelector("[data-slot=guided-setup-inline]")).not.toBeNull();
    await expect.element(screen.getByRole("heading", { name: "Install Claude" })).toBeVisible();
    await expect
      .element(screen.getByText(/curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/))
      .toBeVisible();
    expect(screen.container.textContent).not.toContain("Full settings");
    expect(screen.getByRole("button", { name: "Show all settings" }).query()).toBeNull();

    await screen.getByRole("button", { name: "Install Claude" }).click();
    expect(setup.startInstall).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId: claude.instanceId },
    });
  });

  it("renders flat inline GuidedAgentSetup for signed-out guided CLIs", async () => {
    await using screen = await gate({
      ...claude,
      status: "warning",
      auth: { status: "unauthenticated" },
      setup: { canInstall: true, canAuthenticate: true },
    });

    expect(screen.container.querySelector("[data-slot=guided-setup-inline]")).not.toBeNull();
    await expect.element(screen.getByRole("heading", { name: "Sign in to Claude" })).toBeVisible();
    await expect
      .element(screen.getByText("Claude v2.1.0 is installed on This Mac.", { exact: false }))
      .toBeVisible();

    await screen.getByRole("button", { name: "Sign in" }).click();
    expect(setup.startAuth).toHaveBeenCalledWith({
      environmentId,
      input: expect.objectContaining({ instanceId: claude.instanceId }),
    });
  });

  it("renders flat inline GuidedAgentSetup for Antigravity install and sign-in, and skips gating for API key or authenticated", async () => {
    const agy: ServerProvider = {
      ...claude,
      instanceId: ProviderInstanceId.make("antigravity"),
      driver: ProviderDriverKind.make("antigravity"),
      installed: false,
      version: null,
      status: "warning",
      auth: { status: "unknown" },
      setup: { canInstall: true, canAuthenticate: true },
    };

    {
      await using screen = await gate(agy);
      expect(screen.container.querySelector("[data-slot=guided-setup-inline]")).not.toBeNull();
      await expect
        .element(screen.getByRole("heading", { name: "Install Antigravity" }))
        .toBeVisible();
      await screen.getByRole("button", { name: "Install Antigravity" }).click();
      expect(setup.startInstall).toHaveBeenCalledWith({
        environmentId,
        input: { instanceId: agy.instanceId },
      });
    }

    {
      await using screen = await gate(
        { ...agy, installed: true, version: "1.2.3" },
        { antigravityAuthMethod: "gemini-api-key" },
      );
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }

    {
      await using screen = await gate({
        ...agy,
        installed: true,
        status: "ready",
        auth: { status: "authenticated" },
      });
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }

    {
      const onUseGeminiApiKey = vi.fn();
      await using screen = await gate(
        {
          ...agy,
          installed: true,
          version: "1.2.3",
          status: "warning",
          auth: { status: "unauthenticated" },
        },
        { onUseGeminiApiKey },
      );
      await expect
        .element(screen.getByRole("button", { name: "Sign in with Google" }))
        .toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: "Other ways" }));
      const apiKeyItem = page.getByRole("menuitem", { name: "Use Gemini API key" });
      await expect.element(apiKeyItem).toBeVisible();
      await userEvent.click(apiKeyItem);
      expect(onUseGeminiApiKey).toHaveBeenCalledOnce();
    }

    {
      const onUseGeminiApiKey = vi.fn();
      await using screen = await gate(
        {
          ...agy,
          installed: true,
          version: "1.2.3",
          status: "warning",
          auth: { status: "unauthenticated" },
        },
        {
          onUseGeminiApiKey,
          authOverride: {
            phase: "waiting",
            flowId: "flow-agy-1",
            authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test",
            interaction: {
              type: "browser",
              id: "browser-1",
              url: "https://accounts.google.com/o/oauth2/v2/auth?state=test",
              acceptsCallback: true,
              requiresConsent: false,
            },
          },
        },
      );
      await userEvent.click(screen.getByRole("button", { name: "Other ways" }));
      await userEvent.click(page.getByRole("menuitem", { name: "Use Gemini API key" }));
      expect(setup.cancelAuth).toHaveBeenCalledWith({
        environmentId,
        input: { instanceId: agy.instanceId, flowId: "flow-agy-1" },
      });
      expect(onUseGeminiApiKey).toHaveBeenCalledOnce();
    }

    {
      await using screen = await gate({
        ...agy,
        installed: true,
        version: "1.2.3",
        status: "error",
        auth: { status: "unauthenticated" },
        setup: { canInstall: true, canAuthenticate: false },
      });
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }
  });

  it("centers GuidedAgentSetup in the Settings detail pane without scroll overflow on desktop or narrow viewports", async () => {
    const signedOutAgy: ServerProvider = {
      ...claude,
      instanceId: ProviderInstanceId.make("antigravity"),
      driver: ProviderDriverKind.make("antigravity"),
      installed: true,
      version: "1.2.3",
      status: "warning",
      auth: { status: "unauthenticated" },
      setup: { canInstall: true, canAuthenticate: true },
    };
    resetGuidedState(signedOutAgy);

    // Desktop split-card pane: centered both vertically & horizontally with zero overflow.
    {
      await using screen = await render(
        <div className="@container/providers w-[900px]">
          <div className="grid h-[640px] grid-cols-[17rem_minmax(0,1fr)] overflow-hidden rounded-lg border border-border/60">
            <div />
            <div data-provider-detail className="min-h-0 min-w-0">
              <ScrollArea scrollFade chainVerticalScroll className="h-full">
                <div className="flex min-h-full flex-col gap-6 *:min-w-0 @max-[48rem]/providers:px-2 @max-[48rem]/providers:py-0.5 @min-[48rem]/providers:p-5">
                  <ProviderSetupGate
                    environmentId={environmentId}
                    environmentLabel="This Mac"
                    instanceId={signedOutAgy.instanceId}
                    provider={signedOutAgy}
                    displayName="Antigravity"
                    icon={null}
                    binaryPath={undefined}
                    antigravityAuthMethod="oauth-personal"
                    managedCodex={false}
                    enabled
                    readOnly={false}
                    onUseGeminiApiKey={vi.fn()}
                    onStartManagedSignIn={vi.fn()}
                  >
                    <p>Full settings</p>
                  </ProviderSetupGate>
                </div>
              </ScrollArea>
            </div>
          </div>
        </div>,
      );

      const viewport = screen.container.querySelector<HTMLElement>(
        "[data-slot=scroll-area-viewport]",
      )!;
      const inline = screen.container.querySelector<HTMLElement>(
        "[data-slot=guided-setup-inline]",
      )!;
      expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight);
      expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);

      const vpRect = viewport.getBoundingClientRect();
      const cardRect = inline.getBoundingClientRect();
      const vpCenterY = vpRect.top + vpRect.height / 2;
      const cardCenterY = cardRect.top + cardRect.height / 2;
      const vpCenterX = vpRect.left + vpRect.width / 2;
      const cardCenterX = cardRect.left + cardRect.width / 2;
      expect(Math.abs(vpCenterY - cardCenterY)).toBeLessThanOrEqual(2);
      expect(Math.abs(vpCenterX - cardCenterX)).toBeLessThanOrEqual(2);
    }

    // Narrow viewport (375px): no horizontal overflow even with the optically offset Other ways trigger.
    {
      await using screen = await render(
        <div className="@container/providers w-[375px] px-4">
          <div data-provider-detail className="min-w-0">
            <ScrollArea
              scrollFade
              chainVerticalScroll
              className="@max-[48rem]/providers:-mx-2 @max-[48rem]/providers:w-[calc(100%+1rem)]"
            >
              <div className="flex min-h-full flex-col gap-6 *:min-w-0 @max-[48rem]/providers:px-2 @max-[48rem]/providers:py-0.5 @min-[48rem]/providers:p-5">
                <ProviderSetupGate
                  environmentId={environmentId}
                  environmentLabel="This Mac"
                  instanceId={signedOutAgy.instanceId}
                  provider={signedOutAgy}
                  displayName="Antigravity"
                  icon={null}
                  binaryPath={undefined}
                  antigravityAuthMethod="oauth-personal"
                  managedCodex={false}
                  enabled
                  readOnly={false}
                  onUseGeminiApiKey={vi.fn()}
                  onStartManagedSignIn={vi.fn()}
                >
                  <p>Full settings</p>
                </ProviderSetupGate>
              </div>
            </ScrollArea>
          </div>
        </div>,
      );

      const viewport = screen.container.querySelector<HTMLElement>(
        "[data-slot=scroll-area-viewport]",
      )!;
      expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);
    }
  });

  it("falls back to CommandTerminal on older servers without provider.setup", async () => {
    await using screen = await gate({
      ...claude,
      installed: false,
      version: null,
      status: "error",
      auth: { status: "unknown" },
    });

    await expect.element(screen.getByRole("heading", { name: "Install Claude" })).toBeVisible();
    await expect
      .element(screen.getByTestId("terminal"))
      .toHaveTextContent("curl -fsSL https://claude.ai/install.sh | bash");
    expect(screen.getByRole("button", { name: "Show all settings" }).query()).toBeNull();
    expect(screen.container.querySelectorAll("h2")).toHaveLength(1);
  });

  it("offers Bottega's own Codex beside the legacy terminal installer on older servers", async () => {
    const useBuiltIn = vi.fn();
    await using screen = await gate(
      {
        ...claude,
        instanceId: ProviderInstanceId.make("codex"),
        driver: ProviderDriverKind.make("codex"),
        installed: false,
        version: null,
        status: "error",
        auth: { status: "unknown" },
      },
      { onUseBuiltInCodex: useBuiltIn },
    );

    await screen.getByRole("button", { name: "Continue with ChatGPT" }).click();
    expect(useBuiltIn).toHaveBeenCalledOnce();
    await expect.element(screen.getByText("Full settings")).toBeVisible();
  });

  it("checks again for a CLI whose installer Bottega does not know", async () => {
    await using screen = await gate({
      ...claude,
      instanceId: ProviderInstanceId.make("opencode"),
      driver: ProviderDriverKind.make("opencode"),
      installed: false,
      version: null,
      status: "error",
      auth: { status: "unknown" },
      message: "OpenCode is not installed.",
    });

    await expect.element(screen.getByText("OpenCode is not installed.")).toBeVisible();
    await screen.getByRole("button", { name: "Check again" }).click();
    expect(setup.refresh).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId: ProviderInstanceId.make("opencode") },
    });
  });

  it("shows full settings instead of the installer when missing Claude or Codex uses a custom binary path", async () => {
    {
      await using screen = await gate(
        {
          ...claude,
          installed: false,
          version: null,
          status: "error",
          auth: { status: "unknown" },
          setup: { canInstall: false, canAuthenticate: true },
        },
        { binaryPath: "/custom/missing/claude" },
      );
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }
    {
      await using screen = await gate(
        {
          ...claude,
          instanceId: ProviderInstanceId.make("codex"),
          driver: ProviderDriverKind.make("codex"),
          installed: false,
          version: null,
          status: "error",
          auth: { status: "unknown" },
          setup: { canInstall: false, canAuthenticate: true },
        },
        { binaryPath: "/custom/missing/codex" },
      );
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }
  });

  it("shows full settings for GitHub Copilot when it cannot run the setup step, and guides sign-in otherwise", async () => {
    const copilot: ServerProvider = {
      ...claude,
      instanceId: ProviderInstanceId.make("githubCopilot"),
      driver: ProviderDriverKind.make("githubCopilot"),
      displayName: "GitHub Copilot",
      setup: { canInstall: false, canAuthenticate: true },
    };

    // Missing executable: Copilot has no installer, so keep the full editor (binary path, env, toggle).
    {
      await using screen = await gate({
        ...copilot,
        installed: false,
        version: null,
        status: "error",
        auth: { status: "unknown" },
      });
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }

    // Rejected instance token: cannot authenticate via browser, so keep the full editor for Environment variables.
    {
      await using screen = await gate({
        ...copilot,
        installed: true,
        status: "error",
        auth: { status: "unauthenticated" },
        setup: { canInstall: false, canAuthenticate: false },
      });
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }

    // Installed and signed out without an own token: guide browser sign-in inline.
    {
      await using screen = await gate({
        ...copilot,
        installed: true,
        status: "error",
        auth: { status: "unauthenticated" },
      });
      expect(screen.container.querySelector("[data-slot=guided-setup-inline]")).not.toBeNull();
      await expect
        .element(screen.getByRole("heading", { name: "Sign in to GitHub Copilot" }))
        .toBeVisible();
    }
  });

  it("shows the full settings once the provider can run", async () => {
    await using screen = await gate(claude);
    await expect.element(screen.getByText("Full settings")).toBeVisible();
  });
});
