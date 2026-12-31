/**
 * [INPUT]: BOTTEGA_HIDDEN_FEATURES ("codex-chatgpt-managed"), ProviderAuthMethod lists, ServerProvider snapshots, and Codex setup state.
 * [OUTPUT]: Shared visibility and recovery policy helpers for managed ChatGPT Codex across web, desktop, and mobile.
 * [POS]: Central Bottega gate module so inherited provider setup/account components delegate decisions with one call.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProviderAuthMethod } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";

const CHATGPT_METHOD = "chatgpt";
const OTHER_CHATGPT_ACCOUNT_METHOD = "chatgpt-change-account";
const CHATGPT_PROFILE_PREFIX = "chatgpt-profile:";

const savedProfilesOf = (
  methods: ReadonlyArray<ProviderAuthMethod> | undefined,
): ReadonlyArray<ProviderAuthMethod> =>
  (methods ?? []).filter(({ id }) => id.startsWith(CHATGPT_PROFILE_PREFIX));

/**
 * CodexChatGptAuth always advertises `chatgpt-change-account`, whereas CodexCliAuth only advertises
 * `chatgpt` and `apiKey`. This distinguishes managed ChatGPT registration methods from Codex CLI login.
 */
const hasManagedChatGptRegistrationMethods = (
  methods: ReadonlyArray<ProviderAuthMethod>,
): boolean => methods.some(({ id }) => id === OTHER_CHATGPT_ACCOUNT_METHOD);

const isManagedCodexSnapshot = (provider: Pick<ServerProvider, "driver" | "auth">): boolean =>
  provider.driver === "codex" && provider.auth.subscriptionSharing === true;

const hasAlternativeSavedProfile = (
  profiles: ReadonlyArray<ProviderAuthMethod>,
  activeProfileId: string | undefined,
): boolean => {
  if (profiles.length === 0) return false;
  if (!activeProfileId) return profiles.length > 1;
  const activeMethodId = `${CHATGPT_PROFILE_PREFIX}${activeProfileId}`;
  return profiles.some(({ id }) => id !== activeMethodId);
};

/**
 * Filters out new managed ChatGPT registration methods (`chatgpt` and `chatgpt-change-account`)
 * while preserving saved-profile recovery (`chatgpt-profile:*`) and Codex CLI's own ChatGPT login.
 */
export function filterManagedChatGptMethods(
  methods: ReadonlyArray<ProviderAuthMethod>,
  hidden = isHidden("codex-chatgpt-managed"),
): ReadonlyArray<ProviderAuthMethod> {
  if (!hidden || !hasManagedChatGptRegistrationMethods(methods)) return methods;
  return methods.filter(({ id }) => id !== CHATGPT_METHOD && id !== OTHER_CHATGPT_ACCOUNT_METHOD);
}

/** Visibility policy for web's ChatGptAccountPicker dialog on legacy managed Codex instances. */
export function resolveChatGptAccountPickerPolicy(
  methods: ReadonlyArray<ProviderAuthMethod>,
  hidden = isHidden("codex-chatgpt-managed"),
) {
  const profiles = savedProfilesOf(methods);
  return {
    profiles,
    allowDifferentAccount: !hidden,
    useManagedActionLabel: hidden,
    selectMethodId: (selection: string | null): string | null => {
      if (!hidden && selection === OTHER_CHATGPT_ACCOUNT_METHOD) return selection;
      return (
        profiles.find((profile) => profile.id === selection)?.id ??
        profiles[0]?.id ??
        (hidden ? null : OTHER_CHATGPT_ACCOUNT_METHOD)
      );
    },
  };
}

/** Visibility and CLI recovery policy for web's CodexSetupSection in Settings. */
export function resolveCodexSettingsPolicy(input: {
  readonly methods: ReadonlyArray<ProviderAuthMethod> | undefined;
  readonly activeProfileId: string | undefined;
  readonly authenticated: boolean;
  readonly enabled: boolean;
  readonly allowExistingCli: boolean;
  readonly authActive: boolean;
  readonly installActive: boolean;
  readonly queryFailed: boolean;
  readonly hidden?: boolean;
}) {
  const hidden = input.hidden ?? isHidden("codex-chatgpt-managed");
  const profiles = savedProfilesOf(input.methods);
  const hasSavedAccount = profiles.length > 0;
  const showChatGptButton = !hidden || hasSavedAccount;
  const showUseExistingCli =
    input.allowExistingCli &&
    !input.authActive &&
    !input.installActive &&
    (hidden || (!input.queryFailed && !input.authenticated));
  const useExistingCliVariant: "outline" | "ghost" =
    hidden && !hasSavedAccount && !input.authenticated && !input.queryFailed ? "outline" : "ghost";

  return {
    hidden,
    hasSavedAccount,
    useExistingCliDescription: hidden && !hasSavedAccount,
    showChatGptButton,
    showSwitchAccount:
      input.enabled && (!hidden || hasAlternativeSavedProfile(profiles, input.activeProfileId)),
    showUseExistingCli,
    useExistingCliVariant,
    resolveAuthMethod: (methodId: string): string | null => {
      if (hidden) {
        return profiles.some((profile) => profile.id === methodId) ? methodId : null;
      }
      return input.methods?.some((method) => method.id === methodId)
        ? methodId
        : OTHER_CHATGPT_ACCOUNT_METHOD;
    },
  };
}

/** Visibility policy for mobile's ProviderAccount screen on legacy managed Codex instances. */
export function resolveMobileManagedCodexAccountPolicy(input: {
  readonly provider: Pick<ServerProvider, "driver" | "auth">;
  /** Raw provider auth methods before signInChoices filtering so managed detection works even without subscriptionSharing. */
  readonly methods: ReadonlyArray<ProviderAuthMethod>;
  readonly signedIn: boolean;
  readonly hidden?: boolean;
}) {
  const hidden = input.hidden ?? isHidden("codex-chatgpt-managed");
  const isManaged =
    isManagedCodexSnapshot(input.provider) ||
    (input.provider.driver === "codex" && hasManagedChatGptRegistrationMethods(input.methods));
  if (!hidden || !isManaged) {
    return {
      allowSignIn: true,
      allowSwitchAccount: true,
      allowManagedInstall: true,
      defaultSignInMethodId: undefined as string | undefined,
      canStartMethod: (_methodId: string | undefined) => true,
    };
  }
  const saved = savedProfilesOf(input.methods);
  return {
    allowSignIn: saved.length > 0,
    allowSwitchAccount: input.signedIn
      ? hasAlternativeSavedProfile(saved, input.provider.auth.profileId)
      : saved.length > 0,
    allowManagedInstall: saved.length > 0,
    defaultSignInMethodId: saved.length === 1 ? saved[0]!.id : undefined,
    canStartMethod: (methodId: string | undefined) =>
      methodId !== undefined && saved.some((profile) => profile.id === methodId),
  };
}
