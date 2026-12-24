/**
 * [INPUT]: Connected environments and local load-balancing client settings.
 * [OUTPUT]: Switch-driven load balancing SettingsRow that expands per-machine preferences only while enabled.
 * [POS]: Inline row inside Connect Settings' Advanced SettingsGroup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { msg, T, useGT, useMessages } from "gt-react";

import { EnvironmentRow, EnvironmentTransportLabel } from "~/components/settings/EnvironmentRow";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { Collapsible, CollapsiblePanel } from "~/components/ui/collapsible";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import {
  updateClientSettings,
  useClientSettings,
  useClientSettingsHydrated,
} from "~/hooks/useSettings";
import type { EnvironmentPresentation } from "~/state/environments";

const preferences = [
  { value: 100, label: msg("Prefer") },
  { value: 50, label: msg({ context: "load balancing preference" })`Normal` },
  { value: 25, label: msg("Less often") },
  { value: 0, label: msg("Manual only") },
] as const;

type LoadPreference = (typeof preferences)[number]["value"];

function loadPreferenceForWeight(weight: number | undefined): LoadPreference {
  if (weight === undefined || weight === 50) return 50;
  if (weight === 0) return 0;
  return weight < 50 ? 25 : 100;
}

export function ConnectLoadBalancingSettings({
  environments,
}: {
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
}) {
  const searchableSetting = useSearchableSetting();
  const settings = useClientSettings((current) => ({
    loadBalancingEnabled: current.loadBalancingEnabled,
    loadBalancingWeights: current.loadBalancingWeights,
  }));
  const settingsHydrated = useClientSettingsHydrated();
  const gt = useGT();
  const m = useMessages();
  const { id, title } = searchableSetting("load-balancing");
  const enabled = settings.loadBalancingEnabled;
  const items = preferences.map((entry) => ({ ...entry, label: m(entry.label) }));

  return (
    <SettingsRow
      id={id}
      className="py-3"
      title={title}
      description={
        <T>
          New threads in shared projects start on the machine with the most free CPU and memory,
          weighted by each machine's preference.
        </T>
      }
      control={
        <Switch
          aria-label={title}
          checked={enabled}
          disabled={!settingsHydrated}
          onCheckedChange={(loadBalancingEnabled) => updateClientSettings({ loadBalancingEnabled })}
        />
      }
    >
      <Collapsible open={enabled}>
        <CollapsiblePanel>
          <div className="pt-3">
            <div className="overflow-hidden rounded-lg border border-border/50 bg-muted/25 *:not-first:border-t *:not-first:border-border/50">
              {environments.map((environment) => (
                <EnvironmentRow
                  key={environment.environmentId}
                  kind={resolveEnvironmentMachineKind(environment.serverConfig)}
                  label={environment.label}
                  subtitle={<EnvironmentTransportLabel environment={environment} />}
                  className="px-3 py-2.5"
                >
                  <Select
                    items={items}
                    value={loadPreferenceForWeight(
                      settings.loadBalancingWeights[environment.environmentId],
                    )}
                    disabled={!settingsHydrated || !enabled}
                    onValueChange={(value) => {
                      if (value === null) return;
                      updateClientSettings({
                        loadBalancingWeights: {
                          ...settings.loadBalancingWeights,
                          [environment.environmentId]: value,
                        },
                      });
                    }}
                  >
                    <SelectTrigger
                      size="xs"
                      className="w-32"
                      aria-label={gt`${{ environment: environment.label }} load preference`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup align="end" alignItemWithTrigger={false}>
                      {items.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </EnvironmentRow>
              ))}
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </SettingsRow>
  );
}
