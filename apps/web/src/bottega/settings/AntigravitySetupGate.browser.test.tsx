/**
 * [INPUT]: AntigravitySetupGate with mocked provider auth and install queries and commands.
 * [OUTPUT]: Browser tests for the focused next-step screen and its way back to the full settings.
 * [POS]: Covers apps/web/src/bottega/settings/AntigravitySetupGate.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderAuthState,
  type ProviderInstallState,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const setup = vi.hoisted(() => ({
  auth: null as ProviderAuthState | null,
  installation: null as ProviderInstallState | null,
  startAuth: vi.fn(),
  startInstall: vi.fn(),
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providerAuthState: (() => "auth") as never,
      providerInstallState: (() => "installation") as never,
      startProviderAuth: setup.startAuth as never,
      startProviderInstall: setup.startInstall as never,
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

import { AntigravitySetupGate } from "./AntigravitySetupGate";

const environmentId = EnvironmentId.make("local");
const instanceId = ProviderInstanceId.make("antigravity");
const provider: ServerProvider = {
  instanceId,
  driver: ProviderDriverKind.make("antigravity"),
  installed: true,
  enabled: true,
  version: "1.2.3",
  status: "warning",
  auth: { status: "unknown" },
  checkedAt: "2026-12-01T00:00:00.000Z",
  models: [],
  skills: [],
  slashCommands: [],
  setup: { canAuthenticate: true, canInstall: true },
};

function reset() {
  vi.clearAllMocks();
  setup.auth = {
    instanceId,
    phase: "idle",
    flowId: null,
    authorizationUrl: null,
    expiresAt: null,
    message: null,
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
  setup.startAuth.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  setup.startInstall.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
}

function gate(patch: Partial<ServerProvider> = {}, authMethod = "oauth-personal" as const) {
  return render(
    <AntigravitySetupGate
      environmentId={environmentId}
      environmentLabel="This Mac"
      instanceId={instanceId}
      provider={{ ...provider, ...patch }}
      displayName="Antigravity"
      icon={null}
      binaryPath={undefined}
      authMethod={authMethod}
      enabled
      readOnly={false}
    >
      <p>Full settings</p>
    </AntigravitySetupGate>,
  );
}

describe("AntigravitySetupGate", () => {
  it("shows only the sign-in step until the account is signed in, with a way to the full settings", async () => {
    reset();
    await using screen = await gate();

    await expect.element(screen.getByText("Sign in with Google")).toBeVisible();
    await expect
      .element(screen.getByText("Installed 1.2.3 on This Mac", { exact: false }))
      .toBeVisible();
    expect(screen.container.textContent).not.toContain("Full settings");

    await screen.getByRole("button", { name: "Sign in", exact: true }).click();
    expect(setup.startAuth).toHaveBeenCalledWith({ environmentId, input: { instanceId } });

    await screen.getByRole("button", { name: "Show all settings" }).click();
    await expect.element(screen.getByText("Full settings")).toBeVisible();
  });

  it("offers installation first when the runtime is missing", async () => {
    reset();
    await using screen = await gate({ installed: false, version: null });

    await expect.element(screen.getByText("Install Antigravity")).toBeVisible();
    await screen.getByRole("button", { name: "Install", exact: true }).click();
    expect(setup.startInstall).toHaveBeenCalledWith({ environmentId, input: { instanceId } });
  });

  it("keeps the full settings once signed in or for API key sign-in", async () => {
    reset();
    {
      await using screen = await gate({ auth: { status: "authenticated" } });
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }
    {
      await using screen = await gate({}, "gemini-api-key" as never);
      await expect.element(screen.getByText("Full settings")).toBeVisible();
    }
  });
});
