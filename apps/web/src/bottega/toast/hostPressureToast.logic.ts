/**
 * [INPUT]: Connected host pressure snapshots, local dismissal records, active pathname, and localized message resolver.
 * [OUTPUT]: Pure alertable-pressure filtering (memory including macOS agent breakdown and disk) and toast model builder for PC bottom-right notifications.
 * [POS]: Drives HostPressureToastCoordinator so severe memory/disk warnings appear in Bottega's bottom-right toast slot while suppressing CPU/IO overload noise.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  canHideHostPressureUntilClear,
  type HostPressureDismissals,
  macOSMemoryMessage,
  shownHostPressureKinds,
} from "@t3tools/client-runtime/host-pressure-dismissals";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  HostPressure,
  HostPressureAgent,
  HostPressureKind,
} from "@t3tools/contracts/resourceTelemetry";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import { formatBytes } from "~/lib/formatBytes";

export const HOST_PRESSURE_DISMISSALS_KEY = "t3code:host-pressure-dismissals";

type AlertableHostPressureKind = "memory" | "disk";

export interface HostPressureMachineInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connected: boolean;
  readonly pressure: HostPressure | undefined;
}

export interface StrainedHostPressureMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly pressure: HostPressure;
  /** Alertable severe kinds (`memory`, `disk`) not hidden on this device, memory before disk. */
  readonly kinds: ReadonlyArray<AlertableHostPressureKind>;
  /** Heaviest agents when memory itself is severe; empty when only disk is severe. */
  readonly memoryAgents: ReadonlyArray<HostPressureAgent>;
}

export type HostPressureToastActionKind = "worktrees" | "maintenance" | null;

export interface HostPressureToastModel {
  readonly title: string;
  readonly descriptions: ReadonlyArray<string>;
  readonly actionKind: HostPressureToastActionKind;
  readonly actionLabel: string | null;
  /** Target machine for settings navigation when exactly one machine is low on disk; null resets to all machines. */
  readonly diskActionMachineId: EnvironmentId | null;
  readonly hasExpandableDetails: boolean;
  readonly strained: ReadonlyArray<StrainedHostPressureMachine>;
  readonly canHideUntilClear: boolean;
  readonly renderedKey: string;
}

function isAlertableHostPressureKind(kind: HostPressureKind): kind is AlertableHostPressureKind {
  return kind === "memory" || kind === "disk";
}

function collectAlertableHostPressureMachines(input: {
  readonly machines: ReadonlyArray<HostPressureMachineInput>;
  readonly dismissals: HostPressureDismissals;
  readonly nowMs: number;
}): ReadonlyArray<StrainedHostPressureMachine> {
  const strained: StrainedHostPressureMachine[] = [];
  for (const machine of input.machines) {
    if (!machine.connected || machine.pressure === undefined) continue;
    const kinds = shownHostPressureKinds(
      input.dismissals,
      { environmentId: machine.environmentId, pressure: machine.pressure },
      input.nowMs,
    ).filter(isAlertableHostPressureKind);
    if (kinds.length === 0) continue;
    strained.push({
      environmentId: machine.environmentId,
      label: machine.label,
      pressure: machine.pressure,
      kinds,
      memoryAgents: kinds.includes("memory") ? machine.pressure.heaviestAgents : [],
    });
  }
  return strained;
}

function singleMachineTitle(
  resolve: MessageResolver,
  kind: AlertableHostPressureKind,
  name: string,
): string {
  return kind === "memory"
    ? resolve(msg`${{ name }} is low on memory`)
    : resolve(msg`${{ name }} is almost out of disk space`);
}

function multiMachineTitle(
  resolve: MessageResolver,
  strained: ReadonlyArray<StrainedHostPressureMachine>,
): string {
  const count = strained.length;
  const allKinds = new Set<AlertableHostPressureKind>(strained.flatMap((entry) => entry.kinds));
  if (allKinds.size > 1) {
    return resolve(msg`${{ count }} machines need attention`);
  }
  return allKinds.has("memory")
    ? resolve(msg`${{ count }} machines are low on memory`)
    : resolve(msg`${{ count }} machines are almost out of disk space`);
}

