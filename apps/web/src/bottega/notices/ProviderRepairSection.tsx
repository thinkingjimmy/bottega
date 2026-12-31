/**
 * [INPUT]: settingsLayout's SettingsRow, bottegaFeatures, ChatGptConnectionButton, CommandTerminal, the onboarding install commands, provider settings field metadata, and serverEnvironment's config and refreshProviders.
 * [OUTPUT]: ProviderRepairSection and isRepairableBrokenCli — repair fixes for an installed CLI that cannot start: optional Bottega built-in Codex (gated by codex-chatgpt-managed), then Repair CLI in a terminal (or manual reinstall/Binary path check for other CLI drivers).
 * [POS]: apps/web/src/bottega/notices' settings counterpart to the "can't start" banner; ProviderSettingsPanel renders it for broken CLI runtimes while keeping SDK-only drivers on their account controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { deriveProviderSettingsFields } from "@t3tools/client-runtime/provider-settings-form";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ProviderClientDefinition } from "@t3tools/provider-core/client";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../../components/ui/button";
import { RefreshIcon } from "../../components/ui/refresh-icon";
import { ChatGptConnectionButton } from "../../components/settings/ChatGptConnectionButton";
import { SettingsRow } from "../../components/settings/settingsLayout";
import { resolveOnboardingProviderInstallCommand } from "../../onboarding/providerReadiness.logic";
import { isBrokenCli } from "../../onboarding/welcomePage.logic";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { CommandTerminal } from "./CommandTerminal";

const INSTALLABLE = ["codex", "claudeAgent"] as const;
const isInstallable = (driver: string): driver is (typeof INSTALLABLE)[number] =>
  (INSTALLABLE as ReadonlyArray<string>).includes(driver);

/** True only when an installed CLI runtime (not an SDK-only driver such as Grok Build) fails to start. */
export function isRepairableBrokenCli(
  provider: ServerProvider | undefined,
  driverOption: ProviderClientDefinition | undefined,
): boolean {
  if (provider === undefined || !isBrokenCli(provider)) return false;
  if (isInstallable(provider.driver)) return true;
  return (
    driverOption !== undefined &&
    deriveProviderSettingsFields(driverOption).some((field) => field.key === "binaryPath")
  );
}

/**
 * The main fix comes first. For Codex that is Bottega's built-in copy, which needs no repair;
 * then Repair CLI, whose row holds the installer command and Run (the same card as onboarding).
 * When the command ends, Bottega checks the agent again.
 */
export function ProviderRepairSection({
  environmentId,
  provider,
  readOnly = false,
  onUseBuiltIn,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
  readonly readOnly?: boolean;
  // Switches this Codex instance to Bottega's own runtime and starts the ChatGPT sign-in, as onboarding does.
  readonly onUseBuiltIn?: () => void;
}) {
  const gt = useGT();
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [checking, setChecking] = useState(false);
  const installCommand =
    serverConfig && isInstallable(provider.driver)
      ? resolveOnboardingProviderInstallCommand(
          provider.driver,
          serverConfig.environment.platform.os,
        )
      : null;
  const checkAgain = () => {
    setChecking(true);
    void refreshProviders({ environmentId, input: { instanceId: provider.instanceId } }).then(() =>
      setChecking(false),
    );
  };
  return (
    <>
      {!isHidden("codex-chatgpt-managed") && provider.driver === "codex" && onUseBuiltIn ? (
        <SettingsRow
          compact
          title={gt`Use Bottega’s built-in Codex`}
          description={gt`You only need to sign in with ChatGPT. This CLI doesn’t need fixing.`}
          control={<ChatGptConnectionButton size="sm" disabled={readOnly} onClick={onUseBuiltIn} />}
        />
      ) : null}
      {installCommand && serverConfig ? (
        // One step: the row holds the command and Run; the output opens below it after Run.
        <SettingsRow
          title={gt`Repair CLI`}
          description={gt`Reinstall it with the official installer.`}
        >
          <div className="pt-1 pb-2" inert={readOnly || undefined}>
            <CommandTerminal
              environmentId={environmentId}
              providerInstanceId={provider.instanceId}
              cwd={serverConfig.cwd}
              command={installCommand}
              keybindings={serverConfig.keybindings}
              label={gt`Install ${{ agent: provider.driver }}`}
              onCommandFinished={checkAgain}
            />
          </div>
        </SettingsRow>
      ) : (
        // No installer Bottega knows: the fix happens outside Bottega, so Check again is the action.
        <SettingsRow
          compact
          title={gt`Repair CLI`}
          description={gt`Reinstall it the way you installed it, or set Binary path below. Then check again.`}
          control={
            <Button
              size="sm"
              variant="outline"
              disabled={readOnly || !canRefresh || checking}
              onClick={checkAgain}
            >
              <RefreshIcon refreshing={checking} />
              {checking ? gt`Checking…` : gt`Check again`}
            </Button>
          }
        />
      )}
    </>
  );
}
