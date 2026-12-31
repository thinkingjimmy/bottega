/**
 * [INPUT]: resolveProviderSetupGate with provider snapshots and gate flags.
 * [OUTPUT]: Unit tests for provider setup gate branch selection, covering GitHub Copilot fallbacks and guided sign-in.
 * [POS]: Covers apps/web/src/bottega/settings/providerSetupGate.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { describe, expect, it } from "vite-plus/test";

import { resolveProviderSetupGate } from "./providerSetupGate.logic";

const copilot: ServerProvider = {
  instanceId: ProviderInstanceId.make("githubCopilot"),
  driver: ProviderDriverKind.make("githubCopilot"),
  displayName: "GitHub Copilot",
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-01T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
  setup: { canInstall: false, canAuthenticate: true },
};

function gateView(
  provider: ServerProvider,
  options?: { readonly hasSignInKey?: boolean; readonly managedCodex?: boolean },
) {
  return resolveProviderSetupGate({
    showAll: false,
    readOnly: false,
    enabled: true,
    provider,
    binaryPath: undefined,
    antigravityAuthMethod: "oauth-personal",
    managedCodex: options?.managedCodex ?? false,
    hasSignInKey: options?.hasSignInKey,
  });
}

describe("resolveProviderSetupGate", () => {
  it("shows full settings for GitHub Copilot when it cannot run the setup step, and guides sign-in otherwise", () => {
    // Missing executable: Copilot has no installer, so keep the full editor (binary path, env, toggle).
    expect(
      gateView({
        ...copilot,
        installed: false,
        version: null,
        status: "error",
        auth: { status: "unknown" },
      }),
    ).toEqual({ kind: "children" });

    // Rejected instance token: cannot authenticate via browser, so keep the full editor for Environment variables.
    expect(
      gateView({
        ...copilot,
        installed: true,
        status: "error",
        auth: { status: "unauthenticated" },
        setup: { canInstall: false, canAuthenticate: false },
      }),
    ).toEqual({ kind: "children" });

    // Installed and signed out without an own token: guide browser sign-in inline.
    expect(
      gateView({
        ...copilot,
        installed: true,
        status: "error",
        auth: { status: "unauthenticated" },
      }),
    ).toEqual({ kind: "guided" });
  });

  it("keeps full settings reachable while signed out for providers that support a sign-in API key", () => {
    expect(
      gateView(
        {
          ...copilot,
          instanceId: ProviderInstanceId.make("cursor"),
          driver: ProviderDriverKind.make("cursor"),
          displayName: "Grok Build",
          installed: true,
          status: "error",
          auth: { status: "unauthenticated" },
          setup: { canInstall: false, canAuthenticate: false },
        },
        { hasSignInKey: true },
      ),
    ).toEqual({ kind: "children" });
  });

  it("bypasses the ChatGPT-only gate for legacy signed-out managed Codex while codex-chatgpt-managed is hidden", () => {
    expect(
      gateView(
        {
          ...copilot,
          instanceId: ProviderInstanceId.make("codex"),
          driver: ProviderDriverKind.make("codex"),
          displayName: "Codex",
          installed: false,
          status: "error",
          auth: { status: "unauthenticated" },
          setup: { canInstall: true, canAuthenticate: true },
        },
        { managedCodex: true },
      ),
    ).toEqual({ kind: isHidden("codex-chatgpt-managed") ? "children" : "managedCodex" });
  });
});
