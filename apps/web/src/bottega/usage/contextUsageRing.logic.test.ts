/**
 * [INPUT]: Pure context usage ring state derivation helpers and provider usage fixtures.
 * [OUTPUT]: Unit tests covering ring urgency selection, verdict logic, and missing-data edge cases.
 * [POS]: Verifies failure modes for the composer adaptive usage ring before rendering.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import {
  contextUsageTone,
  deriveComposerUsageRingState,
  usageRemainingTone,
} from "./contextUsageRing.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const instanceId = ProviderInstanceId.make("claudeAgent");

function makeContext(
  usedTokens: number,
  maxTokens: number | null = 200_000,
  autoCompactThreshold: number | null = 170_000,
): ContextWindowSnapshot {
  const usedPercentage = maxTokens && maxTokens > 0 ? (usedTokens / maxTokens) * 100 : null;
  return {
    usedTokens,
    maxTokens,
    autoCompactThreshold,
    remainingTokens: maxTokens !== null ? Math.max(0, maxTokens - usedTokens) : null,
    usedPercentage,
    remainingPercentage: usedPercentage !== null ? Math.max(0, 100 - usedPercentage) : null,
    updatedAt: checkedAt,
  };
}

function makeProvider(usageLimits: ServerProviderUsageLimits | undefined): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    ...(usageLimits ? { usageLimits } : {}),
  };
}

function makeLimits(
  windows: readonly { readonly id: string; readonly label: string; readonly usedPercent: number }[],
): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: windows.map((window) => ({
      id: window.id,
      kind: "session",
      label: window.label,
      usedPercent: window.usedPercent,
      windowDurationMins: 300,
      resetsAt: "2026-10-30T14:13:00.000Z",
    })),
  };
}

describe("contextUsageTone and usageRemainingTone", () => {
  it("classifies context thresholds at 70% warning and 85% error", () => {
    expect(contextUsageTone(0)).toBeNull();
    expect(contextUsageTone(69.9)).toBeNull();
    expect(contextUsageTone(70)).toBe("warning");
    expect(contextUsageTone(84.9)).toBe("warning");
    expect(contextUsageTone(85)).toBe("error");
    expect(contextUsageTone(100)).toBe("error");
  });

  it("classifies usage remaining thresholds at 20% warning and 10% error", () => {
    expect(usageRemainingTone(21)).toBeNull();
    expect(usageRemainingTone(20)).toBe("warning");
    expect(usageRemainingTone(11)).toBe("warning");
    expect(usageRemainingTone(10)).toBe("error");
    expect(usageRemainingTone(0)).toBe("error");
  });
});

describe("deriveComposerUsageRingState", () => {
  it("returns null when neither context window nor readable usage limits exist", () => {
    const unsupported: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported" },
    };
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(unsupported)],
      sources: [],
      contextWindow: null,
      now,
    });
    expect(state).toBeNull();
  });

  it("hides unsupported usage notice while still rendering context-only state for BYOK providers", () => {
    const unsupported: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported" },
    };
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(unsupported)],
      sources: [],
      contextWindow: makeContext(88_000, 200_000),
      now,
    });
    expect(state).not.toBeNull();
    expect(state?.ring).toEqual({
      driver: "context",
      fillPercent: 44,
      tone: null,
    });
    expect(state?.usage).toBeNull();
    expect(state?.verdict.kind).toBe("healthy-context-only");
  });

  it("keeps a probeFailed usage notice when context is present so the error stays visible", () => {
    const failed: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "probeFailed" },
    };
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(failed)],
      sources: [],
      contextWindow: makeContext(40_000, 200_000),
      now,
    });
    expect(state?.usage?.kind).toBe("unavailable");
  });

  it("asks for usage access instead of hiding the limits the agent cannot read yet", () => {
    const needsAccess: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      needsUsageAccess: true,
    };
    const withContext = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(needsAccess)],
      sources: [],
      contextWindow: makeContext(40_000, 200_000),
      now,
    });
    expect(withContext?.usage).toEqual({ kind: "access" });
    expect(withContext?.needsUsageAccess).toBe(true);
    expect(withContext?.verdict).toEqual({ kind: "usage-access", tone: null });
    expect(withContext?.ring.driver).toBe("context");

    // A new thread with no context yet still shows the ring so the request can be answered.
    const withoutContext = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(needsAccess)],
      sources: [],
      contextWindow: null,
      now,
    });
    expect(withoutContext?.needsUsageAccess).toBe(true);
    expect(withoutContext?.ring.fillPercent).toBe(0);

    // A warning still outranks the request.
    const warning = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(needsAccess)],
      sources: [],
      contextWindow: makeContext(150_000, 200_000),
      now,
    });
    expect(warning?.verdict.kind).toBe("warning-context");
  });

  it("renders usage-only state on a new draft thread before any context tokens exist", () => {
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(
          makeLimits([
            { id: "five_hour", label: "5-hour", usedPercent: 38 },
            { id: "weekly", label: "Weekly", usedPercent: 19 },
          ]),
        ),
      ],
      sources: [],
      contextWindow: null,
      now,
    });
    expect(state).not.toBeNull();
    expect(state?.ring).toEqual({
      driver: "usage",
      fillPercent: 38,
      tone: null,
    });
    expect(state?.minUsageRemainingPercent).toBe(62);
    expect(state?.verdict.kind).toBe("healthy-usage-only");
  });

  it("falls back to usage when context window has usedTokens but no maxTokens", () => {
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 84 }])),
      ],
      sources: [],
      contextWindow: makeContext(12_000, null, null),
      now,
    });
    expect(state?.contextPercent).toBeNull();
    expect(state?.ring).toEqual({
      driver: "usage",
      fillPercent: 84,
      tone: "warning",
    });
  });

  it("keeps the ring visible at 0% fill when only indeterminate context tokens exist", () => {
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(undefined)],
      sources: [],
      contextWindow: makeContext(12_000, null, null),
      now,
    });
    expect(state?.ring).toEqual({
      driver: "context",
      fillPercent: 0,
      tone: null,
    });
    expect(state?.verdict.kind).toBe("healthy-context-only");
  });

  it("prioritizes higher severity over raw percentage so a warning context beats a neutral usage percentage", () => {
    // Context at 75% is warning (>= 70%), while usage at 78% consumed (22% left) is still neutral (> 20%).
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 78 }])),
      ],
      sources: [],
      contextWindow: makeContext(150_000, 200_000),
      now,
    });
    expect(state?.ring).toEqual({
      driver: "context",
      fillPercent: 75,
      tone: "warning",
    });
    expect(state?.verdict.kind).toBe("warning-context");
  });

  it("prioritizes error context over warning usage even if usage consumed percent is slightly higher", () => {
    // Context at 86% is error (>= 85%), while usage at 88% consumed (12% left) is warning (11-20% left).
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 88 }])),
      ],
      sources: [],
      contextWindow: makeContext(172_000, 200_000),
      now,
    });
    expect(state?.ring).toEqual({
      driver: "context",
      fillPercent: 86,
      tone: "error",
    });
    expect(state?.verdict.kind).toBe("error-context");
  });

  it("switches to usage when usage is tighter in the same or higher severity band", () => {
    // Context 44% (neutral) vs usage 86% consumed / 14% left (warning).
    const warningUsage = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(
          makeLimits([
            { id: "five_hour", label: "5-hour", usedPercent: 86 },
            { id: "weekly", label: "Weekly", usedPercent: 52 },
          ]),
        ),
      ],
      sources: [],
      contextWindow: makeContext(88_000, 200_000),
      now,
    });
    expect(warningUsage?.ring).toEqual({
      driver: "usage",
      fillPercent: 86,
      tone: "warning",
    });
    expect(warningUsage?.verdict.kind).toBe("warning-usage");

    // Both critical: context 91% (error) vs usage 92% consumed / 8% left (error).
    const bothCritical = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 92 }])),
      ],
      sources: [],
      contextWindow: makeContext(182_000, 200_000),
      now,
    });
    expect(bothCritical?.ring).toEqual({
      driver: "usage",
      fillPercent: 92,
      tone: "error",
    });
    expect(bothCritical?.verdict.kind).toBe("error-both");
  });

  it("reports warning-both verdict when both context and usage are in warning state", () => {
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [
        makeProvider(makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 82 }])),
      ],
      sources: [],
      contextWindow: makeContext(150_000, 200_000),
      now,
    });
    expect(state?.verdict.kind).toBe("warning-both");
    expect(state?.verdict.tone).toBe("warning");
  });

  it("clamps overflow context usage above 100% cleanly", () => {
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [makeProvider(undefined)],
      sources: [],
      contextWindow: makeContext(240_000, 200_000),
      now,
    });
    expect(state?.contextPercent).toBe(100);
    expect(state?.ring).toEqual({
      driver: "context",
      fillPercent: 100,
      tone: "error",
    });
  });

  it("reads pooled hub limits when the instance itself has unsupported limits", () => {
    const unsupported: ServerProviderUsageLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported" },
    };
    const hubProvider: ServerProvider = {
      ...makeProvider(unsupported),
      auth: {
        status: "authenticated",
        type: "customEndpoint",
        label: "Custom API endpoint",
        endpoint: "http://127.0.0.1:8317",
      },
    };
    const source: UsageLimitSourceSnapshot = {
      id: UsageLimitSourceId.make("Hub"),
      kind: "cliproxy",
      label: "Hub",
      origin: "http://127.0.0.1:8317",
      checkedAt,
      accounts: [
        {
          id: "a.json",
          driver: claude,
          models: ["claude-opus-4-5"],
          usageLimits: makeLimits([{ id: "five_hour", label: "5-hour", usedPercent: 90 }]),
        },
      ],
    };
    const state = deriveComposerUsageRingState({
      providerInstanceId: instanceId,
      model: "claude-opus-4-5",
      providers: [hubProvider],
      sources: [source],
      contextWindow: makeContext(40_000, 200_000),
      now,
    });
    expect(state?.usage?.kind).toBe("pool");
    expect(state?.ring).toEqual({
      driver: "usage",
      fillPercent: 90,
      tone: "error",
    });
  });
});
