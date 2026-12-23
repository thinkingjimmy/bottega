/**
 * [INPUT]: Provider catalogs, provider settings, and project model preferences.
 * [OUTPUT]: Provider ordering, availability, and automatic model selection shared by chats and App tasks.
 * [POS]: Pure provider selection rules used by the Web client and server.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_MODEL_BY_PROVIDER } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  defaultInstanceIdForDriver,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import {
  resolveProjectProviderInstanceEnabled,
  type ServerSettings,
} from "@t3tools/contracts/settings";

export function providerInstanceModelEntry(snapshot: ServerProvider) {
  return {
    snapshot,
    instanceId: snapshot.instanceId,
    driverKind: snapshot.driver,
    isDefault: snapshot.instanceId === defaultInstanceIdForDriver(snapshot.driver),
    enabled: snapshot.enabled,
    installed: snapshot.installed,
    status: snapshot.status,
    isAvailable: isProviderAvailable(snapshot),
    models: snapshot.models,
  };
}

export type ProviderInstanceModelEntry = Readonly<ReturnType<typeof providerInstanceModelEntry>>;

const isSelectableProviderInstanceEntry = (entry: ProviderInstanceModelEntry): boolean =>
  entry.enabled && entry.isAvailable;

function isProviderInstanceHealthy(entry: ProviderInstanceModelEntry): boolean {
  if (!isSelectableProviderInstanceEntry(entry)) return false;
  if (entry.status === "ready") return true;
  if (entry.status !== "warning") return false;
  const usable = new Set(
    entry.snapshot.subProviders?.flatMap((subProvider) =>
      subProvider.unavailableReason === undefined ? [subProvider.name] : [],
    ),
  );
  return entry.models.some(
    (model) => model.subProvider !== undefined && usable.has(model.subProvider),
  );
}

export function sortProviderInstanceEntries<T extends ProviderInstanceModelEntry>(
  entries: ReadonlyArray<T>,
): ReadonlyArray<T> {
  const byKind = new Map<ProviderDriverKind, T[]>();
  for (const entry of entries) {
    const bucket = byKind.get(entry.driverKind);
    if (bucket) bucket.push(entry);
    else byKind.set(entry.driverKind, [entry]);
  }
  return Array.from(byKind.values()).flatMap((bucket) => [
    ...bucket.filter((entry) => entry.isDefault),
    ...bucket.filter((entry) => !entry.isDefault),
  ]);
}

export function resolveSelectableProviderInstanceEntry<T extends ProviderInstanceModelEntry>(
  entries: ReadonlyArray<T>,
  instanceId?: ProviderInstanceId,
): T | undefined {
  const requested =
    instanceId === undefined ? undefined : entries.find((entry) => entry.instanceId === instanceId);
  if (requested && isSelectableProviderInstanceEntry(requested)) return requested;
  return (
    entries.find(isProviderInstanceHealthy) ??
    entries.find((entry) => isSelectableProviderInstanceEntry(entry) && entry.status !== "error")
  );
}

export function defaultProviderInstanceModel(
  entry: ProviderInstanceModelEntry,
  hiddenModels: readonly string[] = [],
): string | undefined {
  const models =
    hiddenModels.length === 0
      ? entry.models
      : entry.models.filter((model) => model.isCustom || !hiddenModels.includes(model.slug));
  const fallback = DEFAULT_MODEL_BY_PROVIDER[entry.driverKind];
  return (
    models.find((model) => model.isDefault && !model.isCustom)?.slug ??
    models.find((model) => !model.isCustom)?.slug ??
    models[0]?.slug ??
    (fallback && !hiddenModels.includes(fallback) ? fallback : undefined)
  );
}

export function resolveProjectDefaultProviderModelSelection(
  providers: readonly ServerProvider[],
  settings: ServerSettings,
  projectId: ProjectId | null,
): ModelSelection | null {
  const entries = sortProviderInstanceEntries(
    providers.map((snapshot) => ({
      ...providerInstanceModelEntry(snapshot),
      enabled: resolveProjectProviderInstanceEnabled(settings, projectId, snapshot.instanceId),
    })),
  );
  const candidates = entries.flatMap((entry) => {
    const model = defaultProviderInstanceModel(
      entry,
      settings.providerModelPreferences?.[entry.instanceId]?.hiddenModels,
    );
    return model === undefined ? [] : [{ ...entry, model }];
  });
  // Match the composer by considering the first driver group before the rest.
  const entry =
    resolveSelectableProviderInstanceEntry(
      candidates.filter((candidate) => candidate.driverKind === entries[0]?.driverKind),
    ) ?? resolveSelectableProviderInstanceEntry(candidates);
  return entry ? { instanceId: entry.instanceId, model: entry.model } : null;
}
