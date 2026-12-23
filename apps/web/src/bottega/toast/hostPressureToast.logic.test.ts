/**
 * [INPUT]: Synthetic host pressure snapshots, dismissals, and route paths.
 * [OUTPUT]: Unit tests for alertable memory/disk filtering, settings-scope targeting, copy/action selection, and dismissal rules.
 * [POS]: Fast pure-logic coverage for HostPressureToastCoordinator.
 * [PROTOCOL]: Update this header when making changes.
 */
import { hideHostPressure } from "@t3tools/client-runtime/host-pressure-dismissals";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { CALM_HOST_PRESSURE, type HostPressure } from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "vite-plus/test";

import {
  resolveHostPressureToastModel,
  type HostPressureMachineInput,
} from "./hostPressureToast.logic";

const macMini = EnvironmentId.make("env-mac-mini");
const linuxBox = EnvironmentId.make("env-linux-01");

function makePressure(overrides: Partial<HostPressure> = {}): HostPressure {
  return {
    ...CALM_HOST_PRESSURE,
    ...overrides,
  };
}

function makeMachine(
  environmentId: EnvironmentId,
  label: string,
  pressure: Partial<HostPressure> | undefined,
  connected = true,
): HostPressureMachineInput {
  return {
    environmentId,
    label,
    connected,
    pressure: pressure === undefined ? undefined : makePressure(pressure),
  };
}

