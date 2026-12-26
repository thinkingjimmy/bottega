/**
 * [INPUT]: guidedSetup.logic state machine helpers and ProviderInstallState / ProviderAuthState fixtures.
 * [OUTPUT]: Unit tests for install ownership, guided phases, sign-in view resolution, host formatting, and Codex 403 detection.
 * [POS]: Unit test suite beside apps/web/src/bottega/onboarding/guidedSetup.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthState, ProviderInstallState } from "@t3tools/contracts/providerSetup";
import { describe, expect, it } from "vite-plus/test";

import {
  isAuthRunning,
  isDeviceCodeDisabledMessage,
  isInstallRunning,
  ownInstallState,
  resolveGuidedPhase,
  resolveSignInView,
  signInHost,
} from "./guidedSetup.logic";

const CLAUDE = ProviderDriverKind.make("claudeAgent");
const CODEX = ProviderDriverKind.make("codex");
const ANTIGRAVITY = ProviderDriverKind.make("antigravity");
const COPILOT = ProviderDriverKind.make("githubCopilot");

function installState(overrides: Partial<ProviderInstallState> = {}): ProviderInstallState {
  return {
    driver: CLAUDE,
    operationId: "op-1",
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: null,
    version: null,
    installedVersion: null,
    canRemove: false,
    message: null,
    ...overrides,
  };
}

function authState(overrides: Partial<ProviderAuthState> = {}): ProviderAuthState {
  return {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    phase: "idle",
    flowId: "flow-1",
    authorizationUrl: null,
    expiresAt: null,
    message: null,
    ...overrides,
  };
}

describe("isInstallRunning & isAuthRunning", () => {
  it("distinguishes active install and auth phases from idle and terminal ones", () => {
    expect(isInstallRunning(null)).toBe(false);
    expect(isInstallRunning(installState({ phase: "idle" }))).toBe(false);
    expect(isInstallRunning(installState({ phase: "downloading" }))).toBe(true);
    expect(isInstallRunning(installState({ phase: "extracting" }))).toBe(true);
    expect(isInstallRunning(installState({ phase: "verifying" }))).toBe(true);
    expect(isInstallRunning(installState({ phase: "succeeded" }))).toBe(false);
    expect(isInstallRunning(installState({ phase: "failed" }))).toBe(false);
    expect(isInstallRunning(installState({ phase: "cancelled" }))).toBe(false);

    expect(isAuthRunning(null)).toBe(false);
    expect(isAuthRunning(authState({ phase: "starting" }))).toBe(true);
    expect(isAuthRunning(authState({ phase: "waiting" }))).toBe(true);
    expect(isAuthRunning(authState({ phase: "verifying" }))).toBe(true);
    expect(isAuthRunning(authState({ phase: "succeeded" }))).toBe(false);
    expect(isAuthRunning(authState({ phase: "failed" }))).toBe(false);
    expect(isAuthRunning(authState({ phase: "cancelled" }))).toBe(false);
  });
});

describe("ownInstallState", () => {
  it("ignores stale stream states from an earlier operation until the started operation arrives", () => {
    const started = installState({ operationId: "op-2", phase: "verifying" });
    const staleFailed = installState({ operationId: "op-1", phase: "failed", message: "Old" });
    const liveProgress = installState({ operationId: "op-2", phase: "downloading" });

    expect(ownInstallState(started, staleFailed)).toBe(started);
    expect(ownInstallState(started, liveProgress)).toBe(liveProgress);
    expect(ownInstallState(null, staleFailed)).toBe(staleFailed);
  });
});

describe("signInHost & isDeviceCodeDisabledMessage", () => {
  it("extracts hostnames without www and returns null for invalid URLs", () => {
    expect(signInHost("https://www.claude.ai/oauth/authorize")).toBe("claude.ai");
    expect(signInHost("https://auth.openai.com/codex/device")).toBe("auth.openai.com");
    expect(signInHost("not-a-url")).toBeNull();
    expect(signInHost(null)).toBeNull();
  });

  it("recognizes Codex device-code disabled and 403/404 messages", () => {
    expect(
      isDeviceCodeDisabledMessage(
        "ChatGPT refused device code sign-in. Turn on device code sign-in for Codex in ChatGPT security settings, or use an API key.",
      ),
    ).toBe(true);
    expect(
      isDeviceCodeDisabledMessage("failed: device code login is not enabled for this server"),
    ).toBe(true);
    expect(
      isDeviceCodeDisabledMessage("device code request failed with status 403 Forbidden"),
    ).toBe(true);
    expect(isDeviceCodeDisabledMessage("Codex could not finish ChatGPT sign-in.")).toBe(false);
    expect(isDeviceCodeDisabledMessage(null)).toBe(false);
  });
});

describe("resolveGuidedPhase", () => {
  it("walks installReady -> installing -> installError -> signIn -> verifying", () => {
    expect(
      resolveGuidedPhase({
        provider: { installed: false },
        install: null,
        installError: null,
        auth: null,
      }),
    ).toBe("installReady");

    expect(
      resolveGuidedPhase({
        provider: { installed: false },
        install: installState({ phase: "downloading" }),
        installError: null,
        auth: null,
      }),
    ).toBe("installing");

    // Holds installing while waiting for the post-install provider refresh to report installed=true.
    expect(
      resolveGuidedPhase({
        provider: { installed: false },
        install: installState({ phase: "succeeded" }),
        installError: null,
        auth: null,
        awaitingPostInstallRefresh: true,
      }),
    ).toBe("installing");

    expect(
      resolveGuidedPhase({
        provider: { installed: false },
        install: installState({ phase: "failed", message: "Exit code 7" }),
        installError: null,
        auth: null,
      }),
    ).toBe("installError");

    expect(
      resolveGuidedPhase({
        provider: { installed: false },
        install: installState({ phase: "cancelled" }),
        installError: null,
        auth: null,
      }),
    ).toBe("installReady");

    expect(
      resolveGuidedPhase({
        provider: { installed: true },
        install: null,
        installError: null,
        auth: authState({ phase: "waiting" }),
      }),
    ).toBe("signIn");

    expect(
      resolveGuidedPhase({
        provider: { installed: true },
        install: null,
        installError: null,
        auth: authState({ phase: "verifying" }),
      }),
    ).toBe("verifying");

    // Holds verifying while a fresh auth succeeded and waits for provider readiness.
    expect(
      resolveGuidedPhase({
        provider: { installed: true },
        install: null,
        installError: null,
        auth: authState({ phase: "succeeded" }),
        awaitingPostAuthRefresh: true,
      }),
    ).toBe("verifying");

    // A stale succeeded state from an earlier flow does not trap a new sign-in.
    expect(
      resolveGuidedPhase({
        provider: { installed: true },
        install: null,
        installError: null,
        auth: authState({ phase: "succeeded" }),
      }),
    ).toBe("signIn");
  });
});

describe("resolveSignInView", () => {
  it("routes local vs remote Claude browser interactions to localWaiting vs pasteCode", () => {
    expect(
      resolveSignInView({
        driver: CLAUDE,
        auth: authState({
          phase: "waiting",
          interaction: {
            type: "browser",
            id: "flow-1",
            url: "https://claude.com/cai/oauth/authorize",
            requiresConsent: false,
            acceptsCallback: false,
          },
        }),
      }),
    ).toEqual({
      kind: "localWaiting",
      url: "https://claude.com/cai/oauth/authorize",
      host: "claude.com",
      requiresConsent: false,
      acceptsCallbackUrl: false,
    });

    expect(
      resolveSignInView({
        driver: CLAUDE,
        auth: authState({
          phase: "waiting",
          interaction: {
            type: "browser",
            id: "flow-1",
            url: "https://claude.ai/oauth/authorize",
            requiresConsent: false,
            acceptsCallback: true,
          },
        }),
      }),
    ).toEqual({
      kind: "pasteCode",
      url: "https://claude.ai/oauth/authorize",
      host: "claude.ai",
      secret: true,
      via: { type: "complete" },
    });
  });

  it("routes Antigravity loopback and code-login interactions appropriately", () => {
    expect(
      resolveSignInView({
        driver: ANTIGRAVITY,
        auth: authState({
          phase: "waiting",
          interaction: {
            type: "browser",
            id: "flow-1",
            url: "https://accounts.google.com/o/oauth2/v2/auth",
            requiresConsent: false,
            acceptsCallback: true,
          },
        }),
      }),
    ).toEqual({
      kind: "localWaiting",
      url: "https://accounts.google.com/o/oauth2/v2/auth",
      host: "accounts.google.com",
      requiresConsent: false,
      acceptsCallbackUrl: true,
    });

    expect(
      resolveSignInView({
        driver: ANTIGRAVITY,
        auth: authState({
          phase: "waiting",
          authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
          interaction: {
            type: "credentials",
            id: "flow-1",
            fields: [{ name: "code", label: "Code from the Antigravity page", secret: false }],
          },
        }),
      }),
    ).toEqual({
      kind: "pasteCode",
      url: "https://accounts.google.com/o/oauth2/v2/auth",
      host: "accounts.google.com",
      secret: false,
      via: {
        type: "respond",
        interactionId: "flow-1",
        fieldName: "code",
        fieldLabel: "Code from the Antigravity page",
      },
    });
  });

  it("routes Codex device code, 403 disabled recovery, and API key credentials", () => {
    expect(
      resolveSignInView({
        driver: CODEX,
        auth: authState({
          phase: "waiting",
          interaction: {
            type: "deviceCode",
            id: "deviceCode",
            url: "https://auth.openai.com/codex/device",
            userCode: "WDJB-MJHT",
          },
        }),
      }),
    ).toEqual({
      kind: "deviceCode",
      url: "https://auth.openai.com/codex/device",
      host: "auth.openai.com",
      userCode: "WDJB-MJHT",
    });

    expect(
      resolveSignInView({
        driver: CODEX,
        auth: authState({
          phase: "failed",
          message:
            "ChatGPT refused device code sign-in. Turn on device code sign-in for Codex in ChatGPT security settings, or use an API key.",
        }),
      }),
    ).toEqual({
      kind: "deviceBlocked",
      message:
        "ChatGPT refused device code sign-in. Turn on device code sign-in for Codex in ChatGPT security settings, or use an API key.",
    });

    expect(
      resolveSignInView({
        driver: CODEX,
        auth: authState({
          phase: "waiting",
          interaction: {
            type: "credentials",
            id: "apiKey",
            fields: [{ name: "apiKey", label: "OpenAI API key", secret: true }],
          },
        }),
      }),
    ).toEqual({
      kind: "credentials",
      interactionId: "apiKey",
      fields: [{ name: "apiKey", label: "OpenAI API key", secret: true }],
    });
  });

  it("routes plaintext storage consent interactions", () => {
    expect(
      resolveSignInView({
        driver: COPILOT,
        auth: authState({
          instanceId: ProviderInstanceId.make("githubCopilot"),
          phase: "waiting",
          interaction: {
            type: "plaintextStorage",
            id: "plaintextStorage",
          },
        }),
      }),
    ).toEqual({
      kind: "plaintextStorage",
    });
  });
});
