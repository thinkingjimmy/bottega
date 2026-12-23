/**
 * [INPUT]: The selected host's settings, network exposure, and the Bottega account.
 * [OUTPUT]: The folded Advanced settings: connection methods and the other sharing settings.
 * [POS]: Bottom of Sharing & access management; every row keeps its settings search id.
 * [PROTOCOL]: Update this header when making changes.
 */

import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { allowsPreviewTunnel, isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { useState } from "react";

import { openUseInAnotherApp } from "~/components/mcp/useInAnotherAppDialogStore";
import { AdvancedSettings } from "~/components/settings/AdvancedSettings";
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { useSharingAccount } from "../AccessAccount";
import type { SharingHost } from "../useSharingAccess";
import { AccessConfirmation, type Confirmation } from "./ConnectionRows";

const ADVANCED_ACCESS_TARGET_IDS = [
  "access-connect",
  "network-access",
  "connect-device-approval",
  "hold-webhooks-while-offline",
  "preview-tunnel",
  "publish-agent-activity",
  "access-mcp",
];

export function AdvancedAccess({
  host,
  remote,
}: {
  readonly host: SharingHost;
  readonly remote: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const account = useSharingAccount();
  const updateSettings = useUpdateEnvironmentSettings(host.environmentId);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const linkHost = !remote && !account.hostDenial;
  const showAccountSettings = host.account.id !== null || (!remote && account.signedIn);
  const canChangePreferences =
    account.canChangePreferences && (host.account.id === null || host.account.viewerMatches);
  const approval = host.configuration?.settings.requireConnectDeviceApproval;
  const previewDenial = managedCapabilityDenial(
    host.configuration?.managedPolicy,
    "previewTunnel",
    m,
  );
  const previewManaged =
    host.configuration?.managedPolicy &&
    isManagedSettingPath(host.configuration.managedPolicy, "enablePreviewTunnel");
  const wifiDevices = host.devices.filter(({ method }) => method === "wifi").length;

  const connect = (() => {
    if (host.account.active) {
      const label = host.account.label ?? "Bottega";
      return {
        description: gt`Devices signed in to ${{ account: label }} can connect`,
        control: <span className="text-sm text-muted-foreground">{gt`On`}</span>,
      };
    }
    if (host.account.id) {
      const canEnable =
        linkHost &&
        account.signInStatus !== "unavailable" &&
        (!account.signedIn || host.account.viewerMatches);
      return {
        description: gt`This computer has joined`,
        control: canEnable ? (
          <Button
            size="sm"
            variant="outline"
            disabled={account.busy}
            onClick={() =>
              // bottega: signed-in viewers turn remote control on directly; a signed-out viewer
              // signs in first and the link intent finishes it.
              account.signedIn ? void account.turnOnRemoteControl() : account.activate(true)
            }
          >
            <T>Turn on</T>
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">{gt`Off`}</span>
        ),
      };
    }
    if (account.signInStatus === "unavailable")
      return { description: gt`This build is not connected to Bottega accounts.`, control: null };
    if (!account.signedIn)
      return {
        description: gt`Needs a Bottega account. Works from any network.`,
        control: remote ? null : (
          <Button
            size="sm"
            variant="outline"
            disabled={account.busy}
            onClick={() => account.activate(linkHost)}
          >
            <T>Sign in or sign up</T>
          </Button>
        ),
      };
    return {
      description:
        account.hostDenial ?? gt`Signed in, but this computer has not joined the account yet.`,
      control:
        remote || account.hostDenial ? null : (
          <Button
            size="sm"
            variant="outline"
            disabled={account.busy}
            onClick={() => account.activate(true)}
          >
            <T>Join this computer</T>
          </Button>
        ),
    };
  })();

  const wifiDescription = host.updatingWifi
    ? gt`Restarting Bottega…`
    : host.wifiEnabled
      ? gt`On · ${{ address: host.lanEndpoint ?? "–" }}. Changing it restarts Bottega.`
      : gt`No account needed. Turning it on restarts Bottega.`;

  return (
    <AdvancedSettings variant="heading" targetIds={ADVANCED_ACCESS_TARGET_IDS}>
      <SettingsSection title={gt`Connection methods`}>
        <SettingsRow
          id="access-connect"
          title={gt({ context: "Bottega account connection method" })`Any network`}
          description={connect.description}
          status={account.error}
          control={connect.control}
        />
        <SettingsRow
          id="network-access"
          title={gt`Same Wi-Fi`}
          description={
            host.canChangeWifi
              ? wifiDescription
              : gt`${{
                  state: host.wifiEnabled
                    ? gt`On · ${{ address: host.lanEndpoint ?? "–" }}.`
                    : gt`Off.`,
                }} Change it on that computer: in the desktop app, or run bottega up --lan or --no-lan.`
          }
          status={host.wifiError}
          managed={host.pairingDenial}
          control={
            <Switch
              aria-label={gt`Same Wi-Fi`}
              checked={host.wifiEnabled}
              disabled={
                !host.canChangeWifi ||
                host.updatingWifi ||
                Boolean(host.pairingDenial && !host.wifiEnabled)
              }
              onCheckedChange={(enabled) =>
                setConfirmation(
                  enabled
                    ? {
                        title: gt`Turn on same Wi-Fi access?`,
                        description: gt`Bottega restarts once and running tasks stop.`,
                        action: gt`Restart and turn on`,
                        destructive: false,
                        run: () => host.setWifiEnabled(true),
                      }
                    : {
                        title: gt`Turn off same Wi-Fi access?`,
                        description: gt`${plural({ count: wifiDevices }, { "=0": "", one: part`${{ count: wifiDevices }} Wi-Fi device will disconnect. `, other: part`${{ count: wifiDevices }} Wi-Fi devices will disconnect. ` })}Bottega restarts and running tasks stop.`,
                        action: gt`Restart and turn off`,
                        run: () => host.setWifiEnabled(false),
                      },
                )
              }
            />
          }
        />
        {approval !== undefined && showAccountSettings ? (
          <SettingsRow
            id="connect-device-approval"
            title={gt({ context: "sharing setting" })`Approve new devices`}
            description={gt`New devices that connect through your account wait for your approval here.`}
            control={
              <Switch
                aria-label={gt({ context: "sharing setting" })`Approve new devices`}
                checked={approval}
                disabled={!host.canWriteSettings}
                onCheckedChange={(checked) =>
                  void updateSettings({ requireConnectDeviceApproval: checked })
                }
              />
            }
          />
        ) : null}
        {showAccountSettings ? (
          <SettingsRow
            id="hold-webhooks-while-offline"
            title={gt({ context: "sharing setting" })`Hold webhooks while offline`}
            description={gt`Keep requests for up to 24 hours and deliver them when this computer is online. When off, requests are forwarded without storing them.`}
            control={
              <Switch
                aria-label={gt({ context: "sharing setting" })`Hold webhooks while offline`}
                checked={account.holdWebhooks}
                disabled={!canChangePreferences || !account.active}
                onCheckedChange={(holdWebhooks) => void account.updatePreferences({ holdWebhooks })}
              />
            }
          />
        ) : null}
      </SettingsSection>
      <SettingsSection title={gt({ context: "settings group" })`Other`}>
        <SettingsRow
          id="preview-tunnel"
          title={gt`Let other devices open local web servers`}
          description={gt`For example, open localhost:3000 from your phone. When off, those pages are streamed as images.`}
          managed={previewDenial}
          control={
            <Switch
              aria-label={gt`Let other devices open local web servers`}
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
        {showAccountSettings ? (
          <SettingsRow
            id="publish-agent-activity"
            title={gt`Send agent activity to your phone`}
            description={gt`Get notifications and Live Activities when an agent finishes or needs a reply.`}
            control={
              <Switch
                aria-label={gt`Send agent activity to your phone`}
                checked={account.publish}
                disabled={!canChangePreferences}
                onCheckedChange={(publish) => void account.updatePreferences({ publish })}
              />
            }
          />
        ) : null}
        {remote ? null : (
          <SettingsRow
            id="access-mcp"
            title={gt`Use in another app (MCP)`}
            description={gt`Let Claude Desktop, Cursor, and other apps use Bottega on this computer.`}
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
        )}
      </SettingsSection>
      <AccessConfirmation request={confirmation} onClose={() => setConfirmation(null)} />
    </AdvancedSettings>
  );
}
