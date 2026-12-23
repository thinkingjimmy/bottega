/**
 * [INPUT]: Single-machine and multi-machine host pressure fixtures.
 * [OUTPUT]: Unit test coverage for top banner summaries, sheet titles, and severity badges.
 * [POS]: Ensures host pressure banner consolidation and disk/CPU/memory messaging stay accurate.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostPressure } from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "vite-plus/test";

import {
  hostPressureBannerSummary,
  hostPressureKindBadge,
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
    canMove: true,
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
});
