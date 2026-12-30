/**
 * [INPUT]: A live host resources sample and the host's pressure levels.
 * [OUTPUT]: MachineLoadSection: Aligned CPU, memory and disk readings, expandable capacity details and pressure alerts.
 * [POS]: The machine load block of thread details, beside its usage and context sections.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  hostPressureExplanation,
  hostPressureTitle,
} from "@t3tools/client-runtime/host-pressure-dismissals";
import {
  type HostPressure,
  type HostPressureLevel,
  type HostResourcesSnapshot,
} from "@t3tools/contracts/resourceTelemetry";
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { part, plural, useGT, useMessages } from "gt-react";
import { CpuIcon, GaugeIcon, DatabaseIcon, ServerIcon, ArrowRightLeftIcon } from "~/bottega/icons";
import { Fragment, useId, useState, type ReactNode } from "react";

import {
  ThreadDetailsCollapsibleHeader,
  ThreadDetailsDisclosureChevron,
} from "~/bottega/composer/ThreadDetailsCollapsibleSection";
import { useThreadDetailsSectionExpanded } from "~/bottega/composer/threadDetailsCollapseStore";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { formatBytes } from "~/lib/formatBytes";
import { cn } from "~/lib/utils";
import { type HostStorageSummary, percentOf, summarizeHostStorage } from "./machineLoad.logic";
import { ThreadDetailsMeter } from "./UsageSections";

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
        <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-1.5 gap-y-0.5 border-t border-border/60 pt-1.5 tabular-nums">
          {storage.disks.map((disk) => (
            <div key={disk.mount} className="col-span-3 grid grid-cols-subgrid items-baseline">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                <span className="wrap-anywhere text-foreground">{disk.displayName}</span>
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

function MachineReading({
  icon: Icon,
  label,
  percent,
  level,
  details,
  warning,
  diskValue,
}: {
  readonly icon: typeof CpuIcon;
  readonly label: string;
  readonly percent: number | null;
  readonly level: HostPressureLevel | undefined;
  readonly details: ReactNode;
  readonly warning?: string | null;
  readonly diskValue?: string;
}) {
  const gt = useGT();
  const detailId = useId();
  const [open, setOpen] = useState(false);
  const tone = level === "severe" ? "error" : level === "elevated" ? "warning" : null;
  return (
    <div>
      <SharedTooltipTrigger
        side="left"
        sideOffset={16}
        label={details}
        disabled={open}
        render={
          <ThreadDetailsControl
            data-machine-load-disk={diskValue ? "true" : undefined}
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            onClick={() => setOpen(!open)}
          />
        }
      >
        <Icon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {percent === null ? (
          <span className="text-xs font-normal text-muted-foreground">{gt`Unavailable`}</span>
        ) : (
          <ThreadDetailsMeter percent={percent} tone={tone} />
        )}
        {diskValue ? <span className="sr-only">{diskValue}</span> : null}
        <ThreadDetailsDisclosureChevron expanded={open} />
      </SharedTooltipTrigger>
      {warning ? (
        <p className={cn("px-2.5 pb-1 text-xs", summaryToneClass(level))}>{warning}</p>
      ) : null}
      {open ? (
        <div
          id={detailId}
          data-thread-metric-details
          className="px-2.5 pt-0.5 pb-1.5 text-xs text-muted-foreground tabular-nums"
        >
          {details}
        </div>
      ) : null}
    </div>
  );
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
  const m = useMessages();
  const [expanded, toggleExpanded] = useThreadDetailsSectionExpanded("machineLoad", true);
  const cpuLabel = gt({ context: "machine load row label" })`CPU`;
  const memoryLabel = gt({ context: "machine load row label" })`Memory`;
  const diskLabel = gt({ context: "machine load row label" })`Disk`;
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
    cpu !== null ? { key: "cpu", label: cpuLabel, value: `${cpu}%`, level: pressure?.cpu } : null,
    memory !== null
      ? { key: "memory", label: memoryLabel, value: `${memory}%`, level: pressure?.memory }
      : null,
    disk !== null
      ? { key: "disk", label: diskLabel, value: `${disk}%`, level: pressure?.disk }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const ioAlert =
    pressure && strained(pressure.io) ? (
      <div
        className={cn(
          "flex min-h-7 items-center gap-2.5 px-2.5 text-xs",
          summaryToneClass(pressure.io),
        )}
      >
        <ArrowRightLeftIcon className="size-4 shrink-0" aria-hidden />
        <span>{m(hostPressureTitle("io", null))}</span>
      </div>
    ) : null;
  const meters = (
    <>
      <MachineReading
        icon={CpuIcon}
        label={cpuLabel}
        percent={cpu}
        level={pressure?.cpu}
        details={gt`${plural(
          { count: snapshot.cpuCount },
          {
            one: part`${{ count: snapshot.cpuCount }} CPU`,
            other: part`${{ count: snapshot.cpuCount }} CPUs`,
          },
        )}`}
        warning={
          pressure && strained(pressure.cpu)
            ? m(hostPressureExplanation("cpu", pressure, formatBytes))
            : null
        }
      />
      <MachineReading
        icon={ServerIcon}
        label={memoryLabel}
        percent={memory}
        level={pressure?.memory}
        details={`${formatBytes(usedMemory)} / ${formatBytes(snapshot.totalMemoryBytes)}`}
        warning={
          strained(pressure?.memory)
            ? gt`Agents keep waiting while the system frees up memory.`
            : null
        }
      />
      {storage && diskAriaValue ? (
        <MachineReading
          icon={DatabaseIcon}
          label={diskLabel}
          percent={disk}
          level={pressure?.disk}
          diskValue={diskAriaValue}
          details={
            <DiskTooltip
              storage={storage}
              diskPressure={pressure?.disk}
              pressureFreeBytes={pressure?.diskFreeBytes}
            />
          }
        />
      ) : null}
    </>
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
          icon={<GaugeIcon aria-hidden />}
          title={gt`Machine load`}
          summary={collapsedSummary}
          expanded={expanded}
          onToggle={toggleExpanded}
        />
        {expanded ? <div id="thread-details-machine-load-body">{meters}</div> : null}
        {ioAlert}
      </div>
    );
  }

  return (
    <div className="px-2.5 py-1" data-thread-details-machine-load="true">
      <div className="pb-1.5 text-xs font-medium text-muted-foreground">{gt`Machine load`}</div>
      {meters}
      {ioAlert}
    </div>
  );
}
