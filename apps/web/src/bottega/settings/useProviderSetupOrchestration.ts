/**
 * [INPUT]: Environment/instance identifiers, ProviderInstanceConfig, live ServerProvider, managed policy, and provider instance persistence callbacks.
 * [OUTPUT]: useProviderSetupOrchestration — encapsulates Bottega's Settings provider setup layout flags, managed-policy lock checks, built-in Codex switching, and Antigravity Gemini API key switching.
 * [POS]: apps/web/src/bottega/settings hook consumed by inherited ProviderSettingsPanel via a single call so upstream Settings code stays thin.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ProviderDriverKind,
  ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  isManagedCodexProvider,
  readCodexSetupMode,
} from "../../components/settings/CodexSetupSection.logic";
import { isBrokenCli } from "../../onboarding/welcomePage.logic";
import { useManagedPolicy } from "../../state/managedPolicy";

export function useProviderSetupOrchestration({
  environmentId,
  instanceId,
  instance,
  driver,
  liveProvider,
  mode,
  readOnly,
  enableInstance,
  updateInstance,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly instance: ProviderInstanceConfig;
  readonly driver: ProviderDriverKind;
  readonly liveProvider: ServerProvider | undefined;
  readonly mode: "list" | "editor";
  readonly readOnly: boolean;
  readonly enableInstance: (
    instanceId: ProviderInstanceId,
    next: ProviderInstanceConfig,
  ) => Promise<boolean>;
  readonly updateInstance: (
    instanceId: ProviderInstanceId,
    previous: ProviderInstanceConfig,
    next: ProviderInstanceConfig,
  ) => Promise<boolean>;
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

  const switchToBuiltInCodex = async (): Promise<string | null> => {
    const saved = await enableInstance(instanceId, {
      ...instance,
      enabled: true,
      config: {
        ...(instance.config !== null && typeof instance.config === "object" ? instance.config : {}),
        enabled: true,
        setupMode: "managed",
      },
    });
    if (!saved) return gt`Could not save Codex setup.`;
    setStartChatGptSignIn(true);
    return null;
  };

  const switchAntigravityToGeminiApiKey = () => {
    void updateInstance(instanceId, instance, {
      ...instance,
      config: {
        ...(instance.config !== null && typeof instance.config === "object" ? instance.config : {}),
        authMethod: "gemini-api-key",
      },
    });
  };

  const accountFirst =
    mode === "editor" && !readOnly && liveProvider?.auth.status === "authenticated";
  const usesSetupSection =
    mode === "editor" &&
    (driver === "antigravity" ||
      (!readOnly &&
        codexSetupMode !== "managed" &&
        liveProvider !== undefined &&
        !isBrokenCli(liveProvider) &&
        liveProvider.setup?.canInstall === true));
  const setupIsAccount =
    accountFirst &&
    !usesSetupSection &&
    (codexSetupMode === "managed" ||
      (!isBrokenCli(liveProvider) &&
        Boolean(
          liveProvider.setup?.canAuthenticate ||
          (liveProvider.driver === "acpRegistry" && liveProvider.installed),
        )));

  return {
    codexSetupMode,
    startChatGptSignIn,
    startManagedSignIn: () => setStartChatGptSignIn(true),
    consumeAutoStart: () => setStartChatGptSignIn(false),
    // Wait for the rebuilt managed Codex snapshot before auto-starting setup after switching from existing CLI.
    managedCodexProvider:
      startChatGptSignIn && !isManagedCodexProvider(liveProvider) ? undefined : liveProvider,
    accountFirst,
    usesSetupSection,
    setupIsAccount,
    onUseBuiltInCodex:
      codexSetupMode === "existing" && !codexSetupModeLocked ? switchToBuiltInCodex : undefined,
    onRepairUseBuiltIn:
      driver === "codex" && !codexSetupModeLocked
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
