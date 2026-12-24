/**
 * [INPUT]: The thread's context window snapshot and the selected agent's usage limits report.
 * [OUTPUT]: Ring fill, tone, verdict, and whether the agent waits for usage access.
 * [POS]: Pure logic behind the mobile ComposerUsageRing, with the web ring's thresholds.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  deriveLatestContextWindowSnapshot,
  latestProviderTurnTokenUsage,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { UsageLimitsReport } from "@t3tools/contracts/providerUsageLimits";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

export type UsageRingTone = "error" | "warning" | null;

export type UsageRingVerdict =
  | "error-context"
  | "error-usage"
  | "warning-context"
  | "warning-usage"
  | "usage-access"
  | "healthy";

export interface MobileUsageRingState {
  readonly fillPercent: number;
  readonly tone: UsageRingTone;
  readonly verdict: UsageRingVerdict;
  readonly contextPercent: number | null;
  readonly needsUsageAccess: boolean;
  /** Accounts whose limits can be shown as bars. */
  readonly accounts: UsageLimitsReport["accounts"];
}

const clamp = (value: number) => Math.max(0, Math.min(100, value));

export function composerContextWindow(
  projection: ThreadStructure | undefined,
  selection: ModelSelection | null,
  items = projection?.visibleTurnItems ?? [],
): ContextWindowSnapshot | null {
  if (!projection) return null;
  const id = projection.thread.activeProviderThreadId;
  const conversation = projection.providerThreads.find((entry) => entry.id === id);
  if (
    (conversation?.providerInstanceId ?? projection.thread.modelSelection.instanceId) !==
    selection?.instanceId
  )
    return null;
  return deriveLatestContextWindowSnapshot(
    items,
    latestProviderTurnTokenUsage(
      projection.providerTurns.filter((turn) => turn.providerThreadId === id),
      projection,
      conversation,
    ),
    conversation,
  );
}

export function contextTone(usedPercent: number): UsageRingTone {
  if (usedPercent >= 85) return "error";
  if (usedPercent >= 70) return "warning";
  return null;
}

export function usageTone(leftPercent: number): UsageRingTone {
  if (leftPercent <= 10) return "error";
  if (leftPercent <= 20) return "warning";
  return null;
}

const severity = (tone: UsageRingTone) => (tone === "error" ? 2 : tone === "warning" ? 1 : 0);

export function deriveMobileUsageRing(input: {
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly report: UsageLimitsReport | null;
}): MobileUsageRingState | null {
  const accounts = input.report?.accounts ?? [];
  const needsUsageAccess = accounts.some((account) => account.limits.needsUsageAccess === true);
  const shown = accounts.filter((account) => limitsNotice(account.limits) === null);
  const windows = shown.flatMap((account) => account.limits.windows);
  const minLeft =
    windows.length > 0 ? Math.min(...windows.map((w) => clamp(remainingPercent(w)))) : null;
  const max = input.contextWindow?.maxTokens ?? null;
  const contextPercent =
    input.contextWindow && max !== null && max > 0
      ? clamp((input.contextWindow.usedTokens / max) * 100)
      : null;
  if (input.contextWindow === null && minLeft === null && !needsUsageAccess) return null;

  const ctxTone = contextPercent === null ? null : contextTone(contextPercent);
  const useTone = minLeft === null ? null : usageTone(minLeft);
  const usageFill = minLeft === null ? null : 100 - minLeft;
  const usageDrives =
    usageFill !== null &&
    (contextPercent === null ||
      severity(useTone) > severity(ctxTone) ||
      (severity(useTone) === severity(ctxTone) && usageFill > contextPercent));
  const tone = usageDrives ? useTone : ctxTone;
  const verdict: UsageRingVerdict =
    ctxTone === "error"
      ? "error-context"
      : useTone === "error"
        ? "error-usage"
        : ctxTone === "warning"
          ? "warning-context"
          : useTone === "warning"
            ? "warning-usage"
            : needsUsageAccess
              ? "usage-access"
              : "healthy";
  return {
    fillPercent: usageDrives ? (usageFill ?? 0) : (contextPercent ?? 0),
    tone,
    verdict,
    contextPercent,
    needsUsageAccess,
    accounts: shown,
  };
}
