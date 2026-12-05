/**
 * [INPUT]: ProviderSetupGate with a stubbed server config, provider refresh and command terminal.
 * [OUTPUT]: Browser tests for the next-step screen of CLI providers and its way back to the full settings.
 * [POS]: Covers apps/web/src/bottega/settings/ProviderSetupGate.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const setup = vi.hoisted(() => ({ refresh: vi.fn() }));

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
      refreshProviders: Object.assign(setup.refresh, {
        permissionAtom: () => Atom.make(true),
      }) as never,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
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

function gate(provider: ServerProvider, onUseBuiltInCodex?: () => void) {
  setup.refresh.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  return render(
    <ProviderSetupGate
      environmentId={environmentId}
      environmentLabel="This Mac"
      instanceId={provider.instanceId}
      provider={provider}
      displayName={provider.driver === "codex" ? "Codex" : "Claude"}
      icon={null}
      binaryPath={undefined}
      antigravityAuthMethod="oauth-personal"
      managedCodex={false}
      enabled
      readOnly={false}
      onUseBuiltInCodex={onUseBuiltInCodex}
      onStartManagedSignIn={vi.fn()}
    >
      <p>Full settings</p>
    </ProviderSetupGate>,
  );
}

describe("ProviderSetupGate", () => {
  it("runs the official installer until the CLI is installed, with a way to the full settings", async () => {
    await using screen = await gate({
      ...claude,
      installed: false,
      version: null,
      status: "error",
      auth: { status: "unknown" },
    });

    await expect.element(screen.getByText("Install Claude")).toBeVisible();
    await expect
      .element(screen.getByTestId("terminal"))
      .toHaveTextContent("curl -fsSL https://claude.ai/install.sh | bash");
    expect(screen.container.textContent).not.toContain("Full settings");

    await screen.getByRole("button", { name: "Show all settings" }).click();
    await expect.element(screen.getByText("Full settings")).toBeVisible();
  });

  it("runs the sign-in command for a signed-out CLI", async () => {
    await using screen = await gate({
      ...claude,
      status: "warning",
      auth: { status: "unauthenticated" },
    });

    await expect.element(screen.getByText("Sign in to Claude")).toBeVisible();
    await expect.element(screen.getByTestId("terminal")).toHaveTextContent("claude auth login");
    await expect
      .element(screen.getByText("Installed 2.1.0 on This Mac", { exact: false }))
      .toBeVisible();
  });

  it("offers Bottega's own Codex beside the installer", async () => {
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
      useBuiltIn,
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

  it("shows the full settings once the provider can run", async () => {
    await using screen = await gate(claude);
    await expect.element(screen.getByText("Full settings")).toBeVisible();
  });
});
