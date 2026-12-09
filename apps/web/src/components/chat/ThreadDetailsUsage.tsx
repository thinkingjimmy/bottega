/**
 * [INPUT]: Provider usage windows, independent quota sources, and the Usage settings destination.
 * [OUTPUT]: ThreadDetailsUsage, the usage section of thread details.
 * [POS]: Connects a thread's usage details to the full Usage report.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { useState } from "react";
import { normalizeUsageDisplay } from "~/bottega/usage/contextUsageRing.logic";
// bottega: Delegate the collapsible Usage header, summary, and authorization layout to Bottega's module.
import { InstanceWindowItem, ThreadDetailsUsageSection } from "~/bottega/usage/UsageSections";

import { useNowMinute } from "../../hooks/useNowMinute";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadCompaction, ThreadContextDetails } from "~/bottega/usage/ThreadContextWindow";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { resolveThreadDetailsLimits, resolveThreadHttpQuotas } from "./ThreadDetailsUsage.logic";

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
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
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow" | "contextDetails"> & {
  readonly environmentId: EnvironmentId;
}) {
  const [askingAccess, setAskingAccess] = useState(false);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const { display } = normalizeUsageDisplay(resolved);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!display && quotas.length === 0) return null;

  const quotaRows = quotas.map(({ key, accountLabel, window }) => (
    <InstanceWindowItem
      key={key}
      window={window}
      now={now}
      label={accountLabel ? `${accountLabel} · ${window.label}` : window.label}
    />
  ));
  // Another source's quotas stand in for an agent that cannot report its own.
  const limits =
    display === null || (display.kind === "unavailable" && quotas.length > 0)
      ? ({ kind: "instance", windows: [] } as const)
      : display;
  if (limits.kind === "access" && !provider) return null;

  // bottega: Compute lowest remaining percentage for the collapsed header summary.
  const remainingPercents = [
    ...(limits.kind === "pool"
      ? limits.windows.map((window) => window.remainingPercent)
      : limits.kind === "instance"
        ? limits.windows.map((window) => remainingPercent(window))
        : []),
    ...quotas.map(({ window }) => remainingPercent(window)),
  ];
  const lowestRemaining = remainingPercents.length > 0 ? Math.min(...remainingPercents) : null;

  // bottega: Render via Bottega's unified collapsible usage section.
  return (
    <ThreadDetailsUsageSection
      limits={limits}
      agentName={provider ? resolveProviderInstanceDisplayName(provider) : null}
      lowestRemaining={lowestRemaining}
      now={now}
      environmentId={environmentId}
      onAskAccess={() => setAskingAccess(true)}
      quotaRows={quotaRows}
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
