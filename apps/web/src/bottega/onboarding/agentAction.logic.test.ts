/**
 * [INPUT]: agentAction.logic's resolveAgentAction.
 * [OUTPUT]: Unit tests for the button each agent row shows and what it opens.
 * [POS]: apps/web/src/bottega/onboarding tests.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveAgentAction } from "./agentAction.logic";

function provider(driver: string, overrides: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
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

const notInstalled = { installed: false, status: "error", auth: { status: "unknown" } } as const;
const signedOut = { status: "error", auth: { status: "unauthenticated" } } as const;
const broken = {
  compatibilityAdvisory: {
    status: "broken",
    message: "0.3.1 is too old.",
    recommendedVersion: null,
    recommendedRange: null,
  },
} as const satisfies Partial<ServerProvider>;

describe("resolveAgentAction", () => {
  it("shows no button for a ready agent", () => {
    expect(resolveAgentAction(provider("claudeAgent"), undefined)).toBeNull();
  });

  it("installs and signs in to Claude Code from a terminal", () => {
    expect(resolveAgentAction(provider("claudeAgent", notInstalled), undefined)).toEqual({
      label: "install",
      tone: "none",
      opens: "terminal",
      command: "install",
    });
    expect(resolveAgentAction(provider("claudeAgent", signedOut), undefined)).toEqual({
      label: "signIn",
      tone: "warn",
      opens: "terminal",
      command: "login",
    });
  });

  it("updates a broken version by installing again, instead of signing in", () => {
    expect(resolveAgentAction(provider("claudeAgent", broken), undefined)).toEqual({
      label: "update",
      tone: "warn",
      opens: "terminal",
      command: "install",
    });
    expect(resolveAgentAction(provider("opencode", broken), undefined)).toMatchObject({
      label: "update",
      opens: "manual",
    });
  });

  it("installs again a Claude Code CLI that cannot start", () => {
    const cantStart = { status: "error", auth: { status: "unknown" } } as const;
    expect(resolveAgentAction(provider("claudeAgent", cantStart), undefined)).toEqual({
      label: "fix",
      tone: "err",
      opens: "terminal",
      command: "install",
    });
    expect(resolveAgentAction(provider("pi", cantStart), undefined)).toMatchObject({
      label: "fix",
      tone: "err",
      opens: "manual",
    });
  });

  it("opens Codex's own setup card, and explains agents Bottega cannot install", () => {
    expect(resolveAgentAction(provider("codex", notInstalled), undefined)).toMatchObject({
      label: "setUp",
      opens: "setup",
    });
    expect(resolveAgentAction(provider("kiro", notInstalled), undefined)).toEqual({
      label: "install",
      tone: "none",
      opens: "manual",
    });
  });

  it("turns on an agent this computer has off", () => {
    const settings: Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides"> = {
      providerInstances: {
        [ProviderInstanceId.make("cursor")]: {
          driver: ProviderDriverKind.make("cursor"),
          enabled: false,
        },
      },
      projectSettingsOverrides: {},
    };
    expect(resolveAgentAction(provider("cursor"), settings)).toEqual({
      label: "turnOn",
      tone: "none",
      opens: "turnOn",
    });
  });
});
