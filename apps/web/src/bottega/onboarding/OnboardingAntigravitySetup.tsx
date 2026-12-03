/**
 * [INPUT]: The selected Antigravity instance, its config, and the environment permissions.
 * [OUTPUT]: The provider's installation and sign-in controls in the onboarding list.
 * [POS]: WelcomePage opens this card under the Antigravity CLI row.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AntigravitySettings, type EnvironmentId, type ServerProvider } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { ProviderSetupSection } from "../../components/settings/ProviderSetupSection";

const decodeSettings = Schema.decodeUnknownOption(AntigravitySettings);

export function OnboardingAntigravitySetup({
  environmentId,
  environmentLabel,
  provider,
  config,
  readOnly,
  onEnable,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly provider: ServerProvider;
  readonly config: unknown;
  readonly readOnly: boolean;
  readonly onEnable: () => void;
}) {
  const settings = Option.getOrUndefined(decodeSettings(config));
  return (
    <ProviderSetupSection
      presentation="onboarding"
      environmentId={environmentId}
      environmentLabel={environmentLabel}
      instanceId={provider.instanceId}
      provider={provider}
      binaryPath={settings?.binaryPath}
      authMethod={settings?.authMethod}
      enabled={provider.enabled}
      readOnly={readOnly}
      onEnable={onEnable}
    />
  );
}
