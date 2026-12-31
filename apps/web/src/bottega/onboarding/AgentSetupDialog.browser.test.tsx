/**
 * [INPUT]: AgentSetupDialog, GuidedAgentSetup, OnboardingProjectsAsk, test/render helpers, vitest browser userEvent.
 * [OUTPUT]: Browser tests covering the unified flat AgentSetupDialog & GuidedAgentSetup (dialog + inline surfaces, install ready/installing/error, local waiting + cohesive Having trouble? disclosure, remote Claude paste-code, remote Codex device-code/403 recovery/API key, Other ways menu, manual fallback) and OnboardingProjectsAsk.
 * [POS]: Browser test suite beside apps/web/src/bottega/onboarding components.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthState, ProviderInstallState } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { CodexSetupSection } from "../../components/settings/CodexSetupSection";

const setup = vi.hoisted(() => ({
  auth: null as ProviderAuthState | null,
  installation: null as ProviderInstallState | null,
  installError: null as string | null,
  callbackMode: "client" as "server" | "client",
  authState: vi.fn(() => "auth"),
  installState: vi.fn(() => "installation"),
  startAuth: vi.fn(),
  completeAuth: vi.fn(),
  respondAuth: vi.fn(),
  cancelAuth: vi.fn(),
  startInstall: vi.fn(),
  cancelInstall: vi.fn(),
  refreshProviders: vi.fn(),
  openExternal: vi.fn(),
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providerAuthState: setup.authState as never,
      providerInstallState: setup.installState as never,
      startProviderAuth: setup.startAuth as never,
      completeProviderAuth: setup.completeAuth as never,
      respondProviderAuth: setup.respondAuth as never,
      cancelProviderAuth: setup.cancelAuth as never,
      startProviderInstall: setup.startInstall as never,
      cancelProviderInstall: setup.cancelInstall as never,
      refreshProviders: setup.refreshProviders as never,
    },
  };
});

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));

vi.mock(import("../../components/settings/providerSignInRouting"), async (original) => ({
  ...(await original()),
  readProviderAuthCallbackMode: () => setup.callbackMode,
}));

vi.mock(import("../../localApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    ensureLocalApi: () => ({
      ...actual.ensureLocalApi(),
      shell: {
        ...actual.ensureLocalApi().shell,
        openExternal: setup.openExternal,
      },
    }),
  };
});

const queryListeners = vi.hoisted(() => new Set<() => void>());
vi.mock(import("../../state/query"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    queryListeners.add(listener);
    return () => queryListeners.delete(listener);
  };
  return {
    ...(await original()),
    useEnvironmentQuery: ((atom: string | null) => ({
      data: useSyncExternalStore(subscribe, () =>
        atom === null ? null : atom === "auth" ? setup.auth : setup.installation,
      ),
      error: atom === "installation" ? setup.installError : null,
      isPending: false,
      refresh: vi.fn(),
    })) as never,
  };
});

const publish = () =>
  act(async () => {
    for (const listener of queryListeners) listener();
  });

import { AgentSetupDialog } from "./AgentSetupDialog";
import { GuidedAgentSetup, type GuidedAgentSetupProps } from "./GuidedAgentSetup";
import { OnboardingProjectsAsk } from "./OnboardingProjectsAsk";

const environmentId = EnvironmentId.make("local");
const claudeDriver = ProviderDriverKind.make("claudeAgent");
const claudeId = ProviderInstanceId.make("claudeAgent");
const codexDriver = ProviderDriverKind.make("codex");
const codexId = ProviderInstanceId.make("codex");
const antigravityDriver = ProviderDriverKind.make("antigravity");
const antigravityId = ProviderInstanceId.make("antigravity");
const copilotDriver = ProviderDriverKind.make("githubCopilot");
const copilotId = ProviderInstanceId.make("githubCopilot");

function makeProvider(overrides: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: claudeId,
    driver: claudeDriver,
    installed: false,
    enabled: true,
    version: null,
    status: "error",
    auth: { status: "unknown" },
    checkedAt: "2026-09-02T00:00:00.000Z",
    models: [],
    skills: [],
    slashCommands: [],
    setup: { canAuthenticate: true, canInstall: true },
    ...overrides,
  };
}

function guidedDialog(
  provider: ServerProvider,
  agent: string,
  extra: Partial<GuidedAgentSetupProps> = {},
) {
  return (
    <AgentSetupDialog
      driver={provider.driver}
      agent={agent}
      action={{ label: "setUp", opens: "guided", tone: "none" }}
      reason={null}
      onCheckAgain={vi.fn(async () => undefined)}
      onClose={vi.fn()}
      setupPanel={
        <GuidedAgentSetup
          surface="dialog"
          environmentId={environmentId}
          environmentLabel="This Mac"
          agent={agent}
          provider={provider}
          platformOs="darwin"
          readOnly={false}
          onEnable={vi.fn()}
          {...extra}
        />
      }
    />
  );
}

function resetMocks() {
  setup.auth = null;
  setup.installation = null;
  setup.installError = null;
  setup.callbackMode = "client";
  setup.authState.mockClear();
  setup.installState.mockClear();
  setup.startAuth.mockReset();
  setup.completeAuth.mockReset();
  setup.respondAuth.mockReset();
  setup.cancelAuth.mockReset();
  setup.startInstall.mockReset();
  setup.cancelInstall.mockReset();
  setup.refreshProviders.mockReset();
  setup.openExternal.mockReset();
  setup.openExternal.mockResolvedValue(undefined);
}

describe("AgentSetupDialog & GuidedAgentSetup", () => {
  it("shows expanded CommandBlock on CLI install ready without auto-starting, Cancel, or stepper", async () => {
    resetMocks();
    await using _screen = await render(guidedDialog(makeProvider(), "Claude Code"));

    const dialog = page.getByRole("dialog", { name: "Install Claude Code" });
    await expect.element(dialog).toBeVisible();
    await expect
      .element(page.getByText(/curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/))
      .toBeVisible();
    await expect
      .element(
        page.getByText("Runs Anthropic's installer, which may also change your shell profile."),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Install Claude Code", exact: true }))
      .toBeVisible();
    expect(setup.startInstall).not.toHaveBeenCalled();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
    expect(document.body.textContent).not.toContain("Step 1 of 2");
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute("data-slot")).toBe("dialog-popup");
    });
  });

  it("omits CommandBlock on Antigravity install ready and shows Install Antigravity CLI", async () => {
    resetMocks();
    await using _screen = await render(
      guidedDialog(
        makeProvider({ instanceId: antigravityId, driver: antigravityDriver }),
        "Antigravity CLI",
      ),
    );

    await expect
      .element(page.getByRole("dialog", { name: "Install Antigravity CLI" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Install Antigravity CLI", exact: true }))
      .toBeVisible();
    expect(page.getByRole("button", { name: "Copy command" }).query()).toBeNull();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
  });

  it("shows only progress with zero command and zero footer while installing in dialog mode, and Cancel installation in inline mode", async () => {
    resetMocks();
    setup.installation = {
      driver: claudeDriver,
      operationId: "op-1",
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      version: null,
      installedVersion: null,
      canRemove: false,
      message: null,
    };

    {
      await using _screen = await render(guidedDialog(makeProvider(), "Claude Code"));
      await expect.element(page.getByText("Running the official installer…")).toBeVisible();
      await expect
        .element(page.getByText("Keep Bottega open while installing. Sign-in starts right after."))
        .toBeVisible();
      expect(
        page.getByText(/curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/).query(),
      ).toBeNull();
      expect(page.getByRole("button", { name: "Cancel installation" }).query()).toBeNull();
      expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
    }

    setup.cancelInstall.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    {
      await using screen = await render(
        <GuidedAgentSetup
          surface="inline"
          environmentId={environmentId}
          environmentLabel="This Mac"
          agent="Claude Code"
          provider={makeProvider()}
          platformOs="darwin"
        />,
      );
      const cancelBtn = screen.getByRole("button", { name: "Cancel installation" });
      await expect.element(cancelBtn).toBeVisible();
      await userEvent.click(cancelBtn);
      expect(setup.cancelInstall).toHaveBeenCalledWith({
        environmentId,
        input: { instanceId: claudeId, operationId: "op-1" },
      });
    }
  });

  it("shows error Alert with Copy error and Retry installation without any install command on install failure", async () => {
    resetMocks();
    setup.installation = {
      driver: claudeDriver,
      operationId: null,
      phase: "failed",
      downloadedBytes: 0,
      totalBytes: null,
      version: null,
      installedVersion: null,
      canRemove: false,
      message: "Installer exited with code 7.",
    };
    await using _screen = await render(guidedDialog(makeProvider(), "Claude Code"));

    await expect.element(page.getByText("Could not install Claude Code")).toBeVisible();
    await expect.element(page.getByText("Installer exited with code 7.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy error" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Retry installation" })).toBeVisible();
    expect(
      page.getByText(/curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/).query(),
    ).toBeNull();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
  });

  it("shows localhost callback URL form inside cohesive Having trouble? only when acceptsCallback is true", async () => {
    resetMocks();
    setup.auth = {
      instanceId: antigravityId,
      phase: "waiting",
      flowId: "flow-agy",
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
      interaction: {
        type: "browser",
        id: "browser-1",
        url: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
        acceptsCallback: true,
        requiresConsent: false,
      },
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };
    setup.completeAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });

    {
      await using _screen = await render(
        guidedDialog(
          makeProvider({
            instanceId: antigravityId,
            driver: antigravityDriver,
            installed: true,
            auth: { status: "unauthenticated" },
          }),
          "Antigravity CLI",
        ),
      );

      await expect.element(page.getByText("Waiting for browser sign-in…")).toBeVisible();
      await expect.element(page.getByRole("button", { name: "Reopen browser" })).toBeVisible();
      expect(page.getByRole("button", { name: "Cancel sign-in" }).query()).toBeNull();

      const trigger = page.getByRole("button", { name: "Having trouble?" });
      await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
      await userEvent.click(trigger);

      await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
      await expect.element(page.getByRole("button", { name: "Copy link" })).toBeVisible();
      const input = page.getByRole("textbox", { name: "Sign-in callback URL" });
      await expect.element(input).toBeVisible();

      await userEvent.fill(input, "http://localhost:54321/callback?code=ok");
      await userEvent.click(page.getByRole("button", { name: "Connect", exact: true }));

      expect(setup.completeAuth).toHaveBeenCalledWith({
        environmentId,
        input: {
          instanceId: antigravityId,
          flowId: "flow-agy",
          callbackUrl: "http://localhost:54321/callback?code=ok",
        },
      });
    }

    // Local Claude (acceptsCallback: false) must NOT render the localhost callback URL form.
    setup.auth = {
      instanceId: claudeId,
      phase: "waiting",
      flowId: "flow-claude-local",
      authorizationUrl: "https://claude.ai/oauth/authorize?state=local",
      interaction: {
        type: "browser",
        id: "browser-2",
        url: "https://claude.ai/oauth/authorize?state=local",
        acceptsCallback: false,
        requiresConsent: false,
      },
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };

    {
      await using _screen = await render(
        guidedDialog(
          makeProvider({ installed: true, auth: { status: "unauthenticated" } }),
          "Claude Code",
        ),
      );
      await userEvent.click(page.getByRole("button", { name: "Having trouble?" }));
      await expect.element(page.getByRole("button", { name: "Copy link" })).toBeVisible();
      expect(page.getByRole("textbox", { name: "Sign-in callback URL" }).query()).toBeNull();
    }

    setup.auth = null;
    await publish();
  });

  it("renders remote Claude 2-step paste-code flow and submits the password code via completeAuth", async () => {
    resetMocks();
    setup.auth = {
      instanceId: claudeId,
      phase: "waiting",
      flowId: "flow-claude-remote",
      authorizationUrl: "https://claude.ai/oauth/authorize?state=remote",
      interaction: {
        type: "browser",
        id: "browser-remote",
        url: "https://claude.ai/oauth/authorize?state=remote",
        acceptsCallback: true,
        requiresConsent: false,
      },
      methods: [
        { id: "claudeai", name: "Claude subscription", description: null, type: "agent" },
        { id: "console", name: "Anthropic Console", description: null, type: "agent" },
        { id: "sso", name: "Single sign-on", description: null, type: "agent" },
      ],
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };
    setup.completeAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });

    await using _screen = await render(
      guidedDialog(
        makeProvider({ installed: true, auth: { status: "unauthenticated" } }),
        "Claude Code",
        { environmentLabel: "Work Linux Box" },
      ),
    );

    await expect.element(page.getByText("Open claude.ai and sign in")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Open claude.ai" }));
    expect(setup.openExternal).toHaveBeenCalledWith(
      "https://claude.ai/oauth/authorize?state=remote",
    );
    await expect.element(page.getByText(/Opened in your browser\./)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open again" })).toBeVisible();

    const codeInput = page.getByLabelText("Paste the code shown on claude.ai");
    await expect.element(codeInput).toHaveAttribute("type", "password");
    await userEvent.fill(codeInput, "one-time-claude-code");
    await userEvent.click(page.getByRole("button", { name: "Finish", exact: true }));

    expect(setup.completeAuth).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId: claudeId,
        flowId: "flow-claude-remote",
        callbackUrl: "one-time-claude-code",
      },
    });
  });

  it("renders remote Codex device code, 403 recovery choice rows, API key credentials, and Other ways menu", async () => {
    resetMocks();
    const onSwitchToManagedCodex = vi.fn();
    setup.auth = {
      instanceId: codexId,
      phase: "waiting",
      flowId: "flow-codex-device",
      authorizationUrl: "https://auth.openai.com/codex/device",
      interaction: {
        type: "deviceCode",
        id: "device-1",
        url: "https://auth.openai.com/codex/device",
        userCode: "WDJB-MJHT",
      },
      methods: [
        { id: "chatgpt", name: "ChatGPT account", description: null, type: "agent" },
        { id: "apiKey", name: "API key", description: null, type: "credentials" },
      ],
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };

    await using _screen = await render(
      guidedDialog(
        makeProvider({
          instanceId: codexId,
          driver: codexDriver,
          installed: true,
          auth: { status: "unauthenticated" },
        }),
        "Codex",
        {
          environmentLabel: "Work Linux Box",
          onSwitchToManagedCodex,
          terminal: {
            environmentId,
            providerInstanceId: codexId,
            cwd: "/workspace",
            command: "codex login",
            keybindings: [],
          },
        },
      ),
    );

    await expect.element(page.getByText("WDJB-MJHT")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open auth.openai.com" })).toBeVisible();

    // Open Other ways native Menu and verify method choices + terminal separator item.
    await userEvent.click(page.getByRole("button", { name: "Other ways" }));
    await expect.element(page.getByRole("menuitem", { name: "Use OpenAI API key" })).toBeVisible();
    if (isHidden("codex-chatgpt-managed")) {
      expect(page.getByRole("menuitem", { name: "Bottega built-in Codex" }).query()).toBeNull();
    } else {
      await expect
        .element(page.getByRole("menuitem", { name: "Bottega built-in Codex" }))
        .toBeVisible();
    }
    await expect.element(page.getByRole("menuitem", { name: "Sign in in terminal" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    // Transition to 403 device-code disabled recovery.
    setup.auth = {
      instanceId: codexId,
      phase: "failed",
      flowId: null,
      authorizationUrl: null,
      methods: [
        { id: "chatgpt", name: "ChatGPT account", description: null, type: "agent" },
        { id: "apiKey", name: "API key", description: null, type: "credentials" },
      ],
      expiresAt: null,
      message:
        "ChatGPT refused device code sign-in. Turn on device code sign-in for Codex in ChatGPT security settings, or use an API key.",
    };
    await publish();

    await expect
      .element(page.getByText("Device code sign-in is turned off in ChatGPT"))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: /Use OpenAI API key/ })).toBeVisible();
    if (isHidden("codex-chatgpt-managed")) {
      expect(page.getByRole("button", { name: /Use Bottega's built-in Codex/ }).query()).toBeNull();
    } else {
      await expect
        .element(page.getByRole("button", { name: /Use Bottega's built-in Codex/ }))
        .toBeVisible();
    }
    await expect.element(page.getByRole("button", { name: "Try device code again" })).toBeVisible();

    // Transition to credentials form and submit an API key.
    setup.respondAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    setup.auth = {
      instanceId: codexId,
      phase: "waiting",
      flowId: "flow-codex-key",
      authorizationUrl: null,
      interaction: {
        type: "credentials",
        id: "apiKey",
        fields: [{ name: "apiKey", label: "OpenAI API key", secret: true }],
      },
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };
    await publish();

    const keyInput = page.getByLabelText("OpenAI API key");
    await expect.element(keyInput).toHaveAttribute("type", "password");
    await userEvent.fill(keyInput, "sk-test-key");
    await userEvent.click(page.getByRole("button", { name: "Connect", exact: true }));

    expect(setup.respondAuth).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId: codexId,
        flowId: "flow-codex-key",
        interactionId: "apiKey",
        response: { type: "credentials", values: { apiKey: "sk-test-key" } },
      },
    });
  });

  it("handles GitHub Copilot device code, plaintext storage consent, and local Enterprise browser auto-open", async () => {
    resetMocks();
    setup.cancelAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    setup.respondAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    const methods = [
      { id: "github", name: "GitHub.com", description: null, type: "agent" as const },
      {
        id: "enterprise",
        name: "GitHub Enterprise Cloud (ghe.com)",
        description: null,
        type: "credentials" as const,
      },
    ];
    setup.auth = {
      instanceId: copilotId,
      phase: "waiting",
      flowId: "flow-copilot-1",
      authorizationUrl: null,
      interaction: {
        type: "deviceCode",
        id: "deviceCode",
        url: "https://github.com/login/device",
        userCode: "ABCD-1234",
      },
      methods,
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };

    await using _screen = await render(
      guidedDialog(
        makeProvider({
          instanceId: copilotId,
          driver: copilotDriver,
          installed: true,
          auth: { status: "unauthenticated" },
          setup: { canInstall: false, canAuthenticate: true },
        }),
        "GitHub Copilot",
        { environmentLabel: "Work Linux Box" },
      ),
    );

    await expect.element(page.getByText("ABCD-1234")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open github.com" })).toBeVisible();
    expect(document.body.textContent).not.toContain("ChatGPT Security settings");

    // Headless host without a keychain asks before saving plaintext sign-in.
    setup.auth = {
      ...setup.auth,
      interaction: { type: "plaintextStorage", id: "plaintextStorage" },
    };
    await publish();

    await expect
      .element(page.getByText(/found no system keychain on Work Linux Box/i))
      .toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save without encryption" }));
    expect(setup.respondAuth).toHaveBeenLastCalledWith({
      environmentId,
      input: {
        instanceId: copilotId,
        flowId: "flow-copilot-1",
        interactionId: "plaintextStorage",
        response: { type: "plaintextStorage", allow: true },
      },
    });

    // Local Enterprise sign-in: select Enterprise from Other ways -> submit ghe.com host -> browser auto-opens.
    setup.callbackMode = "server";
    setup.auth = {
      instanceId: copilotId,
      phase: "idle",
      flowId: null,
      authorizationUrl: null,
      methods,
      expiresAt: null,
      message: null,
    };
    await publish();

    setup.startAuth.mockImplementation(async () => {
      setup.auth = {
        instanceId: copilotId,
        phase: "waiting",
        flowId: "flow-copilot-enterprise",
        authorizationUrl: null,
        interaction: {
          type: "credentials",
          id: "enterpriseHost",
          fields: [{ name: "host", label: "ghe.com address", secret: false }],
        },
        methods,
        expiresAt: "2026-09-02T00:05:00.000Z",
        message: null,
      };
      await publish();
      return { _tag: "Success", value: setup.auth };
    });

    await userEvent.click(page.getByRole("button", { name: "Other ways" }));
    await userEvent.click(
      page.getByRole("menuitem", { name: "GitHub Enterprise Cloud (ghe.com)" }),
    );

    expect(setup.startAuth).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId: copilotId,
        callbackMode: "server",
        methodId: "enterprise",
      },
    });
    await expect.element(page.getByText("Enter your credentials below.")).toBeVisible();
    expect(document.body.textContent).not.toContain("Enter your API key");
    await userEvent.fill(page.getByLabelText("ghe.com address"), "acme.ghe.com");
    await userEvent.click(page.getByRole("button", { name: "Continue", exact: true }));
    expect(setup.respondAuth).toHaveBeenLastCalledWith({
      environmentId,
      input: {
        instanceId: copilotId,
        flowId: "flow-copilot-enterprise",
        interactionId: "enterpriseHost",
        response: { type: "credentials", values: { host: "acme.ghe.com" } },
      },
    });

    setup.auth = {
      ...setup.auth!,
      authorizationUrl: "https://acme.ghe.com/login/oauth/authorize",
      interaction: {
        type: "browser",
        id: "browser",
        url: "https://acme.ghe.com/login/oauth/authorize",
        requiresConsent: false,
        acceptsCallback: false,
      },
    };
    await publish();

    await expect.element(page.getByText("Waiting for browser sign-in…")).toBeVisible();
    await vi.waitFor(() => {
      expect(setup.openExternal).toHaveBeenCalledWith("https://acme.ghe.com/login/oauth/authorize");
    });
  });

  it("starts sign-in when the installed snapshot arrives before startInstall resolves", async () => {
    resetMocks();
    let resolveStartInstall!: (value: { _tag: "Success"; value: ProviderInstallState }) => void;
    setup.startInstall.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStartInstall = resolve;
        }),
    );
    setup.startAuth.mockResolvedValue({
      _tag: "Success",
      value: {
        instanceId: claudeId,
        phase: "starting",
        flowId: "flow-after-install",
        authorizationUrl: null,
        expiresAt: null,
        message: null,
      },
    });

    const missingClaude = makeProvider();
    await using screen = await render(guidedDialog(missingClaude, "Claude Code"));

    await userEvent.click(page.getByRole("button", { name: "Install Claude Code" }));
    expect(setup.startInstall).toHaveBeenCalledOnce();

    // Deliver the installed snapshot while startInstall is still in flight.
    await screen.rerender(
      guidedDialog(
        makeProvider({ installed: true, status: "warning", auth: { status: "unauthenticated" } }),
        "Claude Code",
      ),
    );
    expect(setup.startAuth).not.toHaveBeenCalled();

    // Now resolve startInstall; clearing pending must trigger automatic sign-in.
    await act(async () => {
      resolveStartInstall({
        _tag: "Success",
        value: {
          driver: claudeDriver,
          operationId: "op-fast",
          phase: "succeeded",
          downloadedBytes: 0,
          totalBytes: null,
          version: null,
          installedVersion: null,
          canRemove: false,
          message: null,
        },
      });
    });

    await vi.waitFor(() => {
      expect(setup.startAuth).toHaveBeenCalledOnce();
    });
  });

  it("gates built-in Codex during fresh install and surfaces save failures inline when shown", async () => {
    resetMocks();
    const onSwitchToManagedCodex = vi.fn(async () => "Could not save Codex setup. Disk full");

    await using _screen = await render(
      guidedDialog(
        makeProvider({
          instanceId: codexId,
          driver: codexDriver,
          installed: false,
        }),
        "Codex",
        { onSwitchToManagedCodex },
      ),
    );

    if (isHidden("codex-chatgpt-managed")) {
      expect(page.getByRole("button", { name: "Use built-in Codex" }).query()).toBeNull();
      await expect.element(page.getByRole("button", { name: "Install Codex" })).toBeVisible();
      expect(onSwitchToManagedCodex).not.toHaveBeenCalled();
      return;
    }

    const builtInBtn = page.getByRole("button", { name: "Use built-in Codex" });
    await expect.element(builtInBtn).toBeVisible();
    await userEvent.click(builtInBtn);

    expect(onSwitchToManagedCodex).toHaveBeenCalledOnce();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Could not save Codex setup. Disk full");
    await expect.element(page.getByRole("button", { name: "Install Codex" })).toBeVisible();
  });

  it("retries switching to existing CLI on onboarding save failures without starting managed setup", async () => {
    resetMocks();
    const onModeChange = vi.fn();
    await using _screen = await render(
      <AgentSetupDialog
        driver={codexDriver}
        agent="Codex"
        action={{ label: "setUp", tone: "none", opens: "setup" }}
        reason={null}
        setupPanel={
          <CodexSetupSection
            presentation="onboarding"
            environmentId={environmentId}
            instanceId={codexId}
            provider={makeProvider({
              instanceId: codexId,
              driver: codexDriver,
              installed: false,
              auth: { status: "unauthenticated", subscriptionSharing: true },
              setup: { canInstall: true, canAuthenticate: true },
            })}
            mode="managed"
            enabled
            externalError="Could not save Codex setup. Disk full"
            onModeChange={onModeChange}
          />
        }
        onCheckAgain={vi.fn(async () => undefined)}
        onClose={vi.fn()}
      />,
    );

    await expect.element(page.getByText("Could not save Codex setup. Disk full")).toBeVisible();
    expect(page.getByRole("button", { name: "Try again" }).query()).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Use existing CLI" }));

    expect(onModeChange).toHaveBeenCalledWith("existing");
    expect(setup.startInstall).not.toHaveBeenCalled();
    expect(setup.startAuth).not.toHaveBeenCalled();
  });

  it("cancels only the sign-in flow started by this dialog when closed", async () => {
    resetMocks();
    const onClose = vi.fn();
    setup.cancelAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    setup.startAuth.mockImplementation(async () => {
      const waiting: ProviderAuthState = {
        instanceId: antigravityId,
        phase: "waiting",
        flowId: "flow-agy-owned",
        authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=close-test",
        interaction: {
          type: "browser",
          id: "browser-close",
          url: "https://accounts.google.com/o/oauth2/v2/auth?state=close-test",
          acceptsCallback: true,
          requiresConsent: false,
        },
        expiresAt: "2026-09-02T00:05:00.000Z",
        message: null,
      };
      setup.auth = waiting;
      await publish();
      return { _tag: "Success", value: waiting };
    });

    const installedAntigravity = makeProvider({
      instanceId: antigravityId,
      driver: antigravityDriver,
      installed: true,
      auth: { status: "unauthenticated" },
    });

    {
      await using _screen = await render(
        <AgentSetupDialog
          driver={antigravityDriver}
          agent="Antigravity CLI"
          action={{ label: "signIn", opens: "guided", tone: "warn" }}
          reason={null}
          onCheckAgain={vi.fn(async () => undefined)}
          onClose={onClose}
          setupPanel={
            <GuidedAgentSetup
              surface="dialog"
              environmentId={environmentId}
              environmentLabel="This Mac"
              agent="Antigravity CLI"
              provider={installedAntigravity}
              platformOs="darwin"
              readOnly={false}
            />
          }
        />,
      );

      await userEvent.click(page.getByRole("button", { name: "Sign in with Google" }));
      await expect.element(page.getByText("Waiting for browser sign-in…")).toBeVisible();

      await userEvent.click(page.getByRole("button", { name: "Close" }));
      expect(setup.cancelAuth).toHaveBeenCalledWith({
        environmentId,
        input: { instanceId: antigravityId, flowId: "flow-agy-owned" },
      });
      expect(onClose).toHaveBeenCalledOnce();
    }

    // Closing a dialog that only observed a flow started elsewhere must leave that flow running.
    resetMocks();
    const onCloseExternal = vi.fn();
    setup.auth = {
      instanceId: antigravityId,
      phase: "waiting",
      flowId: "flow-external",
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=external",
      interaction: {
        type: "browser",
        id: "browser-external",
        url: "https://accounts.google.com/o/oauth2/v2/auth?state=external",
        acceptsCallback: true,
        requiresConsent: false,
      },
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };

    {
      await using _screen = await render(
        <AgentSetupDialog
          driver={antigravityDriver}
          agent="Antigravity CLI"
          action={{ label: "signIn", opens: "guided", tone: "warn" }}
          reason={null}
          onCheckAgain={vi.fn(async () => undefined)}
          onClose={onCloseExternal}
          setupPanel={
            <GuidedAgentSetup
              surface="dialog"
              environmentId={environmentId}
              environmentLabel="This Mac"
              agent="Antigravity CLI"
              provider={installedAntigravity}
              platformOs="darwin"
              readOnly={false}
            />
          }
        />,
      );

      await userEvent.click(page.getByRole("button", { name: "Close" }));
      expect(setup.cancelAuth).not.toHaveBeenCalled();
      expect(onCloseExternal).toHaveBeenCalledOnce();
    }
  });

  it("skips providerInstallState subscription and allows sign-in when a provider has no installation service", async () => {
    resetMocks();
    setup.installError = "Installation is not available for this provider instance.";
    setup.startAuth.mockResolvedValue({
      _tag: "Success",
      value: {
        instanceId: ProviderInstanceId.make("cursor"),
        phase: "starting",
        flowId: "flow-cursor",
        authorizationUrl: null,
        expiresAt: null,
        message: null,
      },
    });
    const cursorProvider = makeProvider({
      instanceId: ProviderInstanceId.make("cursor"),
      driver: ProviderDriverKind.make("cursor"),
      installed: true,
      status: "warning",
      auth: { status: "unauthenticated" },
      setup: { canInstall: false, canAuthenticate: true },
    });

    await using _screen = await render(guidedDialog(cursorProvider, "Cursor"));

    expect(setup.installState).not.toHaveBeenCalled();
    const signInBtn = page.getByRole("button", { name: "Sign in" });
    await expect.element(signInBtn).toBeEnabled();
    await userEvent.click(signInBtn);
    expect(setup.startAuth).toHaveBeenCalledOnce();
  });

  it("cancels an owned sign-in when the dialog unmounts mid-flow or while startAuth is pending", async () => {
    resetMocks();
    setup.cancelAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    let resolveStartAuth!: (value: { _tag: "Success"; value: ProviderAuthState }) => void;
    setup.startAuth.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStartAuth = resolve;
        }),
    );

    const installedClaude = makeProvider({
      installed: true,
      status: "warning",
      auth: { status: "unauthenticated" },
    });

    const screen = await render(guidedDialog(installedClaude, "Claude Code"));
    await userEvent.click(page.getByRole("button", { name: "Sign in" }));
    expect(setup.startAuth).toHaveBeenCalledOnce();

    // Unmount (e.g. Chat navigates to another computer) while startAuth is still pending.
    await screen.unmount();

    await act(async () => {
      resolveStartAuth({
        _tag: "Success",
        value: {
          instanceId: claudeId,
          phase: "waiting",
          flowId: "flow-pending-nav",
          authorizationUrl: "https://claude.ai/oauth/authorize?state=nav",
          expiresAt: "2026-09-02T00:05:00.000Z",
          message: null,
        },
      });
    });

    await vi.waitFor(() => {
      expect(setup.cancelAuth).toHaveBeenCalledWith({
        environmentId,
        input: { instanceId: claudeId, flowId: "flow-pending-nav" },
      });
    });

    // Unmount while an owned waiting sign-in is active must also cancel that flow.
    resetMocks();
    setup.cancelAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });
    setup.startAuth.mockImplementation(async () => {
      const waiting: ProviderAuthState = {
        instanceId: claudeId,
        phase: "waiting",
        flowId: "flow-waiting-nav",
        authorizationUrl: "https://claude.ai/oauth/authorize?state=waiting-nav",
        expiresAt: "2026-09-02T00:05:00.000Z",
        message: null,
      };
      setup.auth = waiting;
      await publish();
      return { _tag: "Success", value: waiting };
    });

    const waitingScreen = await render(guidedDialog(installedClaude, "Claude Code"));
    await userEvent.click(page.getByRole("button", { name: "Sign in" }));
    await expect.element(page.getByText("Waiting for browser sign-in…")).toBeVisible();
    await waitingScreen.unmount();

    expect(setup.cancelAuth).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId: claudeId, flowId: "flow-waiting-nav" },
    });
  });

  it("shows no Cancel button on manual setup and surfaces Copy error when recheck still fails", async () => {
    resetMocks();
    const onCheckAgain = vi.fn(async () => undefined);
    await using _screen = await render(
      <AgentSetupDialog
        driver={claudeDriver}
        agent="Claude"
        action={{ label: "install", opens: "manual", tone: "none" }}
        reason="claude: command not found"
        onCheckAgain={onCheckAgain}
        onClose={vi.fn()}
      />,
    );

    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Check again" }));
    expect(onCheckAgain).toHaveBeenCalledOnce();
    await expect.element(page.getByText("Still not found on this computer")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy error" })).toBeVisible();
  });
});

describe("OnboardingProjectsAsk", () => {
  it("renders the three-item read list and optional usage limits switch card", async () => {
    const setIncludeUsage = vi.fn();
    await using screen = await render(
      <OnboardingProjectsAsk
        usage={{
          usageCheckboxId: "onboarding-usage-access",
          includeUsage: true,
          setIncludeUsage,
        }}
        disabled={false}
      />,
    );

    await expect.element(screen.getByText("Folders you worked in")).toBeVisible();
    await expect.element(screen.getByText("Their git remotes")).toBeVisible();
    await expect.element(screen.getByText("Past conversations")).toBeVisible();
    await expect.element(screen.getByText("Optional")).toBeVisible();

    const usageSwitch = screen.getByRole("switch", { name: /Show agent usage limits/ });
    await expect.element(usageSwitch).toHaveAttribute("aria-checked", "true");
    await userEvent.click(usageSwitch);
    expect(setIncludeUsage).toHaveBeenCalledWith(false);
  });
});
