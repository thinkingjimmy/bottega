/**
 * [INPUT]: Strained host pressure snapshots and the message resolver.
 * [OUTPUT]: Pure copy and badge summaries for the persistent top push banner and native host pressure sheet.
 * [POS]: Keeps host pressure presentation logic testable and shared between the banner and native sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { macOSMemoryMessage } from "@t3tools/client-runtime/host-pressure-dismissals";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostPressure, HostPressureKind } from "@t3tools/contracts/resourceTelemetry";
import { formatBytes } from "@t3tools/shared/formatBytes";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../../i18n/messages";

export interface StrainedHost {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly pressure: HostPressure;
  /** Severe kinds this device has not hidden, most actionable first. */
  readonly kinds: ReadonlyArray<HostPressureKind>;
  readonly canForceStop: boolean;
  readonly canMove: boolean;
}

export interface HostPressureBannerSummary {
  readonly title: string;
  readonly subtitle: string;
  readonly badgeCount: number | null;
}

/** Overload covers both CPU and storage stalls, which share one title. */
const titleGroup = (kind: HostPressureKind) => (kind === "io" ? "cpu" : kind);

export function hostPressureStartsTitleGroup(
  kinds: ReadonlyArray<HostPressureKind>,
  index: number,
): boolean {
  return index === 0 || titleGroup(kinds[index]!) !== titleGroup(kinds[index - 1]!);
}

export function hostPressureMachinesTitle(
  strained: ReadonlyArray<StrainedHost>,
  resolve: MessageResolver = mSource,
): string {
  const count = strained.length;
  const groups = new Set(strained.map((entry) => titleGroup(entry.kinds[0]!)));
  if (groups.size > 1) return resolve(msg`${{ count }} machines need attention`);
  switch ([...groups][0]!) {
    case "memory":
      return resolve(msg`${{ count }} machines are low on memory`);
    case "disk":
      return resolve(msg`${{ count }} machines are almost out of disk space`);
    default:
      return resolve(msg`${{ count }} machines are overloaded`);
  }
}

export function hostPressureKindTitle(
  kind: HostPressureKind,
  name: string | null,
  resolve: MessageResolver = mSource,
): string {
  switch (kind) {
    case "memory":
      return name === null
        ? resolve(msg("Low on memory"))
        : resolve(msg`${{ name }} is low on memory`);
    case "disk":
      return name === null
        ? resolve(msg("Almost out of disk space"))
        : resolve(msg`${{ name }} is almost out of disk space`);
    case "cpu":
    case "io":
      return name === null
        ? resolve(msg("Machine overloaded"))
        : resolve(msg`${{ name }} is overloaded`);
  }
}

export function hostPressureKindBadge(
  kind: HostPressureKind,
  pressure: HostPressure,
  resolve: MessageResolver = mSource,
): string {
  switch (kind) {
    case "memory":
      return resolve(msg("Low memory"));
    case "disk":
      return pressure.diskFreeBytes === null
        ? resolve(msg("Low disk space"))
        : resolve(msg`${{ free: formatBytes(pressure.diskFreeBytes) }} left`);
    case "io":
      return resolve(msg("Disk I/O stalled"));
    case "cpu":
      return resolve(msg("CPU overloaded"));
  }
}

export function hostPressureKindExplanation(
  kind: HostPressureKind,
  pressure: HostPressure | null,
  resolve: MessageResolver = mSource,
): string {
  switch (kind) {
    case "memory":
      return pressure?.macOSMemory
        ? resolve(macOSMemoryMessage(pressure.macOSMemory, formatBytes))
        : resolve(
            msg(
              "Agents keep waiting while the system frees up memory, so they may stop responding. Stopping the largest agent helps the rest.",
            ),
          );
    case "disk":
      return pressure === null || pressure.diskFreeBytes === null
        ? resolve(msg("Agents fail once the disk is full. Remove worktrees you no longer need."))
        : resolve(
            msg`${{ free: formatBytes(pressure.diskFreeBytes) }} left where Bottega keeps its data and worktrees. Agents fail once it is full. Remove worktrees you no longer need.`,
          );
    case "cpu":
      return resolve(
        msg("Work waits for a free CPU most of the time, so agents and builds run slowly."),
      );
    case "io":
      return resolve(
        msg("Work waits on disk reads and writes most of the time, so agents run slowly."),
      );
  }
}

function hostPressureShortSubtitle(
  kind: HostPressureKind,
  pressure: HostPressure,
  resolve: MessageResolver,
): string {
  switch (kind) {
    case "memory":
      return resolve(msg("Low memory is slowing agents down."));
    case "disk":
      return pressure.diskFreeBytes === null
        ? resolve(msg("Remove unused worktrees before disk fills up."))
        : resolve(
            msg`${{ free: formatBytes(pressure.diskFreeBytes) }} left; remove unused worktrees.`,
          );
    case "io":
      return resolve(msg("Waiting on disk I/O, so agents run slowly."));
    case "cpu":
      return resolve(msg("Waiting on free CPU, so agents run slowly."));
  }
}

export function hostPressureBannerSummary(
  strained: ReadonlyArray<StrainedHost>,
  resolve: MessageResolver = mSource,
): HostPressureBannerSummary | null {
  if (strained.length === 0) return null;
  if (strained.length === 1) {
    const only = strained[0]!;
    const primaryKind = only.kinds[0]!;
    return {
      title: hostPressureKindTitle(primaryKind, only.label, resolve),
      subtitle: hostPressureShortSubtitle(primaryKind, only.pressure, resolve),
      badgeCount: null,
    };
  }
  return {
    title: hostPressureMachinesTitle(strained, resolve),
    subtitle: strained.map((entry) => entry.label).join(" · "),
    badgeCount: strained.length,
  };
}

export function hostPressureSheetTitle(
  strained: ReadonlyArray<StrainedHost>,
  resolve: MessageResolver = mSource,
): string {
  if (strained.length <= 1) return resolve(msg("Device load alert"));
  return hostPressureMachinesTitle(strained, resolve);
}
