/**
 * [INPUT]: A live host resources sample and the host's pressure levels.
 * [OUTPUT]: MachineLoadSection: CPU, memory and disk drawn as the usage sections' meters.
 * [POS]: The machine load block of thread details, beside its usage and context sections.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type HostPressure,
  type HostPressureLevel,
  type HostResourcesSnapshot,
  worstHostPressureLevel,
} from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";

import { formatBytes } from "~/lib/formatBytes";
import { MeterRow } from "./UsageSections";

const percent = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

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

export function MachineLoadSection({
  snapshot,
  pressure,
}: {
  readonly snapshot: HostResourcesSnapshot;
  readonly pressure: HostPressure | undefined;
}) {
  const gt = useGT();
  const cpuLabel = gt({ context: "machine load row label" })`CPU`;
  const memoryLabel = gt({ context: "machine load row label" })`Memory`;
  const diskLabel = gt({ context: "machine load row label" })`Disk`;
  // CPU and storage stalls both slow work down, so the CPU row carries the worse of the two.
  const cpuLevel =
    pressure === undefined
      ? undefined
      : worstHostPressureLevel({ ...pressure, memory: "none", disk: "none" });
  const cpu = snapshot.cpuUtilization === null ? null : percent(snapshot.cpuUtilization);
  const usedMemory = snapshot.totalMemoryBytes - snapshot.availableMemoryBytes;
  const memory =
    snapshot.totalMemoryBytes > 0 ? percent(usedMemory / snapshot.totalMemoryBytes) : null;
  const diskFree = snapshot.diskFreeBytes ?? null;
  const diskTotal = snapshot.diskTotalBytes ?? null;
  const disk =
    diskFree !== null && diskTotal !== null && diskTotal > 0
      ? percent((diskTotal - diskFree) / diskTotal)
      : null;
  return (
    <div className="px-2.5 py-1" data-thread-details-machine-load="true">
      <div className="pb-1.5 text-xs font-medium text-muted-foreground">{gt`Machine load`}</div>
      <div className="flex flex-col gap-3">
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
        {disk !== null && diskFree !== null ? (
          <MeterRow
            title={`${diskLabel} · ${disk}%`}
            titleClassName={titleClass(pressure?.disk)}
            aside={gt`${{ free: formatBytes(diskFree) }} free`}
            fill={disk}
            barClassName={barClass(pressure?.disk)}
            notes={null}
          />
        ) : null}
      </div>
    </div>
  );
}
