/**
 * [INPUT]: Environment/instance identifiers, ProviderInstanceConfig, live ServerProvider, managed policy, bottegaFeatures, and the queued provider instance update callback.
 * [OUTPUT]: useProviderSetupOrchestration — encapsulates Bottega's Settings provider setup layout flags, managed-policy lock checks, built-in Codex switching, and Antigravity Gemini API key switching.
 * [POS]: apps/web/src/bottega/settings hook consumed by inherited ProviderSettingsPanel via a single call so upstream Settings code stays thin.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  readCodexSetupMode,
  withCodexSetupMode,
} from "@t3tools/client-runtime/provider-instance-settings";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ProviderDriverKind,
  ProviderInstanceConfig,
} from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT } from "gt-react";
import { useState } from "react";

import { isManagedCodexProvider } from "../../components/settings/CodexSetupSection.logic";
import { useManagedPolicy } from "../../state/managedPolicy";

export function useProviderSetupOrchestration({
  environmentId,
  instance,
  driver,
  liveProvider,
  readOnly,
  onUpdate,
}: {
  readonly environmentId: EnvironmentId;
  readonly instance: ProviderInstanceConfig;
  readonly driver: ProviderDriverKind;
  readonly liveProvider: ServerProvider | undefined;
  readonly readOnly: boolean;
  readonly onUpdate: (next: ProviderInstanceConfig) => Promise<boolean>;
}) {
  const gt = useGT();
  const codexSetupMode = driver === "codex" ? readCodexSetupMode(instance.config) : null;
  const [startChatGptSignIn, setStartChatGptSignIn] = useState(false);

  const managedPolicy = useManagedPolicy(environmentId);
  const lockedFields = managedPolicy?.limits?.providers?.lockedInstanceFields?.[driver];
  const codexSetupModeLocked =
    driver === "codex" && (lockedFields?.includes("config.setupMode") ?? false);
  const antigravityAuthMethodLocked =
    driver === "antigravity" && (lockedFields?.includes("config.authMethod") ?? false);

  const allowManagedCodex = !isHidden("codex-chatgpt-managed") && !codexSetupModeLocked;

  const switchToBuiltInCodex = async (): Promise<string | null> => {
    const saved = await onUpdate(withCodexSetupMode(instance, "managed"));
    if (!saved) return gt`Could not save Codex setup.`;
    setStartChatGptSignIn(true);
    return null;
  };

  const switchAntigravityToGeminiApiKey = () => {
    void onUpdate({
      ...instance,
      config: {
        ...(instance.config !== null && typeof instance.config === "object" ? instance.config : {}),
        authMethod: "gemini-api-key",
      },
    });
  };

  return {
    codexSetupMode,
    startChatGptSignIn,
    startManagedSignIn: () => setStartChatGptSignIn(true),
    consumeAutoStart: () => setStartChatGptSignIn(false),
    // Wait for the rebuilt managed Codex snapshot before auto-starting setup after switching from existing CLI.
    managedCodexProvider:
      startChatGptSignIn && !isManagedCodexProvider(liveProvider) ? undefined : liveProvider,
    accountFirst: !readOnly && liveProvider?.auth.status === "authenticated",
    onUseBuiltInCodex:
      codexSetupMode === "existing" && allowManagedCodex ? switchToBuiltInCodex : undefined,
    onRepairUseBuiltIn:
      driver === "codex" && allowManagedCodex
        ? () => {
            void switchToBuiltInCodex();
          }
        : undefined,
    onUseGeminiApiKey:
      driver === "antigravity" && !readOnly && !antigravityAuthMethodLocked
        ? switchAntigravityToGeminiApiKey
        : undefined,
  };
}
