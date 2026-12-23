/**
 * [INPUT]: A live host resources snapshot with primary volume and mounted local disks.
 * [OUTPUT]: Normalized disk usage summary, combined capacity across non-overlapping volumes, and formatted disk labels.
 * [POS]: Pure storage presentation logic for Bottega's MachineLoadSection in thread details.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  percentOf,
  summarizeHostStorage as summarizeBaseHostStorage,
} from "@t3tools/client-runtime/host-storage";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";

export { percentOf };

interface DiskUsage {
  readonly freeBytes: number;
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly usedPercent: number;
}

export interface HostDiskEntry extends DiskUsage {
  readonly mount: string;
  readonly displayName: string;
  readonly isBottegaStorage: boolean;
}

export interface HostStorageSummary {
  /** Volume shown by the card's Disk meter: Bottega's active volume, or local host totals if unreadable. */
  readonly primary: DiskUsage;
  readonly primarySource: "bottega" | "disks";
  /** All mounted local disks reported by the server, sorted with Bottega's storage volume first. */
  readonly disks: ReadonlyArray<HostDiskEntry>;
  readonly combined: DiskUsage | null;
}

export function summarizeHostStorage(
  snapshot: Pick<HostResourcesSnapshot, "diskFreeBytes" | "diskTotalBytes" | "disks">,
): HostStorageSummary | null {
  const base = summarizeBaseHostStorage(snapshot);
  if (base === null) return null;
  return {
    primary: base.primary,
    primarySource: base.primarySource === "t3" ? "bottega" : "disks",
    disks: base.disks.map(({ isT3Storage, ...disk }) => ({
      ...disk,
      isBottegaStorage: isT3Storage,
    })),
    combined: base.combined,
  };
}
