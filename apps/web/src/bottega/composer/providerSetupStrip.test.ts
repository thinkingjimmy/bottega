/**
 * [INPUT]: canUseInPlaceProviderSetup and resolveChatProviderBannerStatus from providerSetupStrip.tsx.
 * [OUTPUT]: Unit tests for Chat Option A composer strip setup eligibility and provider selection.
 * [POS]: Covers apps/web/src/bottega/composer/providerSetupStrip.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { canUseInPlaceProviderSetup, resolveChatProviderBannerStatus } from "./providerSetupStrip";

function makeProvider(patch: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("claude"),
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude Code",
    enabled: true,
    installed: true,
    version: "1.0.31",
    status: "warning",
    auth: { status: "unauthenticated" },
    checkedAt: "2026-12-08T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    setup: { canInstall: true, canAuthenticate: true },
    ...patch,
  };
}

describe("canUseInPlaceProviderSetup", () => {
  it("returns install for a missing provider when the server can install it and the user can manage providers", () => {
    expect(
      canUseInPlaceProviderSetup(
        makeProvider({ installed: false, status: "error", auth: { status: "unknown" } }),
        true,
      ),
    ).toBe("install");
  });

  it("returns signIn for an installed signed-out provider when the server can authenticate it", () => {
    expect(canUseInPlaceProviderSetup(makeProvider(), true)).toBe("signIn");
    expect(
      canUseInPlaceProviderSetup(
        makeProvider({
          instanceId: ProviderInstanceId.make("antigravity"),
          driver: ProviderDriverKind.make("antigravity"),
          installed: true,
          status: "warning",
          auth: { status: "unknown", type: "oauth-personal" },
          setup: { canInstall: true, canAuthenticate: true },
        }),
        true,
      ),
    ).toBe("signIn");
    expect(
      canUseInPlaceProviderSetup(
        makeProvider({
          instanceId: ProviderInstanceId.make("antigravity"),
          driver: ProviderDriverKind.make("antigravity"),
          installed: true,
          status: "warning",
          auth: { status: "unknown", type: "gemini-api-key" },
          setup: { canInstall: true, canAuthenticate: true },
        }),
        true,
      ),
    ).toBeNull();
  });

  it("returns null when read-only, disabled, ready, older server without setup, or incompatible version", () => {
    expect(canUseInPlaceProviderSetup(makeProvider(), false)).toBeNull();
    expect(canUseInPlaceProviderSetup(makeProvider({ status: "disabled" }), true)).toBeNull();
    expect(
      canUseInPlaceProviderSetup(
        makeProvider({ status: "ready", auth: { status: "authenticated" } }),
        true,
      ),
    ).toBeNull();
    expect(canUseInPlaceProviderSetup(makeProvider({ setup: undefined }), true)).toBeNull();
    expect(
      canUseInPlaceProviderSetup(
        makeProvider({
          status: "error",
          auth: { status: "authenticated" },
          compatibilityAdvisory: {
            status: "broken",
            message: "Upgrade required",
            recommendedVersion: "2.0.0",
            recommendedRange: null,
          },
        }),
        true,
      ),
    ).toBeNull();
  });
});

describe("resolveChatProviderBannerStatus", () => {
  it("falls back to an unavailable or enabled guided provider when activeProviderStatus is null", () => {
    const signedOut = makeProvider({
      instanceId: ProviderInstanceId.make("codex_2"),
      driver: ProviderDriverKind.make("codex"),
      status: "error",
      auth: { status: "unauthenticated" },
    });
    const disabledDefault = makeProvider({
      instanceId: ProviderInstanceId.make("codex"),
      driver: ProviderDriverKind.make("codex"),
      enabled: false,
      status: "disabled",
    });
    const entry = {
      instanceId: signedOut.instanceId,
      driverKind: signedOut.driver,
      displayName: "Codex",
      enabled: true,
      installed: true,
      isAvailable: false,
      status: signedOut.status,
      models: [],
      snapshot: signedOut,
    };
    const disabledEntry = {
      instanceId: disabledDefault.instanceId,
      driverKind: disabledDefault.driver,
      displayName: "Codex",
      enabled: false,
      installed: true,
      isAvailable: false,
      status: disabledDefault.status,
      models: [],
      snapshot: disabledDefault,
    };

    expect(
      resolveChatProviderBannerStatus({
        activeProviderStatus: null,
        unavailableProviderInstanceId: signedOut.instanceId,
        lockedProvider: "codex",
        entries: [entry],
        canManageProviders: true,
      }),
    ).toBe(signedOut);

    expect(
      resolveChatProviderBannerStatus({
        activeProviderStatus: null,
        unavailableProviderInstanceId: disabledDefault.instanceId,
        lockedProvider: null,
        entries: [disabledEntry, entry],
        canManageProviders: true,
      }),
    ).toBe(signedOut);

    expect(
      resolveChatProviderBannerStatus({
        activeProviderStatus: null,
        unavailableProviderInstanceId: undefined,
        lockedProvider: null,
        entries: [disabledEntry],
        canManageProviders: true,
      }),
    ).toBeNull();
  });
});
