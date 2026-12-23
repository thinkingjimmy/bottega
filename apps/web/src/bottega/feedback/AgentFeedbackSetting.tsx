/**
 * [INPUT]: The connected environments and their server settings, the settings write scope, and the settings search target `agent-feedback`.
 * [OUTPUT]: AgentFeedbackSetting, the row with the switch that turns agent feedback on or off on every connected machine.
 * [POS]: The one entry of the agent feedback setting on web and desktop, in Settings → About. `components/settings/SettingsPanels.tsx` renders it. The Labs select of upstream stays hidden.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import { T, useGT } from "gt-react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { Switch } from "~/components/ui/switch";
import { useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

export function AgentFeedbackSetting() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { environments } = useEnvironments();
  // Each machine keeps its own setting. An older server has none, so it gets no switch.
  const machines = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" &&
      environment.serverConfig?.environment.capabilities.agentFeedback === true,
  );
  const writable = useEnvironmentsWithScope(machines, AuthSettingsWriteScope);
  const update = useAtomCommand(serverEnvironment.updateSettings, {
    label: "agent feedback update",
  });
  if (machines.length === 0) return null;

  const on = machines.filter(
    (environment) => environment.serverConfig?.settings.agentFeedback.mode !== "off",
  );
  const mixed = on.length > 0 && on.length < machines.length;
  const organization = machines
    .map((environment) => environment.serverConfig?.managedPolicy)
    .find((policy) => isManagedSettingPath(policy, "agentFeedback"))?.organization;
  const locked =
    organization !== undefined ||
    machines.some((environment) => !writable.has(environment.environmentId));

  return (
    <SettingsRow
      {...setting("agent-feedback")}
      description={
        <T>
          When you ask an agent to report a problem with Bottega, it shows you the report first. You
          then submit it as a GitHub issue. Nothing is sent without you.
        </T>
      }
      {...(organization === undefined ? {} : { managed: gt`Managed by ${{ organization }}.` })}
      control={
        <Switch
          aria-label={gt`Agent feedback`}
          mixed={mixed}
          checked={!mixed && on.length > 0}
          disabled={locked}
          onCheckedChange={(checked) => {
            for (const { environmentId } of machines) {
              void update({
                environmentId,
                input: { patch: { agentFeedback: { mode: checked ? "on-request" : "off" } } },
              });
            }
          }}
        />
      }
    />
  );
}