describe("resolveHostPressureToastModel", () => {
  it("ignores CPU and I/O overload, disconnected machines, and /welcome", () => {
    expect(
      resolveHostPressureToastModel({
        machines: [
          makeMachine(macMini, "Mac mini", { cpu: "severe", io: "severe" }),
          makeMachine(linuxBox, "Linux", { memory: "severe", disk: "severe" }, false),
        ],
        dismissals: [],
        nowMs: 10_000,
        pathname: "/",
      }),
    ).toBeNull();

    expect(
      resolveHostPressureToastModel({
        machines: [
          makeMachine(macMini, "Mac mini", { disk: "severe", diskFreeBytes: 2_000_000_000 }),
        ],
        dismissals: [],
        nowMs: 10_000,
        pathname: "/welcome",
      }),
    ).toBeNull();
  });

  it("builds a scoped disk warning with Worktrees settings action and excludes CPU-ranked agents when memory is calm", () => {
    const cpuAgent = {
      threadId: ThreadId.make("t-cpu"),
      agent: "claude",
      memoryBytes: 512_000_000,
      cpuCores: 4,
    };
    const model = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", {
          disk: "severe",
          cpu: "severe",
          diskFreeBytes: 4_200_000_000,
          heaviestAgents: [cpuAgent],
          severeSince: { disk: 1_000, cpu: 1_000 },
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });

    expect(model).not.toBeNull();
    expect(model?.title).toBe("Mac mini is almost out of disk space");
    expect(model?.descriptions).toHaveLength(1);
    expect(model?.descriptions[0]).toContain("left where Bottega keeps its data and worktrees.");
    expect(model?.actionKind).toBe("worktrees");
    expect(model?.actionLabel).toBe("Worktrees");
    expect(model?.diskActionMachineId).toBe(macMini);
    expect(model?.hasExpandableDetails).toBe(false);
    expect(model?.strained[0]?.kinds).toEqual(["disk"]);
    expect(model?.strained[0]?.memoryAgents).toEqual([]);
    expect(model?.canHideUntilClear).toBe(true);

    // Falls back to Maintenance when worktrees settings are hidden.
    const hiddenModel = resolveHostPressureToastModel({
      machines: [makeMachine(macMini, "Mac mini", { disk: "severe", diskFreeBytes: null })],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
      worktreesHidden: true,
    });
    expect(hiddenModel?.actionKind).toBe("maintenance");
    expect(hiddenModel?.actionLabel).toBe("Maintenance");
    expect(hiddenModel?.diskActionMachineId).toBe(macMini);
    expect(hiddenModel?.descriptions).toEqual([
      "Agents fail once the disk is full. Remove worktrees you no longer need.",
    ]);
  });

  it("tailors single-machine memory copy and expandability based on heaviestAgents presence", () => {
    // macOS: no cgroup agent attribution -> concise copy and no empty expandable section.
    const macModel = resolveHostPressureToastModel({
      machines: [makeMachine(macMini, "Mac mini", { memory: "severe", heaviestAgents: [] })],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(macModel?.title).toBe("Mac mini is low on memory");
    expect(macModel?.descriptions).toEqual([
      "Agents keep waiting while the system frees up memory.",
    ]);
    expect(macModel?.actionKind).toBeNull();
    expect(macModel?.diskActionMachineId).toBeNull();
    expect(macModel?.hasExpandableDetails).toBe(false);

    // Linux: cgroup agents present -> mentions stopping largest agent and enables expandable details.
    const linuxModel = resolveHostPressureToastModel({
      machines: [
        makeMachine(linuxBox, "prod-linux-01", {
          memory: "severe",
          heaviestAgents: [
            {
              threadId: ThreadId.make("t-1"),
              agent: "codex",
              memoryBytes: 6_400_000_000,
              cpuCores: 1.5,
            },
          ],
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(linuxModel?.descriptions).toEqual([
      "Agents keep waiting while the system frees up memory, so they may stop responding. Stopping the largest agent helps the rest.",
    ]);
    expect(linuxModel?.hasExpandableDetails).toBe(true);
    expect(linuxModel?.strained[0]?.memoryAgents).toHaveLength(1);
  });

  it("combines memory and disk on one machine and scopes multi-machine settings links correctly", () => {
    const dualModel = resolveHostPressureToastModel({
      machines: [
        makeMachine(linuxBox, "prod-linux-01", {
          memory: "severe",
          disk: "severe",
          diskFreeBytes: 1_500_000_000,
          heaviestAgents: [
            {
              threadId: ThreadId.make("t-1"),
              agent: "claude",
              memoryBytes: 4_000_000_000,
              cpuCores: 2,
            },
          ],
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(dualModel?.title).toBe("prod-linux-01 is low on memory");
    expect(dualModel?.descriptions).toHaveLength(2);
    expect(dualModel?.actionKind).toBe("worktrees");
    expect(dualModel?.diskActionMachineId).toBe(linuxBox);
    expect(dualModel?.hasExpandableDetails).toBe(true);

    // Mixed machines with only one disk-strained machine -> scopes Worktrees settings to that machine.
    const multiMixed = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", { disk: "severe", diskFreeBytes: 2_000_000_000 }),
        makeMachine(linuxBox, "prod-linux-01", { memory: "severe" }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(multiMixed?.title).toBe("2 machines need attention");
    expect(multiMixed?.descriptions).toEqual(["Mac mini, prod-linux-01"]);
    expect(multiMixed?.actionKind).toBe("worktrees");
    expect(multiMixed?.diskActionMachineId).toBe(macMini);
    expect(multiMixed?.hasExpandableDetails).toBe(true);

    // Two machines both low on disk -> resets settings scope to all machines (null).
    const multiDisk = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", { disk: "severe", diskFreeBytes: 2_000_000_000 }),
        makeMachine(linuxBox, "prod-linux-01", { disk: "severe", diskFreeBytes: 1_000_000_000 }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(multiDisk?.title).toBe("2 machines are almost out of disk space");
    expect(multiDisk?.actionKind).toBe("worktrees");
    expect(multiDisk?.diskActionMachineId).toBeNull();

    // Multi-machine memory only -> specific memory title and no disk action.
    const multiMemory = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", { memory: "severe" }),
        makeMachine(linuxBox, "prod-linux-01", { memory: "severe" }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(multiMemory?.title).toBe("2 machines are low on memory");
    expect(multiMemory?.actionKind).toBeNull();
    expect(multiMemory?.diskActionMachineId).toBeNull();
    expect(multiMemory?.hasExpandableDetails).toBe(true);
  });

  it("honors untilClear episode dismissals and re-alerts on a new episode", () => {
    const firstEpisode = [
      makeMachine(macMini, "Mac mini", {
        disk: "severe",
        diskFreeBytes: 2_000_000_000,
        severeSince: { disk: 1_000 },
      }),
    ];
    const initial = resolveHostPressureToastModel({
      machines: firstEpisode,
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(initial).not.toBeNull();

    const dismissals = hideHostPressure([], initial!.strained, "untilClear", 10_000);
    expect(
      resolveHostPressureToastModel({
        machines: firstEpisode,
        dismissals,
        nowMs: 60_000,
        pathname: "/",
      }),
    ).toBeNull();

    const nextEpisode = [
      makeMachine(macMini, "Mac mini", {
        disk: "severe",
        diskFreeBytes: 2_000_000_000,
        severeSince: { disk: 90_000 },
      }),
    ];
    expect(
      resolveHostPressureToastModel({
        machines: nextEpisode,
        dismissals,
        nowMs: 95_000,
        pathname: "/",
      }),
    ).not.toBeNull();
  });

  it("keeps renderedKey stable across cpuCores churn but updates on memoryBytes changes", () => {
    const baseAgent = {
      threadId: ThreadId.make("t-1"),
      agent: "codex",
      memoryBytes: 6_000_000_000,
      cpuCores: 1,
    };
    const m1 = resolveHostPressureToastModel({
      machines: [
        makeMachine(linuxBox, "Linux", {
          memory: "severe",
          heaviestAgents: [baseAgent],
          severeSince: { memory: 1_000 },
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    const m2 = resolveHostPressureToastModel({
      machines: [
        makeMachine(linuxBox, "Linux", {
          memory: "severe",
          heaviestAgents: [{ ...baseAgent, cpuCores: 3.5 }],
          severeSince: { memory: 1_000 },
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    const m3 = resolveHostPressureToastModel({
      machines: [
        makeMachine(linuxBox, "Linux", {
          memory: "severe",
          heaviestAgents: [{ ...baseAgent, memoryBytes: 7_000_000_000 }],
          severeSince: { memory: 1_000 },
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });

    expect(m1?.renderedKey).toBe(m2?.renderedKey);
    expect(m1?.renderedKey).not.toBe(m3?.renderedKey);
  });

  it("gates macOS memory warnings on the 8 GiB macOSMemory threshold, surfaces agent breakdown, and dismisses by macOSMemory episode", () => {
    // Below 8 GiB on macOS -> server sends macOSMemory: null, suppressing memory warnings.
    expect(
      resolveHostPressureToastModel({
        machines: [
          makeMachine(macMini, "Mac mini", {
            memory: "severe",
            macOSMemory: null,
            severeSince: { memory: 1_000 },
          }),
        ],
        dismissals: [],
        nowMs: 10_000,
        pathname: "/",
      }),
    ).toBeNull();

    // Above 8 GiB on macOS during elevated pressure -> triggers toast with macOSMemoryMessage and expandable agents.
    const macAgent = {
      threadId: ThreadId.make("t-mac"),
      agent: "claude",
      memoryBytes: 6_000_000_000,
      cpuCores: null,
    };
    const sharedAgent = {
      threadId: null,
      agent: "codex",
      memoryBytes: 3_000_000_000,
      cpuCores: null,
    };
    const elevated = [
      makeMachine(macMini, "Mac mini", {
        memory: "elevated",
        macOSMemory: { since: 5_000, agentBytes: 9_000_000_000 },
        heaviestAgents: [macAgent, sharedAgent],
        severeSince: {},
      }),
    ];
    const model = resolveHostPressureToastModel({
      machines: elevated,
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(model?.title).toBe("Mac mini is low on memory");
    expect(model?.descriptions).toEqual([
      "Local agents and their tools use about 8.38 GB. macOS can include this in Bottega’s memory total.",
    ]);
    expect(model?.hasExpandableDetails).toBe(true);
    expect(model?.strained[0]?.memoryAgents).toEqual([macAgent, sharedAgent]);
    expect(model?.canHideUntilClear).toBe(true);

    // Updating macOSMemory.agentBytes changes renderedKey so the toast updates in place.
    const updatedBytes = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", {
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: 10_000_000_000 },
          heaviestAgents: [macAgent, sharedAgent],
          severeSince: {},
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(updatedBytes?.renderedKey).not.toBe(model?.renderedKey);

    // Dismissal tracks macOSMemory.since and re-alerts on a new episode.
    const dismissals = hideHostPressure([], model!.strained, "untilClear", 10_000);
    expect(
      resolveHostPressureToastModel({
        machines: elevated,
        dismissals,
        nowMs: 20_000,
        pathname: "/",
      }),
    ).toBeNull();
    expect(
      resolveHostPressureToastModel({
        machines: [
          makeMachine(macMini, "Mac mini", {
            memory: "elevated",
            macOSMemory: { since: 90_000, agentBytes: 9_000_000_000 },
            heaviestAgents: [macAgent],
            severeSince: {},
          }),
        ],
        dismissals,
        nowMs: 95_000,
        pathname: "/",
      }),
    ).not.toBeNull();

    // Above 8 GiB on macOS with no attributed agents -> uses fallback macOS copy and hides details toggle.
    const noAgents = resolveHostPressureToastModel({
      machines: [
        makeMachine(macMini, "Mac mini", {
          memory: "elevated",
          macOSMemory: { since: 5_000, agentBytes: null },
          heaviestAgents: [],
          severeSince: {},
        }),
      ],
      dismissals: [],
      nowMs: 10_000,
      pathname: "/",
    });
    expect(noAgents?.descriptions).toEqual([
      "macOS can include local agents and their tools in Bottega’s memory total.",
    ]);
    expect(noAgents?.hasExpandableDetails).toBe(false);
  });
});
