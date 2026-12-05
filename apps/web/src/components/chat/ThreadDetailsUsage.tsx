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
import { useGT } from "gt-react";
import { useState } from "react";
import { normalizeUsageDisplay } from "~/bottega/usage/contextUsageRing.logic";
import {
  DETAILS_FRAME,
  InstanceWindowItem,
  UsageAccessSection,
  UsageLimitsSection,
} from "~/bottega/usage/UsageSections";

import { useNowMinute } from "../../hooks/useNowMinute";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ThreadCompaction, ThreadContextDetails } from "~/bottega/usage/ThreadContextWindow";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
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

/** The selected provider's limit windows, drawn as the composer popover's usage section. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow" | "contextDetails"> & {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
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
  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      {limits.kind === "access" && provider ? (
        <>
          {/* bottega: Bound HTTP sources can report quotas before this provider has usage access. */}
          <UsageAccessSection
            className={DETAILS_FRAME}
            environmentId={environmentId}
            onAsk={() => setAskingAccess(true)}
          >
            {quotaRows.length > 0 ? quotaRows : null}
          </UsageAccessSection>
          {askingAccess ? (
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
          ) : null}
        </>
      ) : limits.kind === "access" ? null : (
        <UsageLimitsSection
          className={DETAILS_FRAME}
          display={limits}
          agentName={provider ? resolveProviderInstanceDisplayName(provider) : null}
          now={now}
        >
          {quotaRows}
        </UsageLimitsSection>
      )}
    </ThreadDetailsSection>
  );
}
