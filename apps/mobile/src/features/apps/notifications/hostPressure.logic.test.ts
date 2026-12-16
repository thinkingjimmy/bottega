/**
 * [INPUT]: Single-machine and multi-machine host pressure fixtures.
 * [OUTPUT]: Unit test coverage for top banner summaries, sheet titles, and severity badges.
 * [POS]: Ensures host pressure banner consolidation and disk/CPU/memory messaging stay accurate.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, HostPressure } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  hostPressureBannerSummary,
  hostPressureKindBadge,
  hostPressureKindExplanation,
  hostPressureSheetTitle,
  type StrainedHost,
} from "./hostPressure.logic";

function pressure(overrides: Partial<HostPressure> = {}): HostPressure {
  return {
    memory: "none",
    cpu: "none",
    io: "none",
    disk: "none",
    diskFreeBytes: null,
    heaviestAgents: [],
    severeSince: {},
    ...overrides,
  };
}

function strainedHost(overrides: Partial<StrainedHost> = {}): StrainedHost {
  return {
    environmentId: "env-1" as EnvironmentId,
    label: "Work Laptop",
    pressure: pressure({ cpu: "severe" }),
    kinds: ["cpu"],
    canForceStop: true,
    ...overrides,
  };
}

describe("hostPressureBannerSummary", () => {
  it("formats a single overloaded host with concise subtitle and no count badge", () => {
    const entry = strainedHost();
    expect(hostPressureBannerSummary([entry])).toEqual({
      title: "Work Laptop is overloaded",
      subtitle: "Waiting on free CPU, so agents run slowly.",
      badgeCount: null,
    });
    expect(hostPressureSheetTitle([entry])).toBe("Device load alert");
  });

  it("includes free disk space in both single-host subtitle and severity badge", () => {
    const diskPressure = pressure({ disk: "severe", diskFreeBytes: 1_900_000_000 });
    const entry = strainedHost({ kinds: ["disk"], pressure: diskPressure });

    expect(hostPressureBannerSummary([entry])).toEqual({
      title: "Work Laptop is almost out of disk space",
      subtitle: "1.8 GB left; remove unused worktrees.",
      badgeCount: null,
    });
    expect(hostPressureKindBadge("disk", diskPressure)).toBe("1.8 GB left");
  });

  it("consolidates multiple strained hosts into one banner with a numeric count badge", () => {
    const strained = [
      strainedHost({
        environmentId: "env-1" as EnvironmentId,
        label: "MacBook Pro",
        kinds: ["cpu"],
      }),
      strainedHost({
        environmentId: "env-2" as EnvironmentId,
        label: "Mac mini",
        kinds: ["disk"],
        pressure: pressure({ disk: "severe", diskFreeBytes: 1_900_000_000 }),
      }),
    ];

    expect(hostPressureBannerSummary(strained)).toEqual({
      title: "2 machines need attention",
      subtitle: "MacBook Pro · Mac mini",
      badgeCount: 2,
    });
    expect(hostPressureSheetTitle(strained)).toBe("2 machines need attention");
  });

  it("uses macOS agent memory breakdown copy in the sheet explanation when macOSMemory is present", () => {
    expect(
      hostPressureKindExplanation(
        "memory",
        pressure({
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: 9_000_000_000 },
        }),
      ),
    ).toBe(
      "Local agents and their tools use about 8.4 GB. macOS can include this in Bottega’s memory total.",
    );

    expect(
      hostPressureKindExplanation(
        "memory",
        pressure({
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: null },
        }),
      ),
    ).toBe("macOS can include local agents and their tools in Bottega’s memory total.");

    expect(hostPressureKindExplanation("memory", pressure({ memory: "severe" }))).toBe(
      "Agents keep waiting while the system frees up memory, so they may stop responding. Stopping the largest agent helps the rest.",
    );
  });
});
