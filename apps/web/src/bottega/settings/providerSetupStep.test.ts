/**
 * [INPUT]: providerSetupStep and providerInstallCommand with provider snapshots.
 * [OUTPUT]: Unit tests for which providers the settings pane gates and with which step.
 * [POS]: Covers apps/web/src/bottega/settings/providerSetupStep.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { providerInstallCommand, providerSetupStep } from "./providerSetupStep";

const ready: ServerProvider = {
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
const cli = { managedCodex: false };

describe("providerSetupStep", () => {
  it("asks for installation, then sign-in, then nothing", () => {
    expect(
      providerSetupStep(
        { ...ready, installed: false, status: "error", auth: { status: "unknown" } },
        cli,
      ),
    ).toBe("install");
    expect(
      providerSetupStep({ ...ready, status: "warning", auth: { status: "unauthenticated" } }, cli),
    ).toBe("signIn");
    expect(
      providerSetupStep(
        { ...ready, status: "error", auth: { status: "unauthenticated" } },
        { managedCodex: false, hasSignInKey: true },
      ),
    ).toBeNull();
    expect(
      providerSetupStep(
        { ...ready, installed: false, status: "error", auth: { status: "unknown" } },
        { managedCodex: false, hasSignInKey: true },
      ),
    ).toBe("install");
    expect(providerSetupStep(ready, cli)).toBeNull();
  });

  it("keeps the full settings where the fix lives there", () => {
    const cases: ReadonlyArray<[string, ServerProvider | undefined]> = [
      ["no snapshot yet", undefined],
      ["disabled", { ...ready, enabled: false, auth: { status: "unauthenticated" } }],
      [
        "installed CLI that fails to start",
        { ...ready, status: "error", auth: { status: "unknown" } },
      ],
      [
        "sign-in link sent by the agent",
        {
          ...ready,
          status: "warning",
          auth: {
            status: "unauthenticated",
            action: { elicitationId: "e1", url: "https://example.com/login", message: "Log in" },
          },
        },
      ],
      ["sign-in not known", { ...ready, status: "warning", auth: { status: "unknown" } }],
      [
        "still checking whether it is installed",
        { ...ready, installed: false, status: "warning", auth: { status: "unknown" } },
      ],
    ];
    for (const [name, provider] of cases) {
      expect.soft(providerSetupStep(provider, cli), name).toBeNull();
    }
  });

  it("makes ChatGPT sign-in the one step for Bottega's own Codex", () => {
    const codex = { ...ready, driver: ProviderDriverKind.make("codex") };
    const managed = { managedCodex: true };
    expect(
      providerSetupStep({ ...codex, installed: false, auth: { status: "unknown" } }, managed),
    ).toBe("signIn");
    expect(providerSetupStep(codex, managed)).toBeNull();
  });
});

it("knows the official installer only for the CLIs Bottega can install", () => {
  expect(providerInstallCommand("claudeAgent", "darwin")).toContain("claude.ai/install.sh");
  expect(providerInstallCommand("codex", "windows")).toContain("install.ps1");
  expect(providerInstallCommand("opencode", "linux")).toBeNull();
});
