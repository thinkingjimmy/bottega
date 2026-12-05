/**
 * [INPUT]: AgentSetupDialog, OnboardingAntigravitySetup, OnboardingProjectsAsk, test/render helpers, vitest browser userEvent.
 * [OUTPUT]: Browser tests covering Scheme A onboarding setup dialog states (focus, idle/failed/waiting auth troubleshooting, no redundant cancel) and projects-import switch card.
 * [POS]: Browser test suite beside apps/web/src/bottega/onboarding components.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderAuthState,
  type ProviderInstallState,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";

const setup = vi.hoisted(() => ({
  auth: null as ProviderAuthState | null,
  installation: null as ProviderInstallState | null,
  authState: vi.fn(() => "auth"),
  installState: vi.fn(() => "installation"),
  startAuth: vi.fn(),
  completeAuth: vi.fn(),
  respondAuth: vi.fn(),
  cancelAuth: vi.fn(),
  startInstall: vi.fn(),
  cancelInstall: vi.fn(),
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
    },
  };
});

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));

const queryListeners = vi.hoisted(() => new Set<() => void>());
vi.mock(import("../../state/query"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    queryListeners.add(listener);
    return () => queryListeners.delete(listener);
  };
  return {
    ...(await original()),
    useEnvironmentQuery: ((atom: string) => ({
      data: useSyncExternalStore(subscribe, () =>
        atom === "auth" ? setup.auth : setup.installation,
      ),
      error: null,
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
import { OnboardingAntigravitySetup } from "./OnboardingAntigravitySetup";
import { OnboardingProjectsAsk } from "./OnboardingProjectsAsk";

const environmentId = EnvironmentId.make("local");
const antigravityDriver = ProviderDriverKind.make("antigravity");
const antigravityId = ProviderInstanceId.make("antigravity");

const baseProvider: ServerProvider = {
  instanceId: antigravityId,
  driver: antigravityDriver,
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
};

function antigravityDialog(provider: ServerProvider = baseProvider) {
  return (
    <AgentSetupDialog
      driver={antigravityDriver}
      agent="Antigravity CLI"
      action={{ label: "setUp", opens: "setup", tone: "none" }}
      reason={null}
      onCheckAgain={vi.fn(async () => undefined)}
      onClose={vi.fn()}
      setupPanel={
        <OnboardingAntigravitySetup
          environmentId={environmentId}
          environmentLabel="This computer"
          agent="Antigravity CLI"
          provider={provider}
          config={{ enabled: true }}
          readOnly={false}
          onEnable={vi.fn()}
        />
      }
    />
  );
}

describe("AgentSetupDialog & OnboardingAntigravitySetup", () => {
  it("focuses the dialog container without a redundant Cancel button or step badge when Antigravity is not installed", async () => {
    setup.auth = null;
    setup.installation = null;
    await using _screen = await render(antigravityDialog());

    const dialog = page.getByRole("dialog", { name: "Set up Antigravity CLI" });
    await expect.element(dialog).toBeVisible();
    await expect.element(page.getByText("Managed Antigravity CLI")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Install Antigravity", exact: true }))
      .toBeVisible();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
    expect(document.body.textContent).not.toContain("Step 1 of 2");
    expect(document.activeElement?.getAttribute("data-slot")).toBe("dialog-popup");
  });

  it("shows a single error alert with Copy error and Retry installation on install failure without the info card", async () => {
    setup.auth = null;
    setup.installation = {
      driver: antigravityDriver,
      operationId: null,
      phase: "failed",
      downloadedBytes: 0,
      totalBytes: null,
      version: null,
      installedVersion: null,
      canRemove: false,
      message: "Connection timed out while contacting registry.",
    };
    await using _screen = await render(antigravityDialog());

    await expect.element(page.getByText("Could not download Antigravity CLI")).toBeVisible();
    await expect
      .element(page.getByText("Connection timed out while contacting registry."))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy error" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Retry installation" })).toBeVisible();
    expect(page.getByText("Managed Antigravity CLI").query()).toBeNull();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();
  });

  it("keeps browser sign-in troubleshooting collapsed until Having trouble? is expanded and submits callback URLs", async () => {
    setup.installation = null;
    setup.auth = {
      instanceId: antigravityId,
      phase: "waiting",
      flowId: "flow-1",
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-only",
      expiresAt: "2026-09-02T00:05:00.000Z",
      message: null,
    };
    setup.completeAuth.mockResolvedValue({ _tag: "Success", value: { ok: true } });

    await using _screen = await render(
      antigravityDialog({
        ...baseProvider,
        installed: true,
        auth: { status: "unauthenticated" },
      }),
    );

    await expect.element(page.getByText("Waiting for browser sign-in…")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Cancel sign-in" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Reopen browser" })).toBeVisible();
    expect(page.getByRole("button", { name: "Copy sign-in link" }).query()).toBeNull();

    const trigger = page.getByRole("button", { name: "Having trouble?" });
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(trigger);

    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
    await expect.element(page.getByRole("button", { name: "Copy sign-in link" })).toBeVisible();
    const input = page.getByRole("textbox", { name: "Sign-in callback URL" });
    await expect.element(input).toBeVisible();

    await userEvent.fill(input, "http://localhost:54321/callback?code=ok");
    await userEvent.click(page.getByRole("button", { name: "Connect", exact: true }));

    expect(setup.completeAuth).toHaveBeenCalledWith({
      environmentId,
      input: {
        instanceId: antigravityId,
        flowId: "flow-1",
        callbackUrl: "http://localhost:54321/callback?code=ok",
      },
    });

    setup.auth = null;
    await publish();
  });

  it("shows no Cancel button on manual setup and surfaces Copy error when recheck still fails", async () => {
    const onCheckAgain = vi.fn(async () => undefined);
    await using _screen = await render(
      <AgentSetupDialog
        driver={ProviderDriverKind.make("claudeAgent")}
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
