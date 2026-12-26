/**
 * [INPUT]: Settings row keys, scope kind, scoped targets, environment managed policies, inheritance resolutions, and skipped targets.
 * [OUTPUT]: Eligibility guards and duplicate-aware skipped environment labels for the layers menu Apply to all action.
 * [POS]: Keeps Bottega's Apply to all safety checks and formatting out of inherited settings components.
 * [PROTOCOL]: Update this header when making changes.
 */
import { scopedIdleCompaction } from "@t3tools/client-runtime/provider-advanced";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  managedRuntimeModeDenial,
  type ManagedPolicySummary,
} from "@t3tools/contracts/managedPolicy";
import { globalIdleCompaction, type ServerSettings } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";

import type { ScopedSettingsTarget } from "~/components/settings/scopedSettings";
import { settingsScopeEnvironmentLabel } from "~/components/settings/settingsScopeAxis";
import { firstManagedDenial } from "~/state/managedPolicy";

export interface ApplyToAllEffectiveResolution {
  readonly winner: "project" | "environment" | "t3.json" | "built-in" | undefined;
  readonly settings: readonly unknown[];
}

export function canApplySettingKeysToAll(
  settingKeys: readonly (keyof ServerSettings)[],
  isProjectScope: boolean,
): boolean {
  if (settingKeys.includes("defaultProjectScripts")) return false;
  if (settingKeys.includes("enableDeviceSupport")) return false;
  if (!isProjectScope && settingKeys.includes("enableAgentDeviceAccess")) return false;
  return true;
}

export function canApplyLayerGroupToAll(input: {
  readonly key: keyof ServerSettings;
  readonly target: Pick<ScopedSettingsTarget, "projectId" | "settings">;
  readonly targets: readonly Pick<ScopedSettingsTarget, "settings">[];
  readonly firstEffective: ApplyToAllEffectiveResolution;
  readonly allEffective: readonly ApplyToAllEffectiveResolution[];
  readonly environments: readonly {
    readonly serverConfig: { readonly managedPolicy?: ManagedPolicySummary | undefined } | null;
  }[];
}): boolean {
  const { key, target, targets, firstEffective, allEffective, environments } = input;
  if (firstEffective.winner !== (target.projectId === null ? "environment" : "project")) {
    return false;
  }
  if (!allEffective.some((other) => !Equal.equals(other, firstEffective))) {
    return false;
  }
  if (key === "defaultRuntimeMode") {
    const denied = firstManagedDenial(
      environments.map((environment) => environment.serverConfig?.managedPolicy),
      (policy) => managedRuntimeModeDenial(policy, target.settings.defaultRuntimeMode),
    );
    if (denied !== undefined) return false;
  }
  if (
    (key === "idleCompaction" || key === "compactIdleThreads") &&
    globalIdleCompaction(target.settings) === "off" &&
    !scopedIdleCompaction(targets).neverAvailable
  ) {
    return false;
  }
  return true;
}

export function formatSkippedModelEnvironments(
  lacking: readonly Pick<ScopedSettingsTarget, "environmentId" | "label">[],
  environments: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly displayUrl?: string | null;
  }[],
): string {
  const normalized = environments.map((environment) => ({
    environmentId: environment.environmentId,
    label: environment.label,
    displayUrl: environment.displayUrl ?? null,
  }));
  const seen = new Set<EnvironmentId>();
  const labels: string[] = [];
  for (const target of lacking) {
    if (seen.has(target.environmentId)) continue;
    seen.add(target.environmentId);
    const environment = normalized.find((entry) => entry.environmentId === target.environmentId);
    labels.push(
      environment ? settingsScopeEnvironmentLabel(environment, normalized) : target.label,
    );
  }
  return labels.join(", ");
}
