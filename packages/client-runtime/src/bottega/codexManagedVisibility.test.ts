/**
 * [INPUT]: codexManagedVisibility helpers and synthetic ProviderAuthMethod / ServerProvider fixtures.
 * [OUTPUT]: Unit tests for managed ChatGPT Codex method filtering, Settings CLI recovery, account picker gating, and mobile account policy.
 * [POS]: Covers packages/client-runtime/src/bottega/codexManagedVisibility.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ProviderAuthMethod } from "@t3tools/contracts/providerSetup";
import { describe, expect, it } from "vite-plus/test";

import { signInChoices } from "../chatGptAccounts.ts";
import {
  filterManagedChatGptMethods,
  resolveChatGptAccountPickerPolicy,
  resolveCodexSettingsPolicy,
  resolveMobileManagedCodexAccountPolicy,
} from "./codexManagedVisibility.ts";

const method = (id: string, name = id): ProviderAuthMethod => ({
  id,
  name,
  description: null,
  type: "agent",
});

const managedWithoutProfiles = [
  method("chatgpt", "Sign in with ChatGPT"),
  method("chatgpt-change-account", "Use a different ChatGPT account"),
];
const managedWithOneProfile = [
  ...managedWithoutProfiles,
  method("chatgpt-profile:work", "work@example.com"),
];
const managedWithTwoProfiles = [
  ...managedWithOneProfile,
  method("chatgpt-profile:personal", "personal@example.com"),
];
const cliMethods = [method("chatgpt", "ChatGPT account"), method("apiKey", "API key")];

describe("codexManagedVisibility", () => {
  it("gates new managed ChatGPT registrations while preserving saved profiles and Codex CLI ChatGPT login", () => {
    expect(filterManagedChatGptMethods(managedWithoutProfiles, true)).toEqual([]);
    expect(filterManagedChatGptMethods(managedWithOneProfile, true).map((m) => m.id)).toEqual([
      "chatgpt-profile:work",
    ]);
    // Codex CLI login advertises `chatgpt` + `apiKey` (never `chatgpt-change-account`) and stays intact.
    expect(filterManagedChatGptMethods(cliMethods, true)).toEqual(cliMethods);
    expect(signInChoices(cliMethods)).toEqual(cliMethods);
    expect(signInChoices(managedWithoutProfiles)).toEqual([]);
    expect(signInChoices(managedWithOneProfile).map((m) => m.id)).toEqual(["chatgpt-profile:work"]);
  });

  it("omits Use a different account in ChatGptAccountPicker while hidden", () => {
    const hidden = resolveChatGptAccountPickerPolicy(managedWithOneProfile, true);
    expect(hidden.allowDifferentAccount).toBe(false);
    expect(hidden.useManagedActionLabel).toBe(true);
    expect(hidden.selectMethodId("chatgpt-change-account")).toBe("chatgpt-profile:work");

    const hiddenEmpty = resolveChatGptAccountPickerPolicy(managedWithoutProfiles, true);
    expect(hiddenEmpty.selectMethodId("chatgpt-change-account")).toBeNull();

    const visible = resolveChatGptAccountPickerPolicy(managedWithOneProfile, false);
    expect(visible.allowDifferentAccount).toBe(true);
    expect(visible.selectMethodId("chatgpt-change-account")).toBe("chatgpt-change-account");
  });

  it("keeps Settings CLI recovery available for signed-in, signed-out, and query-error legacy accounts", () => {
    const base = {
      activeProfileId: "work",
      enabled: true,
      allowExistingCli: true,
      authActive: false,
      installActive: false,
      queryFailed: false,
      hidden: true,
    };

    const signedInOne = resolveCodexSettingsPolicy({
      ...base,
      methods: managedWithOneProfile,
      authenticated: true,
    });
    expect(signedInOne.showUseExistingCli).toBe(true);
    expect(signedInOne.showSwitchAccount).toBe(false);

    const signedInTwo = resolveCodexSettingsPolicy({
      ...base,
      methods: managedWithTwoProfiles,
      authenticated: true,
    });
    expect(signedInTwo.showSwitchAccount).toBe(true);
    expect(signedInTwo.resolveAuthMethod("chatgpt-change-account")).toBeNull();
    expect(signedInTwo.resolveAuthMethod("chatgpt-profile:personal")).toBe(
      "chatgpt-profile:personal",
    );

    const failedQuery = resolveCodexSettingsPolicy({
      ...base,
      methods: undefined,
      authenticated: false,
      queryFailed: true,
    });
    expect(failedQuery.showUseExistingCli).toBe(true);

    const activeAuth = resolveCodexSettingsPolicy({
      ...base,
      methods: managedWithOneProfile,
      authenticated: false,
      authActive: true,
    });
    expect(activeAuth.showUseExistingCli).toBe(false);
  });

  it("gates mobile new managed registrations while keeping saved-profile recovery and Codex CLI intact", () => {
    const managedProvider = {
      driver: ProviderDriverKind.make("codex"),
      auth: { status: "unauthenticated" as const, subscriptionSharing: true, profileId: "work" },
    };
    const cliProvider = {
      driver: ProviderDriverKind.make("codex"),
      auth: { status: "unauthenticated" as const },
    };

    const noSaved = resolveMobileManagedCodexAccountPolicy({
      provider: managedProvider,
      methods: [],
      signedIn: false,
      hidden: true,
    });
    expect(noSaved.allowSignIn).toBe(false);
    expect(noSaved.allowManagedInstall).toBe(false);
    expect(noSaved.canStartMethod(undefined)).toBe(false);
    expect(noSaved.canStartMethod("chatgpt")).toBe(false);

    const oneSavedSignedOut = resolveMobileManagedCodexAccountPolicy({
      provider: managedProvider,
      methods: [method("chatgpt-profile:work")],
      signedIn: false,
      hidden: true,
    });
    expect(oneSavedSignedOut.allowSignIn).toBe(true);
    expect(oneSavedSignedOut.defaultSignInMethodId).toBe("chatgpt-profile:work");
    expect(oneSavedSignedOut.canStartMethod("chatgpt-profile:work")).toBe(true);
    expect(oneSavedSignedOut.canStartMethod("chatgpt-change-account")).toBe(false);

    const oneSavedSignedIn = resolveMobileManagedCodexAccountPolicy({
      provider: managedProvider,
      methods: [method("chatgpt-profile:work")],
      signedIn: true,
      hidden: true,
    });
    expect(oneSavedSignedIn.allowSwitchAccount).toBe(false);

    // Even when a signed-out Codex snapshot lacks `subscriptionSharing`, raw managed methods still block new registration.
    const managedByRawMethods = resolveMobileManagedCodexAccountPolicy({
      provider: cliProvider,
      methods: managedWithoutProfiles,
      signedIn: false,
      hidden: true,
    });
    expect(managedByRawMethods.allowSignIn).toBe(false);
    expect(managedByRawMethods.allowManagedInstall).toBe(false);
    expect(managedByRawMethods.canStartMethod(undefined)).toBe(false);

    const cli = resolveMobileManagedCodexAccountPolicy({
      provider: cliProvider,
      methods: cliMethods,
      signedIn: false,
      hidden: true,
    });
    expect(cli.allowSignIn).toBe(true);
    expect(cli.allowSwitchAccount).toBe(true);
    expect(cli.canStartMethod("chatgpt")).toBe(true);
  });
});
