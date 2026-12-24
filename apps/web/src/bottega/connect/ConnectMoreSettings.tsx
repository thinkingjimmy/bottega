/**
 * [INPUT]: Host settings, account preferences, connected computers, and search target expansion state.
 * [OUTPUT]: Collapsed "Advanced" heading disclosure at the bottom of Stage 3 using the shared Settings layout primitives.
 * [POS]: Bottom of the desktop and web Connect page; opens automatically when reached from Settings Search.
 * [PROTOCOL]: Update this header when making changes.
 */

import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { allowsPreviewTunnel, isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { T, useGT, useMessages } from "gt-react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { openUseInAnotherApp } from "~/components/mcp/useInAnotherAppDialogStore";
import { AdvancedSettings } from "~/components/settings/AdvancedSettings";
import { SettingsGroup } from "~/components/settings/SettingsGroup";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import type { EnvironmentPresentation } from "~/state/environments";
import { ConnectControllerOnlyRow } from "./ConnectControllerOnlyRow";
import { ConnectLoadBalancingSettings } from "./ConnectLoadBalancingSettings";

const MORE_SETTINGS_TARGET_IDS = [
  "publish-agent-activity",
  "preview-tunnel",
  "connect-device-approval",
  "hold-webhooks-while-offline",
  "load-balancing",
  "local-environment",
  "access-mcp",
] as const;

export function ConnectMoreSettings({
  host,
  loadBalancingEnvironments,
  onToggleControllerOnly,
}: {
  readonly host: SharingHost;
  readonly loadBalancingEnvironments: ReadonlyArray<EnvironmentPresentation>;
  readonly onToggleControllerOnly?: (nextControllerOnly: boolean) => Promise<boolean>;
}) {
  const gt = useGT();
  const m = useMessages();
  const account = useSharingAccount();
  const showControllerOnlyToggle =
    onToggleControllerOnly !== undefined &&
    typeof window.desktopBridge?.setLocalEnvironmentEnabled === "function";

  const updateSettings = useUpdateEnvironmentSettings(host.environmentId);
  const canChangePreferences =
    account.canChangePreferences && (host.account.id === null || host.account.viewerMatches);
  const approval = host.configuration?.settings.requireConnectDeviceApproval ?? false;
  const previewDenial = managedCapabilityDenial(
    host.configuration?.managedPolicy,
    "previewTunnel",
    m,
  );
  const previewManaged =
    host.configuration?.managedPolicy &&
    isManagedSettingPath(host.configuration.managedPolicy, "enablePreviewTunnel");
  const showLoadBalancing = loadBalancingEnvironments.length >= 2;

  return (
    <AdvancedSettings variant="heading" targetIds={MORE_SETTINGS_TARGET_IDS}>
      <SettingsGroup>
        <SettingsRow
          id="publish-agent-activity"
          title={gt`Notify my phone when an agent finishes`}
          description={gt`Get a notification when an agent completes a task or needs your reply.`}
          control={
            <Switch
              aria-label={gt`Notify my phone when an agent finishes`}
              checked={account.publish}
              disabled={!canChangePreferences}
              onCheckedChange={(publish) => void account.updatePreferences({ publish })}
            />
          }
        />

        <SettingsRow
          id="preview-tunnel"
          title={gt`Open web pages from this computer on my phone`}
          description={gt`For example, view a local preview you are building right from your phone.`}
          managed={previewDenial}
          control={
            <Switch
              aria-label={gt`Open web pages from this computer on my phone`}
              checked={host.configuration ? allowsPreviewTunnel(host.configuration) : false}
              disabled={
                !host.canWriteSettings ||
                !host.configuration?.environment.capabilities.previewTunnelSetting ||
                Boolean(previewDenial) ||
                Boolean(previewManaged)
              }
              onCheckedChange={(enabled) => void updateSettings({ enablePreviewTunnel: enabled })}
            />
          }
        />

        <SettingsRow
          id="connect-device-approval"
          title={gt`Ask me before a new device connects`}
          description={gt`When a new device signs in for the first time, approve it here first.`}
          control={
            <Switch
              aria-label={gt`Ask me before a new device connects`}
              checked={approval}
              disabled={!host.canWriteSettings}
              onCheckedChange={(checked) =>
                void updateSettings({ requireConnectDeviceApproval: checked })
              }
            />
          }
        />

        <SettingsRow
          id="hold-webhooks-while-offline"
          title={gt`Hold incoming messages while this computer is off`}
          description={gt`Keep incoming automation events for up to 24 hours and deliver them once this computer is back online.`}
          control={
            <Switch
              aria-label={gt`Hold incoming messages while this computer is off`}
              checked={account.holdWebhooks}
              disabled={!canChangePreferences || !account.active}
              onCheckedChange={(holdWebhooks) => void account.updatePreferences({ holdWebhooks })}
            />
          }
        />

        {showControllerOnlyToggle ? (
          <ConnectControllerOnlyRow onToggleControllerOnly={onToggleControllerOnly} />
        ) : null}

        <SettingsRow
          id="access-mcp"
          title={gt`Let other AI apps use Bottega`}
          description={gt`For example, Claude Desktop, Cursor, or ChatGPT (MCP).`}
          control={
            <Button
              size="sm"
              variant="outline"
              disabled={!host.environmentId}
              onClick={() => openUseInAnotherApp(host.environmentId)}
            >
              <T>Set up</T>
            </Button>
          }
        />

        {showLoadBalancing ? (
          <ConnectLoadBalancingSettings environments={loadBalancingEnvironments} />
        ) : null}
      </SettingsGroup>
    </AdvancedSettings>
  );
}