function singleMachineDescriptions(
  resolve: MessageResolver,
  machine: StrainedHostPressureMachine,
): ReadonlyArray<string> {
  const lines: string[] = [];
  if (machine.kinds.includes("memory")) {
    lines.push(
      machine.pressure.macOSMemory
        ? resolve(macOSMemoryMessage(machine.pressure.macOSMemory, formatBytes))
        : machine.memoryAgents.length > 0
          ? resolve(
              msg(
                "Agents keep waiting while the system frees up memory, so they may stop responding. Stopping the largest agent helps the rest.",
              ),
            )
          : resolve(msg("Agents keep waiting while the system frees up memory.")),
    );
  }
  if (machine.kinds.includes("disk")) {
    lines.push(
      machine.pressure.diskFreeBytes === null
        ? resolve(msg("Agents fail once the disk is full. Remove worktrees you no longer need."))
        : resolve(
            msg`${{ free: formatBytes(machine.pressure.diskFreeBytes) }} left where Bottega keeps its data and worktrees. Agents fail once it is full. Remove worktrees you no longer need.`,
          ),
    );
  }
  return lines;
}

function serializeStrainedSignature(strained: ReadonlyArray<StrainedHostPressureMachine>): string {
  return strained
    .map((entry) => {
      const kindsSig = entry.kinds
        .map((kind) => {
          const since =
            kind === "memory" && entry.pressure.macOSMemory
              ? entry.pressure.macOSMemory.since
              : entry.pressure.severeSince?.[kind];
          return `${kind}@${since ?? "none"}`;
        })
        .join(",");
      const macOSMemorySig =
        entry.kinds.includes("memory") && entry.pressure.macOSMemory
          ? `${entry.pressure.macOSMemory.since}:${entry.pressure.macOSMemory.agentBytes ?? "null"}`
          : "";
      const diskSig = entry.kinds.includes("disk")
        ? String(entry.pressure.diskFreeBytes ?? "null")
        : "";
      const agentsSig = entry.memoryAgents
        .map((agent) => `${agent.threadId ?? "shared"}:${agent.agent}:${agent.memoryBytes}`)
        .join(",");
      return `${entry.environmentId}|${entry.label}|${kindsSig}|${macOSMemorySig}|${diskSig}|${agentsSig}`;
    })
    .join(";");
}

export function resolveHostPressureToastModel(input: {
  readonly machines: ReadonlyArray<HostPressureMachineInput>;
  readonly dismissals: HostPressureDismissals;
  readonly nowMs: number;
  readonly pathname: string;
  readonly worktreesHidden?: boolean;
  readonly resolve?: MessageResolver;
}): HostPressureToastModel | null {
  if (input.pathname === "/welcome") {
    return null;
  }

  const strained = collectAlertableHostPressureMachines({
    machines: input.machines,
    dismissals: input.dismissals,
    nowMs: input.nowMs,
  });
  if (strained.length === 0) {
    return null;
  }

  const resolve = input.resolve ?? mSource;
  const only = strained.length === 1 ? strained[0]! : null;
  const title =
    only === null
      ? multiMachineTitle(resolve, strained)
      : singleMachineTitle(resolve, only.kinds[0]!, only.label);
  const descriptions =
    only === null
      ? [strained.map((entry) => entry.label).join(", ")]
      : singleMachineDescriptions(resolve, only);
  const diskMachines = strained.filter((entry) => entry.kinds.includes("disk"));
  const hasDiskPressure = diskMachines.length > 0;
  const diskActionMachineId = diskMachines.length === 1 ? diskMachines[0]!.environmentId : null;
  const actionKind: HostPressureToastActionKind = !hasDiskPressure
    ? null
    : input.worktreesHidden === true
      ? "maintenance"
      : "worktrees";
  const actionLabel =
    actionKind === "worktrees"
      ? resolve(msg("Worktrees"))
      : actionKind === "maintenance"
        ? resolve(msg("Maintenance"))
        : null;
  const hasExpandableDetails = strained.length > 1 || strained[0]!.memoryAgents.length > 0;
  const canHideUntilClear = canHideHostPressureUntilClear(strained);
  const renderedKey = [
    title,
    descriptions.join("\n"),
    actionKind ?? "none",
    actionLabel ?? "",
    diskActionMachineId ?? "",
    canHideUntilClear ? "untilClear" : "hour",
    serializeStrainedSignature(strained),
  ].join("\0");

  return {
    title,
    descriptions,
    actionKind,
    actionLabel,
    diskActionMachineId,
    hasExpandableDetails,
    strained,
    canHideUntilClear,
    renderedKey,
  };
}
