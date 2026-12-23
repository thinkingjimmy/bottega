/**
 * [INPUT]: A live host resources sample and the host's pressure levels.
 * [OUTPUT]: MachineLoadSection: CPU, memory and disk meters with total storage capacity and per-disk hover breakdown.
 * [POS]: The machine load block of thread details, beside its usage and context sections.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type HostPressure,
  type HostPressureLevel,
  type HostResourcesSnapshot,
  worstHostPressureLevel,
} from "@t3tools/contracts/resourceTelemetry";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { part, plural, useGT } from "gt-react";
import { CpuIcon } from "~/bottega/icons";
import { Fragment } from "react";

import { ThreadDetailsCollapsibleHeader } from "~/bottega/composer/ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "~/bottega/composer/threadDetailsCollapseStore";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { formatBytes } from "~/lib/formatBytes";
import { cn } from "~/lib/utils";
import { type HostStorageSummary, percentOf, summarizeHostStorage } from "./machineLoad.logic";
import { MeterRow } from "./UsageSections";

function barClass(level: HostPressureLevel | undefined) {
  if (level === "severe") return "bg-error";
  if (level === "elevated") return "bg-warning";
  return "bg-muted-foreground/75";
}

function titleClass(level: HostPressureLevel | undefined) {
  if (level === "severe") return "text-error-foreground";
  if (level === "elevated") return "text-warning-foreground";
  return "text-foreground";
}

const strained = (level: HostPressureLevel | undefined) =>
  level === "severe" || level === "elevated";

function DiskTooltip({
  storage,
  diskPressure,
  pressureFreeBytes,
}: {
  readonly storage: HostStorageSummary;
  readonly diskPressure: HostPressureLevel | undefined;
  readonly pressureFreeBytes: number | null | undefined;
}) {
  const gt = useGT();
  const primaryFree = formatBytes(storage.primary.freeBytes);
  const primaryTotal = formatBytes(storage.primary.totalBytes);
  const diskCount = storage.disks.length;
  const hasWarning = diskPressure === "severe" || diskPressure === "elevated";
  const warningFreeBytes =
    storage.primarySource === "bottega"
      ? pressureFreeBytes != null
        ? Math.min(storage.primary.freeBytes, pressureFreeBytes)
        : storage.primary.freeBytes
      : (pressureFreeBytes ?? null);
  const warningFree = warningFreeBytes === null ? null : formatBytes(warningFreeBytes);
  const singleDiskMatchesGauge =
    diskCount === 1 &&
    (storage.primarySource === "disks" ||
      (storage.disks[0]!.totalBytes === storage.primary.totalBytes &&
        storage.disks[0]!.freeBytes === storage.primary.freeBytes));
  const showDiskBreakdown = diskCount > 1 || (diskCount === 1 && !singleDiskMatchesGauge);

  let summaryHeadline: string;
  let summaryDetail: string;
  if (diskCount > 1 && storage.combined !== null) {
    const totalUsed = formatBytes(storage.combined.usedBytes);
    const totalCapacity = formatBytes(storage.combined.totalBytes);
    const totalFree = formatBytes(storage.combined.freeBytes);
    summaryHeadline = gt`${{ free: totalFree }} free across ${plural(
      { count: diskCount },
      {
        one: part`${{ count: diskCount }} disk`,
        other: part`${{ count: diskCount }} disks`,
      },
    )}`;
    summaryDetail = gt`${{ used: totalUsed }} / ${{ total: totalCapacity }} used (${{ percent: storage.combined.usedPercent }}%)`;
  } else if (singleDiskMatchesGauge) {
    summaryHeadline = gt`${{ free: primaryFree }} free of ${{ total: primaryTotal }}`;
    summaryDetail = gt`${{ percent: storage.primary.usedPercent }}% used · 1 disk · ${{ name: storage.disks[0]!.displayName }}`;
  } else {
    summaryHeadline = gt`${{ free: primaryFree }} free of ${{ total: primaryTotal }}`;
    summaryDetail = gt`${{ percent: storage.primary.usedPercent }}% used`;
  }

  return (
    <div className="flex flex-col gap-0.5">
      {diskPressure === "severe" ? (
        <>
          <span className="text-error-foreground">
            {warningFree !== null
              ? gt`Almost out of disk space · ${{ free: warningFree }} free`
              : gt`Almost out of disk space`}
          </span>
          <span className="text-muted-foreground">
            {gt`Agents fail once the disk is full. Free space or remove unused worktrees.`}
          </span>
        </>
      ) : diskPressure === "elevated" ? (
        <span className="text-warning-foreground">
          {warningFree !== null
            ? gt`Running low on disk space · ${{ free: warningFree }} free`
            : gt`Running low on disk space`}
        </span>
      ) : null}
      <div
        className={
          hasWarning
            ? "mt-1.5 flex flex-col gap-0.5 border-t border-border/60 pt-1.5"
            : "flex flex-col gap-0.5"
        }
      >
        <span className="text-foreground">{summaryHeadline}</span>
        <span className="text-muted-foreground">{summaryDetail}</span>
      </div>
      {showDiskBreakdown ? (
        <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 gap-y-0.5 border-t border-border/60 pt-1.5 tabular-nums">
          {storage.disks.map((disk) => (
            <div key={disk.mount} className="col-span-3 grid grid-cols-subgrid items-baseline">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-foreground">{disk.displayName}</span>
                {disk.isBottegaStorage ? (
                  <span className="shrink-0 text-3xs text-muted-foreground">{BOTTEGA_NAME}</span>
                ) : null}
              </span>
              <span className="whitespace-nowrap text-end text-foreground/80">
                {`${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}`}
              </span>
              <span className="whitespace-nowrap text-end text-muted-foreground">
                {`${disk.usedPercent}%`}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function summaryToneClass(level: HostPressureLevel | undefined) {
  if (level === "severe") return "font-medium text-error-foreground";
  if (level === "elevated") return "font-medium text-warning-foreground";
  return "";
}

export function MachineLoadSection({
  snapshot,
  pressure,
  collapsible = false,
}: {
  readonly snapshot: HostResourcesSnapshot;
  readonly pressure: HostPressure | undefined;
  readonly collapsible?: boolean;
}) {
  const gt = useGT();
  const [expanded, toggleExpanded] = useThreadDetailsSectionExpanded("machineLoad", true);
  const cpuLabel = gt({ context: "machine load row label" })`CPU`;
  const memoryLabel = gt({ context: "machine load row label" })`Memory`;
  const diskLabel = gt({ context: "machine load row label" })`Disk`;
  // CPU and storage stalls both slow work down, so the CPU row carries the worse of the two.
  const cpuLevel =
    pressure === undefined
      ? undefined
      : worstHostPressureLevel({ ...pressure, memory: "none", disk: "none" });
  const cpu = snapshot.cpuUtilization === null ? null : percentOf(snapshot.cpuUtilization);
  const usedMemory = snapshot.totalMemoryBytes - snapshot.availableMemoryBytes;
  const memory =
    snapshot.totalMemoryBytes > 0 ? percentOf(usedMemory / snapshot.totalMemoryBytes) : null;
  const storage = summarizeHostStorage(snapshot);
  const disk = storage?.primary.usedPercent ?? null;
  const diskAriaValue =
    storage !== null
      ? gt`${{ used: formatBytes(storage.primary.usedBytes) }} of ${{ total: formatBytes(storage.primary.totalBytes) }} used, ${{ free: formatBytes(storage.primary.freeBytes) }} free`
      : null;

  const collapsedMetrics = [
    cpu !== null ? { key: "cpu", label: cpuLabel, value: `${cpu}%`, level: cpuLevel } : null,
    memory !== null
      ? { key: "memory", label: memoryLabel, value: `${memory}%`, level: pressure?.memory }
      : null,
    disk !== null
      ? { key: "disk", label: diskLabel, value: `${disk}%`, level: pressure?.disk }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const meters = (
    <div className={cn("flex flex-col gap-3", collapsible && "px-2.5 pt-1 pb-1.5")}>
      <MeterRow
        title={cpu === null ? cpuLabel : `${cpuLabel} · ${cpu}%`}
        titleClassName={titleClass(cpuLevel)}
        aside={
          cpu === null
            ? gt`Unavailable`
            : gt`${plural(
                { count: snapshot.cpuCount },
                {
                  one: part`${{ count: snapshot.cpuCount }} CPU`,
                  other: part`${{ count: snapshot.cpuCount }} CPUs`,
                },
              )}`
        }
        fill={cpu ?? 0}
        barClassName={barClass(cpuLevel)}
        notes={
          strained(cpuLevel)
            ? gt`Work waits for a free CPU or for the disk, so agents run slowly.`
            : null
        }
      />
      <MeterRow
        title={memory === null ? memoryLabel : `${memoryLabel} · ${memory}%`}
        titleClassName={titleClass(pressure?.memory)}
        aside={`${formatBytes(usedMemory)} / ${formatBytes(snapshot.totalMemoryBytes)}`}
        fill={memory ?? 0}
        barClassName={barClass(pressure?.memory)}
        notes={
          strained(pressure?.memory)
            ? gt`Agents keep waiting while the system frees up memory.`
            : null
        }
      />
      {storage !== null && diskAriaValue !== null ? (
        <SharedTooltipTrigger
          side="left"
          sideOffset={16}
          render={
            <div
              tabIndex={0}
              data-machine-load-disk="true"
              aria-label={gt`${{ label: diskLabel }}: ${{ value: diskAriaValue }}`}
              className="cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
          label={
            <DiskTooltip
              storage={storage}
              diskPressure={pressure?.disk}
              pressureFreeBytes={pressure?.diskFreeBytes}
            />
          }
        >
          <MeterRow
            title={`${diskLabel} · ${storage.primary.usedPercent}%`}
            titleClassName={titleClass(pressure?.disk)}
            aside={`${formatBytes(storage.primary.usedBytes)} / ${formatBytes(storage.primary.totalBytes)}`}
            fill={storage.primary.usedPercent}
            barClassName={barClass(pressure?.disk)}
            notes={null}
          />
        </SharedTooltipTrigger>
      ) : null}
    </div>
  );

  if (collapsible) {
    const collapsedSummaryLabel = collapsedMetrics
      .map((entry) => `${entry.label} ${entry.value}`)
      .join(" · ");
    const collapsedSummary =
      !expanded && collapsedMetrics.length > 0 ? (
        <SharedTooltipTrigger
          side="left"
          label={collapsedSummaryLabel}
          render={
            <span aria-label={collapsedSummaryLabel} className="inline-flex items-center gap-1" />
          }
        >
          {collapsedMetrics.map((entry, index) => (
            <Fragment key={entry.key}>
              {index > 0 ? <span aria-hidden>·</span> : null}
              <span className={summaryToneClass(entry.level)}>{entry.value}</span>
            </Fragment>
          ))}
        </SharedTooltipTrigger>
      ) : null;
    return (
      <div data-thread-details-machine-load="true">
        <ThreadDetailsCollapsibleHeader
          headingId="thread-details-machine-load-heading"
          accessibleTitle={gt`Machine load`}
          bodyId="thread-details-machine-load-body"
          icon={<CpuIcon aria-hidden />}
          title={gt`Machine load`}
          summary={collapsedSummary}
          expanded={expanded}
          onToggle={toggleExpanded}
        />
        {expanded ? <div id="thread-details-machine-load-body">{meters}</div> : null}
      </div>
    );
  }

  return (
    <div className="px-2.5 py-1" data-thread-details-machine-load="true">
      <div className="pb-1.5 text-xs font-medium text-muted-foreground">{gt`Machine load`}</div>
      {meters}
    </div>
  );
}
