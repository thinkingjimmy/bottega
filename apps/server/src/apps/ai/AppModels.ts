/**
 * [INPUT]: Project policy, current Agent snapshots and one verified App's declarations.
 * [OUTPUT]: Exact eligible model choices and host-bound structured generation targets.
 * [POS]: Shared by the picker, settings validation, structured calls and task launches.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- A synchronous digest makes model bindings opaque to the App SDK.
import * as NodeCrypto from "node:crypto";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BottegaAppAiDrivers,
  type AppAiChoices,
  type AppAiSelection,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  isProviderAvailable,
  isProviderTextGenerationCapable,
  type ServerProvider,
} from "@t3tools/contracts/server";
import {
  resolveProjectProviderInstanceEnabled,
  textGeneratorForSelection,
  type ServerSettings,
} from "@t3tools/contracts/settings";
import {
  getProviderOptionCurrentValue,
  providerInstanceModelEntry,
  sortProviderInstanceEntries,
} from "@t3tools/shared/model";
import { keyFor, type VerifiedSource } from "./AppAiSource.ts";

function apiAccount(provider: ServerProvider) {
  return (
    !!provider.auth.endpoint ||
    provider.auth.type === "apiKey" ||
    provider.auth.type === "customEndpoint" ||
    provider.auth.type === "bedrock"
  );
}

export function eligibleAgent(
  settings: ServerSettings,
  projectId: ProjectId,
  provider: ServerProvider,
) {
  return (
    BottegaAppAiDrivers.has(provider.driver) &&
    !textGeneratorForSelection(settings, provider.instanceId) &&
    resolveProjectProviderInstanceEnabled(settings, projectId, provider.instanceId) &&
    provider.enabled &&
    provider.installed &&
    isProviderAvailable(provider) &&
    (provider.status === "ready" || provider.status === "warning") &&
    provider.auth.status === "authenticated" &&
    !apiAccount(provider)
  );
}

export function agentChoices(
  settings: ServerSettings,
  projectId: ProjectId,
  providers: readonly ServerProvider[],
  structured: boolean,
): AppAiChoices {
  return sortProviderInstanceEntries(providers.map(providerInstanceModelEntry)).flatMap(
    ({ snapshot: p }) => {
      if (!eligibleAgent(settings, projectId, p)) return [];
      // Only these two structured runners can bind the exact model and check at dispatch.
      if (
        structured &&
        (!isProviderTextGenerationCapable(p) || !["codex", "claudeAgent"].includes(p.driver))
      )
        return [];
      const allowed =
        p.driver === "codex"
          ? p.auth.subscriptionSharing
            ? ["reasoningEffort"]
            : ["reasoningEffort", "serviceTier", "fastMode"]
          : p.driver === "claudeAgent"
            ? ["effort", "fastMode"]
            : [];
      return [...p.models]
        .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault))
        .filter((m) => !structured || m.supportsTextGeneration !== false)
        .map((m) => ({
          instanceId: p.instanceId,
          model: m.slug,
          descriptors: (m.capabilities?.optionDescriptors ?? [])
            .filter((d) => allowed.includes(d.id))
            .map((d) =>
              d.type === "boolean"
                ? d
                : {
                    ...d,
                    options: d.options.filter((o) => !d.promptInjectedValues?.includes(o.id)),
                  },
            )
            .filter((d) => d.type === "boolean" || d.options.length > 0),
        }));
    },
  );
}

export function validSelection(
  choices: AppAiChoices,
  selection: ModelSelection,
): ModelSelection | undefined {
  const choice = choices.find(
    (c) => c.instanceId === selection.instanceId && c.model === selection.model,
  );
  if (!choice) return;
  const seen = new Set<string>();
  const options = [];
  for (const option of selection.options ?? []) {
    if (seen.has(option.id)) return;
    seen.add(option.id);
    let { id, value } = option;
    if (
      id === "fastMode" &&
      typeof value === "boolean" &&
      !choice.descriptors.some((d) => d.id === id) &&
      choice.descriptors.some((d) => d.id === "serviceTier")
    ) {
      id = "serviceTier";
      value = value ? "priority" : "default";
    }
    const descriptor = choice.descriptors.find((d) => d.id === id);
    if (
      !descriptor ||
      (descriptor.type === "boolean"
        ? typeof value !== "boolean"
        : !descriptor.options.some((o) => o.id === value))
    )
      return;
    options.push({ id, value });
  }
  if (seen.has("fastMode") && seen.has("serviceTier")) return;
  // A picker default must reach the runner even when no option was clicked.
  for (const descriptor of choice.descriptors) {
    if (options.some((o) => o.id === descriptor.id)) continue;
    const value = getProviderOptionCurrentValue(descriptor);
    if (value === undefined) continue;
    if (descriptor.type === "select" && !descriptor.options.some((o) => o.id === value)) continue;
    options.push({ id: descriptor.id, value });
  }
  return {
    instanceId: selection.instanceId,
    model: selection.model,
    ...(options.length ? { options: options.sort((a, b) => a.id.localeCompare(b.id)) } : {}),
  };
}

const digest = (data: unknown) =>
  NodeCrypto.createHash("sha256").update(JSON.stringify(data)).digest("base64url");
export function configurationFor(provider: ServerProvider, selection: ModelSelection) {
  const auth = provider.auth;
  return digest([
    provider.driver,
    provider.instanceId,
    auth.email,
    auth.profileId,
    auth.workspaceId,
    auth.type,
    auth.label,
    auth.endpoint,
    auth.subscriptionSharing,
    provider.displayName,
    selection.model,
    selection.options,
  ]);
}

export function structuredTargets(
  source: VerifiedSource,
  settings: ServerSettings,
  providers: readonly ServerProvider[],
) {
  const key = keyFor(source);
  const aiModelSelection = settings.appAiModelOverrides[key] ?? null;
  const groups = new Set(source.manifest.ai?.functions.map((fn) => fn.access ?? "none"));
  const choices = agentChoices(settings, source.projectId, providers, groups.size > 0);
  const targets = new Map<
    AppAiSelection["access"],
    { binding: AppAiSelection; selection: ModelSelection }
  >();
  // Keep the previous App default for self-published Apps only. An unavailable
  // saved preference must be reviewed before another account receives the text.
  const legacy = !source.installed ? settings.appAiModelSelection : null;
  const preferred = aiModelSelection ?? legacy ?? settings.textGenerationModelSelection;
  const fallback =
    !aiModelSelection &&
    !legacy &&
    (!!textGeneratorForSelection(settings, preferred.instanceId) ||
      providers.some((p) => p.instanceId === preferred.instanceId && apiAccount(p)));
  const reason = aiModelSelection ? "explicit" : fallback ? "api_fallback" : "default";
  for (const access of groups) {
    const candidates = fallback
      ? choices.map((c) => ({ instanceId: c.instanceId, model: c.model }))
      : [preferred];
    for (const candidate of candidates) {
      const selection = validSelection(choices, candidate);
      if (!selection) continue;
      const provider = providers.find(
        (p) =>
          p.instanceId === selection.instanceId && eligibleAgent(settings, source.projectId, p),
      );
      if (
        !provider ||
        (access === "read-project" && !["codex", "claudeAgent"].includes(provider.driver))
      )
        continue;
      const auth = provider.auth;
      const account = auth.email?.trim() || auth.profileId?.trim() || auth.workspaceId?.trim();
      if (fallback && !account) continue;
      const options = choices.find(
        (c) => c.instanceId === selection.instanceId && c.model === selection.model,
      )?.descriptors;
      const configuration = digest([key, configurationFor(provider, selection), access, options]);
      const selectionRevision = digest([configuration, source.version, reason]);
      targets.set(access, {
        selection,
        binding: {
          access,
          reason,
          provider: provider.displayName || provider.driver,
          account: account || provider.displayName || provider.instanceId,
          configuration,
          expectedSelection: {
            instanceId: selection.instanceId,
            model: selection.model,
            selectionRevision,
          },
        },
      });
      break;
    }
  }
  return { aiModelSelection, choices, targets };
}
