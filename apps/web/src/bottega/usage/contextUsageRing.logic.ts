/**
 * [INPUT]: Thread context window snapshot, provider usage limits, and current timestamp.
 * [OUTPUT]: Ring state, verdict, normalized usage data, and whether usage access is pending.
 * [POS]: Pure logic for the composer's adaptive context-and-usage ring and verdict-first popover.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { type LimitPoolWindow, remainingPercent } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

import {
  resolveThreadDetailsLimits,
  type ThreadDetailsLimits,
} from "~/components/chat/ThreadDetailsUsage.logic";

export type UsageRingTone = "error" | "warning" | null;
export type UsageRingDriver = "context" | "usage";

export type UsageRingVerdictKind =
  | "error-both"
  | "error-context"
  | "error-usage"
  | "warning-both"
  | "warning-context"
  | "warning-usage"
  | "healthy-both"
  | "healthy-context-only"
  | "healthy-usage-only"
  | "usage-access";

export type ComposerUsageLimitsDisplay =
  | { readonly kind: "instance"; readonly windows: readonly ServerProviderUsageWindow[] }
  | { readonly kind: "pool"; readonly windows: readonly LimitPoolWindow[] }
  | { readonly kind: "unavailable"; readonly limits: ServerProviderUsageLimits }
  | { readonly kind: "access" };

export interface ComposerUsageRingState {
  readonly ring: {
    readonly driver: UsageRingDriver;
    readonly fillPercent: number;
    readonly tone: UsageRingTone;
  };
  readonly verdict: {
    readonly kind: UsageRingVerdictKind;
    readonly tone: UsageRingTone;
  };
  /** The agent can report limits once the user allows Bottega to read them. */
  readonly needsUsageAccess: boolean;
  readonly contextPercent: number | null;
  readonly minUsageRemainingPercent: number | null;
  readonly usage: ComposerUsageLimitsDisplay | null;
}

const CONTEXT_WARNING_PERCENT = 70;
const CONTEXT_ERROR_PERCENT = 85;
const USAGE_WARNING_LEFT_PERCENT = 20;
const USAGE_ERROR_LEFT_PERCENT = 10;

export function contextUsageTone(usedPercent: number): UsageRingTone {
  if (usedPercent >= CONTEXT_ERROR_PERCENT) return "error";
  if (usedPercent >= CONTEXT_WARNING_PERCENT) return "warning";
  return null;
}

export function usageRemainingTone(leftPercent: number): UsageRingTone {
  if (leftPercent <= USAGE_ERROR_LEFT_PERCENT) return "error";
  if (leftPercent <= USAGE_WARNING_LEFT_PERCENT) return "warning";
  return null;
}

