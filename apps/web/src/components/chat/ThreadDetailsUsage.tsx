/**
 * [INPUT]: Provider usage windows, independent quota sources, and the Usage settings destination.
 * [OUTPUT]: ThreadDetailsUsage, the usage section of thread details.
 * [POS]: Connects a thread's usage details to the full Usage report.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UsageLimitSourceSnapshots } from "@t3tools/contracts/providerUsageLimits";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { useState } from "react";
import { normalizeUsageDisplay } from "~/bottega/usage/contextUsageRing.logic";
// bottega: Delegate the collapsible Usage header, summary, and quota rows to Bottega's module.
import { ThreadDetailsUsageSection } from "~/bottega/usage/ThreadDetailsUsageLimits";

import { useNowMinute } from "../../hooks/useNowMinute";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import type { ThreadCompaction, ThreadContextDetails } from "~/bottega/usage/ThreadContextWindow";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { resolveThreadDetailsLimits, resolveThreadHttpQuotas } from "./ThreadDetailsUsage.logic";

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly contextDetails: ThreadContextDetails | null;
  /** Compaction for an agent that supports /compact, whether or not it reports a breakdown. */
  readonly compact?: ThreadCompaction | null;
}

/** The selected provider's limit windows, drawn as the unified collapsible usage section. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  sources,
  cwd,
}: Omit<ThreadDetailsUsageInput, "contextWindow" | "contextDetails"> & {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const [askingAccess, setAskingAccess] = useState(false);
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const { display } = normalizeUsageDisplay(resolved);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!display && quotas.length === 0) return null;

  // Another source's quotas stand in for an agent that cannot report its own.
  const limits =
    display === null || (display.kind === "unavailable" && quotas.length > 0)
      ? ({ kind: "instance", windows: [] } as const)
      : display;
  if (limits.kind === "access" && !provider) return null;

  // bottega: Render via Bottega's unified collapsible usage section.
  return (
    <ThreadDetailsUsageSection
      limits={limits}
      quotas={quotas}
      agentName={provider ? resolveProviderInstanceDisplayName(provider) : null}
      provider={provider}
      providerInstanceId={providerInstanceId}
      now={now}
      environmentId={environmentId}
      onAskAccess={() => setAskingAccess(true)}
      accessDialog={
        askingAccess && provider ? (
          <UsageAccessDialog
            prompts={[
              {
                environmentId,
                environmentLabel: "",
                instanceId: provider.instanceId,
                driver: provider.driver,
              },
            ]}
            onOpenChange={setAskingAccess}
          />
        ) : null
      }
    />
  );
}
