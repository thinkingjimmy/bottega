/**
 * [INPUT]: Pure sidebar usage ring derivation and formatting helpers from sidebarUsageRings.logic.
 * [OUTPUT]: Unit tests covering provider pooling, ordering, tightest window selection, tone thresholds, pending usage-access derivation, overflow slicing, and footer capacity.
 * [POS]: Unit test suite for apps/web/src/bottega/usage/sidebarUsageRings.logic.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveCheckedAtAge,
  derivePendingSidebarUsageAccess,
  deriveSidebarUsageAgents,
  formatCompactPlanLabel,
  maxVisibleSidebarRings,
  partitionSidebarUsageRings,
  type SidebarPendingUsagePresentations,
} from "./sidebarUsageRings.logic";

const NOW = Date.parse("2026-12-08T10:00:00.000Z");

function makeProvider(input: {
  readonly id: string;
  readonly driver: string;
  readonly displayName?: string;
  readonly plan?: string;
  readonly checkedAt?: string;
  readonly enabled?: boolean;
  readonly installed?: boolean;
  readonly availability?: "available" | "unavailable";
  readonly needsUsageAccess?: boolean;
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly kind: "session" | "weekly" | "monthly" | "credits";
    readonly label: string;
    readonly usedPercent: number;
    readonly resetsAt?: string;
  }>;
}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(input.id),
    driver: ProviderDriverKind.make(input.driver),
    displayName: input.displayName,
    enabled: input.enabled ?? true,
    installed: input.installed ?? true,
    availability: input.availability ?? "available",
    status: "ready",
    auth: {
      status: "authenticated",
      label: input.plan,
    },
    usageLimits: {
      checkedAt: input.checkedAt ?? "2026-12-08T09:56:00.000Z",
      ...(input.needsUsageAccess ? { needsUsageAccess: true } : {}),
      windows: input.windows,
    },
  } as unknown as ServerProvider;
}

function makePresentations(providers: readonly ServerProvider[]): LimitPresentations {
  return new Map([
    [
      EnvironmentId.make("local"),
      {
        entry: { target: { label: "Local" } },
        serverConfig: { providers },
      },
    ],
  ]);
}

describe("sidebarUsageRings.logic", () => {
  it("normalizes compact subscription plan labels", () => {
    expect(formatCompactPlanLabel("ChatGPT Plus Subscription")).toBe("Plus");
    expect(formatCompactPlanLabel("Ultra")).toBe("Ultra");
    expect(formatCompactPlanLabel("   ")).toBeNull();
    expect(formatCompactPlanLabel(undefined)).toBeNull();
  });

  it("derives ordered per-agent entries using the tightest remaining window and tone thresholds", () => {
    const presentations = makePresentations([
      makeProvider({
        id: "cursor-1",
        driver: "cursor",
        plan: "Super",
        windows: [
          {
            id: "monthly",
            kind: "monthly",
            label: "Monthly",
            usedPercent: 95,
            resetsAt: "2026-12-12T17:00:00.000Z",
          },
        ],
      }),
      makeProvider({
        id: "claude-1",
        driver: "claudeAgent",
        plan: "Ultra",
        windows: [
          {
            id: "session",
            kind: "session",
            label: "5h",
            usedPercent: 20,
            resetsAt: "2026-12-08T14:00:00.000Z",
          },
          {
            id: "weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 34,
            resetsAt: "2026-12-14T02:00:00.000Z",
          },
        ],
      }),
      makeProvider({
        id: "codex-1",
        driver: "codex",
        plan: "ChatGPT Pro Subscription",
        windows: [
          {
            id: "weekly",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 87,
            resetsAt: "2026-12-14T15:00:00.000Z",
          },
        ],
      }),
    ]);

    const entries = deriveSidebarUsageAgents(presentations, NOW);
    expect(entries.map((entry) => entry.driver)).toEqual(["codex", "claudeAgent", "cursor"]);

    expect(entries[0]).toMatchObject({
      driver: "codex",
      plan: "Pro",
      minRemainingPercent: 13,
      tone: "warning",
    });
    expect(entries[1]).toMatchObject({
      driver: "claudeAgent",
      plan: "Ultra",
      minRemainingPercent: 66,
      tone: null,
      primaryResetAt: Date.parse("2026-12-14T02:00:00.000Z"),
    });
    expect(entries[2]).toMatchObject({
      driver: "cursor",
      plan: "Super",
      minRemainingPercent: 5,
      tone: "error",
    });
  });

  it("ignores providers with no displayable usage windows", () => {
    const presentations = makePresentations([
      makeProvider({
        id: "empty-codex",
        driver: "codex",
        windows: [],
      }),
    ]);

    expect(deriveSidebarUsageAgents(presentations, NOW)).toEqual([]);
  });

  it("collects and orders unanswered pending usage-access prompts across environments while ignoring unavailable and already-answered providers", () => {
    const presentations: SidebarPendingUsagePresentations = new Map([
      [
        EnvironmentId.make("remote"),
        {
          entry: { target: { label: "Work Mac" } },
          serverConfig: {
            settings: {
              providerInstances: {
                antigravity: {
                  driver: ProviderDriverKind.make("antigravity"),
                  usageAccess: "denied",
                },
              },
            },
            providers: [
              makeProvider({
                id: "cursor",
                driver: "cursor",
                displayName: "Cursor",
                needsUsageAccess: true,
                windows: [],
              }),
              // Providers such as Antigravity keep reporting needsUsageAccess after a denial;
              // once saved as denied, they must no longer trigger the blue dot or prompt.
              makeProvider({
                id: "antigravity",
                driver: "antigravity",
                displayName: "Antigravity",
                needsUsageAccess: true,
                windows: [],
              }),
              makeProvider({
                id: "disabled-claude",
                driver: "claudeAgent",
                displayName: "Disabled Claude",
                enabled: false,
                needsUsageAccess: true,
                windows: [],
              }),
              makeProvider({
                id: "unavailable-codex",
                driver: "codex",
                displayName: "Unavailable Codex",
                availability: "unavailable",
                needsUsageAccess: true,
                windows: [],
              }),
            ],
          },
        },
      ],
      [
        EnvironmentId.make("local"),
        {
          entry: { target: { label: "Local" } },
          serverConfig: {
            settings: {
              providerInstances: {
                opencode: {
                  driver: ProviderDriverKind.make("opencode"),
                  usageAccess: "allowed",
                },
              },
            },
            providers: [
              makeProvider({
                id: "codex",
                driver: "codex",
                displayName: "Codex",
                needsUsageAccess: true,
                windows: [],
              }),
              makeProvider({
                id: "opencode",
                driver: "opencode",
                displayName: "OpenCode",
                needsUsageAccess: true,
                windows: [],
              }),
              makeProvider({
                id: "claudeAgent",
                driver: "claudeAgent",
                displayName: "Claude",
                windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 30 }],
              }),
            ],
          },
        },
      ],
    ]);

    expect(derivePendingSidebarUsageAccess(presentations)).toEqual([
      {
        environmentId: EnvironmentId.make("local"),
        environmentLabel: "Local",
        instanceId: ProviderInstanceId.make("codex"),
        driver: ProviderDriverKind.make("codex"),
        label: "Codex",
      },
      {
        environmentId: EnvironmentId.make("remote"),
        environmentLabel: "Work Mac",
        instanceId: ProviderInstanceId.make("cursor"),
        driver: ProviderDriverKind.make("cursor"),
        label: "Cursor",
      },
    ]);
  });

  it("partitions inline rings cleanly with overflow badge count above maxVisible", () => {
    const fakeEntries = Array.from({ length: 6 }, (_, index) => ({
      driver: `agent-${index}` as ServerProvider["driver"],
    })) as unknown as ReturnType<typeof deriveSidebarUsageAgents>;

    const partitioned = partitionSidebarUsageRings(fakeEntries, 4);
    expect(partitioned.visible).toHaveLength(4);
    expect(partitioned.overflowCount).toBe(2);

    const noOverflow = partitionSidebarUsageRings(fakeEntries.slice(0, 3), 4);
    expect(noOverflow.visible).toHaveLength(3);
    expect(noOverflow.overflowCount).toBe(0);
  });

  it("computes inline ring capacity from footer width while reserving space for Settings, Undo, and Updates", () => {
    // At minimum 208px sidebar width (192px inner footer), 3 S2 rings fit inline with no overflow,
    // while 5 agents shrink to 2 rings + +3 overflow.
    expect(maxVisibleSidebarRings(192, 3)).toBe(3);
    expect(maxVisibleSidebarRings(192, 5)).toBe(2);
    // At default 256px sidebar width (240px inner footer), 4 agents fit inline with no overflow.
    expect(maxVisibleSidebarRings(240, 4)).toBe(4);
    // With 5 agents at 240px inner footer, 3 rings + +2 overflow fit cleanly.
    expect(maxVisibleSidebarRings(240, 5)).toBe(3);
    // Wide footer caps at 4 inline rings.
    expect(maxVisibleSidebarRings(320, 6)).toBe(4);
    // Very narrow width always keeps at least 1 ring visible.
    expect(maxVisibleSidebarRings(120, 4)).toBe(1);
  });

  it("formats checked-at freshness", () => {
    expect(deriveCheckedAtAge(null, NOW)).toBeNull();
    expect(deriveCheckedAtAge(NOW - 30_000, NOW)).toEqual({ kind: "just-now" });
    expect(deriveCheckedAtAge(NOW - 4 * 60_000, NOW)).toEqual({
      kind: "duration",
      ms: 4 * 60_000,
    });
  });
});