function toneSeverity(tone: UsageRingTone): number {
  if (tone === "error") return 2;
  if (tone === "warning") return 1;
  return 0;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function normalizeUsageDisplay(resolved: ThreadDetailsLimits | null): {
  readonly display: ComposerUsageLimitsDisplay | null;
  readonly minRemainingPercent: number | null;
} {
  if (!resolved) return { display: null, minRemainingPercent: null };
  if (resolved.kind === "instance" && resolved.limits.needsUsageAccess) {
    return { display: { kind: "access" }, minRemainingPercent: null };
  }
  if (resolved.kind === "pool") {
    if (resolved.windows.length === 0) return { display: null, minRemainingPercent: null };
    const minRemainingPercent = Math.min(
      ...resolved.windows.map((window) => clampPercent(window.remainingPercent)),
    );
    return {
      display: { kind: "pool", windows: resolved.windows },
      minRemainingPercent,
    };
  }
  const notice = limitsNotice(resolved.limits);
  if (notice !== null) {
    // Unsupported accounts have no subscription quota; hide the usage block rather than showing noise.
    if (resolved.limits.unavailable?.reason === "unsupported") {
      return { display: null, minRemainingPercent: null };
    }
    return {
      display: { kind: "unavailable", limits: resolved.limits },
      minRemainingPercent: null,
    };
  }
  const minRemainingPercent = Math.min(
    ...resolved.limits.windows.map((window) => clampPercent(remainingPercent(window))),
  );
  return {
    display: { kind: "instance", windows: resolved.limits.windows },
    minRemainingPercent,
  };
}

function deriveVerdict(input: {
  readonly hasContext: boolean;
  readonly hasUsageWindows: boolean;
  readonly contextTone: UsageRingTone;
  readonly usageTone: UsageRingTone;
  readonly needsUsageAccess: boolean;
}): { readonly kind: UsageRingVerdictKind; readonly tone: UsageRingTone } {
  const { hasContext, hasUsageWindows, contextTone, usageTone } = input;
  if (contextTone === "error" && usageTone === "error") {
    return { kind: "error-both", tone: "error" };
  }
  if (contextTone === "error") return { kind: "error-context", tone: "error" };
  if (usageTone === "error") return { kind: "error-usage", tone: "error" };
  if (contextTone === "warning" && usageTone === "warning") {
    return { kind: "warning-both", tone: "warning" };
  }
  if (contextTone === "warning") return { kind: "warning-context", tone: "warning" };
  if (usageTone === "warning") return { kind: "warning-usage", tone: "warning" };
  if (input.needsUsageAccess) return { kind: "usage-access", tone: null };
  if (hasContext && hasUsageWindows) return { kind: "healthy-both", tone: null };
  if (hasContext) return { kind: "healthy-context-only", tone: null };
  return { kind: "healthy-usage-only", tone: null };
}

export function deriveComposerUsageRingState(input: {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly now: number;
}): ComposerUsageRingState | null {
  const resolved = resolveThreadDetailsLimits(
    input.providerInstanceId,
    input.model,
    input.providers,
    input.sources,
    input.now,
  );
  const { display: usage, minRemainingPercent } = normalizeUsageDisplay(resolved);
  const hasUsageWindows = minRemainingPercent !== null;
  const hasContext = input.contextWindow !== null;
  const needsUsageAccess = usage?.kind === "access";
  if (!hasContext && !hasUsageWindows && !needsUsageAccess) return null;

  const contextMax = input.contextWindow?.maxTokens ?? null;
  const contextPercent =
    input.contextWindow && contextMax !== null && contextMax > 0
      ? clampPercent((input.contextWindow.usedTokens / contextMax) * 100)
      : null;
  const usageConsumedPercent =
    minRemainingPercent !== null ? clampPercent(100 - minRemainingPercent) : null;

  const contextTone = contextPercent !== null ? contextUsageTone(contextPercent) : null;
  const usageTone = minRemainingPercent !== null ? usageRemainingTone(minRemainingPercent) : null;

  const ring = pickRingMetric({
    contextPercent,
    contextTone,
    usageConsumedPercent,
    usageTone,
  });

  return {
    ring,
    verdict: deriveVerdict({
      hasContext,
      hasUsageWindows,
      contextTone,
      usageTone,
      needsUsageAccess,
    }),
    needsUsageAccess,
    contextPercent,
    minUsageRemainingPercent: minRemainingPercent,
    usage,
  };
}

function pickRingMetric(input: {
  readonly contextPercent: number | null;
  readonly contextTone: UsageRingTone;
  readonly usageConsumedPercent: number | null;
  readonly usageTone: UsageRingTone;
}): ComposerUsageRingState["ring"] {
  const { contextPercent, contextTone, usageConsumedPercent, usageTone } = input;
  if (contextPercent !== null && usageConsumedPercent !== null) {
    const contextRank = toneSeverity(contextTone);
    const usageRank = toneSeverity(usageTone);
    if (
      contextRank > usageRank ||
      (contextRank === usageRank && contextPercent >= usageConsumedPercent)
    ) {
      return { driver: "context", fillPercent: contextPercent, tone: contextTone };
    }
    return { driver: "usage", fillPercent: usageConsumedPercent, tone: usageTone };
  }
  if (usageConsumedPercent !== null) {
    return { driver: "usage", fillPercent: usageConsumedPercent, tone: usageTone };
  }
  return {
    driver: "context",
    fillPercent: contextPercent ?? 0,
    tone: contextTone,
  };
}
