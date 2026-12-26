import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  cliTerminalStep,
  // bottega: Codex and guided agents share the onboarding setup logic.
  setupCardProvider,
  codexNeedsSetup,
  groupWelcomeAgents,
  welcomeAgentNeedsSetup,
} from "./welcomePage.logic";

function provider(name: string, overrides: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(name.toLowerCase()),
    driver: ProviderDriverKind.make(name.toLowerCase()),
    displayName: name,
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-08-23T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

const nameOf = (entry: ServerProvider) => entry.displayName ?? entry.driver;
const names = (entries: ReadonlyArray<ServerProvider>) => entries.map(nameOf);
const allowAll = () => true;

describe("groupWelcomeAgents", () => {
  it("lists agents on the computer by state, then name, and everything else by name", () => {
    const groups = groupWelcomeAgents(
      [
        provider("Zeta", { auth: { status: "unauthenticated" }, status: "error" }),
        provider("Codex"),
        provider("Pi", { enabled: false, status: "disabled" }),
        provider("Grok", { installed: false, status: "error", auth: { status: "unknown" } }),
        // bottega: Built-in GitHub Copilot is listed as an available onboarding agent.
        provider("githubCopilot", {
          displayName: "GitHub Copilot",
          driver: ProviderDriverKind.make("githubCopilot"),
          enabled: false,
          status: "disabled",
        }),
        provider("Claude"),
        provider("Cursor", { installed: false, status: "warning", auth: { status: "unknown" } }),
        // Dev servers always have this one ready; it must not count as a set-up agent.
        { ...provider("Replay"), instanceId: ProviderInstanceId.make("devReplay") },
      ],
      undefined,
      nameOf,
      allowAll,
    );

    expect(names(groups.found)).toEqual(["Claude", "Codex", "Zeta"]);
    // Cursor is still being checked; it stays listed instead of disappearing.
    // bottega: Built-in GitHub Copilot is included in available onboarding agents.
    expect(names(groups.available)).toEqual(["Cursor", "GitHub Copilot", "Grok", "Pi", "Replay"]);
    expect(groups.checking).toBe(true);
    expect(groups.readyCount).toBe(2);
  });
});

const managedCodexSettings: Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides"> =
  {
    providerInstances: {
      [ProviderInstanceId.make("codex")]: {
        driver: ProviderDriverKind.make("codex"),
        config: { setupMode: "managed" },
      },
    },
    projectSettingsOverrides: {},
  };

describe("cliTerminalStep", () => {
  it("waits while Codex is still in managed mode or checking, then opens once in existing mode", () => {
    const codex = (overrides: Partial<ServerProvider> = {}) => provider("Codex", overrides);
    const step = (
      overrides?: Partial<ServerProvider>,
      settings?: Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides">,
    ) => cliTerminalStep(codex(overrides), settings);

    // Still in managed mode before the switch to existing lands.
    expect(step({ auth: { status: "unauthenticated" } }, managedCodexSettings)).toBe("wait");
    expect(step({ installed: false, status: "warning", auth: { status: "unknown" } })).toBe("wait");
    expect(step({ installed: false, status: "error", auth: { status: "unknown" } })).toBe("open");
    expect(
      step({
        setup: { canAuthenticate: true, canInstall: true },
        auth: { status: "unauthenticated" },
      }),
    ).toBe("open");
    // A check that timed out still gets the sign-in command.
    expect(step({ status: "error", auth: { status: "unknown" } })).toBe("open");
    // A broken version is updated from its row in Settings, signed in, signed out, or unchecked.
    const broken = {
      status: "broken",
      message: "Update Codex.",
      recommendedVersion: null,
      recommendedRange: null,
    } as const;
    expect(step({ compatibilityAdvisory: broken })).toBe("done");
    expect(step({ compatibilityAdvisory: broken, auth: { status: "unauthenticated" } })).toBe(
      "done",
    );
    expect(
      step({ compatibilityAdvisory: broken, status: "error", auth: { status: "unknown" } }),
    ).toBe("done");
    // Signed in but needing a look for another reason: a sign-in would not help.
    expect(step({ status: "warning" })).toBe("done");
    // Signed in from its home files with the binary gone: the installer.
    expect(step({ installed: false, status: "error" })).toBe("open");
    expect(step()).toBe("done");
  });
});

describe("codexNeedsSetup", () => {
  it("opens the managed Codex setup card only for managed mode while not signed in", () => {
    const setup = (overrides: Partial<ServerProvider>) =>
      codexNeedsSetup(provider("Codex", overrides), managedCodexSettings);

    expect(setup({ installed: false, status: "error", auth: { status: "unknown" } })).toBe(true);
    expect(setup({ auth: { status: "unauthenticated" } })).toBe(true);
    // A check that timed out can still sign in with ChatGPT.
    expect(setup({ status: "error", auth: { status: "unknown" } })).toBe(true);
    // Signed in from its home files but the binary is gone: Install, not the card.
    expect(setup({ installed: false, status: "error" })).toBe(false);
    // A broken version gets Update on its row.
    expect(
      setup({
        auth: { status: "unauthenticated" },
        compatibilityAdvisory: {
          status: "broken",
          message: null,
          recommendedVersion: null,
          recommendedRange: null,
        },
      }),
    ).toBe(false);
    expect(setup({})).toBe(false);
    // Existing Codex uses guided/terminal setup instead of the managed ChatGPT card.
    expect(
      codexNeedsSetup(provider("Codex", { auth: { status: "unauthenticated" } }), undefined),
    ).toBe(false);
    const claude = provider("Claude", { auth: { status: "unauthenticated" } });
    expect(codexNeedsSetup(claude, managedCodexSettings)).toBe(false);
  });
});

describe("welcomeAgentNeedsSetup", () => {
  it("matches managed Codex and any provider advertising guided install or auth", () => {
    expect(
      welcomeAgentNeedsSetup(
        provider("Claude", {
          driver: ProviderDriverKind.make("claudeAgent"),
          installed: false,
          status: "error",
          auth: { status: "unknown" },
          setup: { canInstall: true, canAuthenticate: true },
        }),
        undefined,
      ),
    ).toBe(true);
    expect(
      welcomeAgentNeedsSetup(
        provider("Claude", {
          driver: ProviderDriverKind.make("claudeAgent"),
          installed: false,
          status: "error",
          auth: { status: "unknown" },
        }),
        undefined,
      ),
    ).toBe(false);
    expect(
      welcomeAgentNeedsSetup(
        provider("Codex", { auth: { status: "unauthenticated" } }),
        managedCodexSettings,
      ),
    ).toBe(true);
  });
});

// bottega: The same panel keeps its state across provider refreshes.
describe("setupCardProvider", () => {
  it("keeps the card on Codex's last status while a rebuild drops it, and closes once signed in", () => {
    const signedOut = provider("Codex", { auth: { status: "unauthenticated" } });
    const card = (providers: ReadonlyArray<ServerProvider>, last: ServerProvider | null = null) =>
      setupCardProvider({
        providers,
        instanceId: signedOut.instanceId,
        last,
        settings: managedCodexSettings,
      });

    expect(card([signedOut])).toBe(signedOut);
    // The instance is missing for one update while it is rebuilt.
    expect(card([], signedOut)).toBe(signedOut);
    expect(card([], provider("Other"))).toBeNull();
    expect(card([provider("Codex")])).toBeNull();
    expect(
      setupCardProvider({
        providers: [signedOut],
        instanceId: null,
        last: null,
        settings: undefined,
      }),
    ).toBeNull();
  });
});
