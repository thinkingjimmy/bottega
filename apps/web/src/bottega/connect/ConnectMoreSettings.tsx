/**
 * [INPUT]: Host settings, account preferences, connected computers, and search target expansion state.
 * [OUTPUT]: Collapsed "More settings" section at the bottom of Stage 3 with all 6 plain-language Connect controls.
 * [POS]: Bottom of the desktop and web Connect page; opens automatically when reached from Settings Search.
 * [PROTOCOL]: Update this header when making changes.
 */

import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import { allowsPreviewTunnel, isManagedSettingPath } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  BellIcon,
  BlocksIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CpuIcon,
  GlobeIcon,
  InboxIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useSharingAccount } from "~/bottega/access/AccessAccount";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { openUseInAnotherApp } from "~/components/mcp/UseInAnotherAppDialog";
import { LoadBalancingSettings } from "~/components/settings/LoadBalancingSettings";
import {
  useSettingsSearchTarget,
  useSettingsSearchTargetId,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import type { EnvironmentPresentation } from "~/state/environments";

const MORE_SETTINGS_TARGET_IDS = new Set([
  "publish-agent-activity",
  "preview-tunnel",
  "connect-device-approval",
  "hold-webhooks-while-offline",
  "load-balancing",
  "access-mcp",
]);

function MoreSettingRow({
  id,
  icon,
  title,
  description,
  managed,
  control,
  first = false,
}: {
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly managed?: string | undefined;
  readonly control: ReactNode;
  readonly first?: boolean;
}) {
  const ref = useSettingsSearchTarget<HTMLDivElement>(id);
  return (
    <div
      id={id}
      ref={ref}
      tabIndex={-1}
      className={`${first ? "" : "border-t border-border/70"} flex items-center justify-between gap-3 px-3.5 py-3 outline-none ${managed ? "opacity-65" : ""}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground"
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{managed ? managed : description}</p>
        </div>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function ConnectMoreSettings({
  host,
  loadBalancingEnvironments,
}: {
  readonly host: SharingHost;
  readonly loadBalancingEnvironments: ReadonlyArray<EnvironmentPresentation>;
}) {
  const gt = useGT();
  const m = useMessages();
  const account = useSharingAccount();
  const searchTargetId = useSettingsSearchTargetId();
  const [userExpanded, setUserExpanded] = useState(false);
  const expanded =
    userExpanded || (searchTargetId !== null && MORE_SETTINGS_TARGET_IDS.has(searchTargetId));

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
    <section className="flex flex-col gap-2.5 border-t border-border/70 pt-3.5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setUserExpanded((open) => !open)}
        className="flex w-full cursor-pointer items-center justify-between rounded-md text-left text-sm font-medium text-foreground outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span>
          <T>More settings</T>
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
          <span>{expanded ? gt`Hide` : gt`Show`}</span>
          {expanded ? (
            <ChevronUpIcon className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronDownIcon className="size-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded ? (
        <div className="flex flex-col gap-3">
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <MoreSettingRow
              first
              id="publish-agent-activity"
              icon={<BellIcon className="size-4" />}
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

            <MoreSettingRow
              id="preview-tunnel"
              icon={<GlobeIcon className="size-4" />}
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
                  onCheckedChange={(enabled) =>
                    void updateSettings({ enablePreviewTunnel: enabled })
                  }
                />
              }
            />

            <MoreSettingRow
              id="connect-device-approval"
              icon={<ShieldCheckIcon className="size-4" />}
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

            <MoreSettingRow
              id="hold-webhooks-while-offline"
              icon={<InboxIcon className="size-4" />}
              title={gt`Hold incoming messages while this computer is off`}
              description={gt`Keep incoming automation events for up to 24 hours and deliver them once this computer is back online.`}
              control={
                <Switch
                  aria-label={gt`Hold incoming messages while this computer is off`}
                  checked={account.holdWebhooks}
                  disabled={!canChangePreferences || !account.active}
                  onCheckedChange={(holdWebhooks) =>
                    void account.updatePreferences({ holdWebhooks })
                  }
                />
              }
            />

            <MoreSettingRow
              id="access-mcp"
              icon={<BlocksIcon className="size-4" />}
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
          </div>

          {showLoadBalancing ? (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="flex items-center gap-2 border-b border-border/70 px-3.5 py-2.5 text-xs font-medium text-muted-foreground">
                <CpuIcon className="size-3.5" aria-hidden="true" />
                <span>
                  <T>Send tasks to an idle computer automatically</T>
                </span>
              </div>
              <LoadBalancingSettings environments={loadBalancingEnvironments} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
