/**
 * [INPUT]: DeviceServiceState, DeviceSummary, DeviceHostSummary, and deviceSetup helpers.
 * [OUTPUT]: Pure grouping, filtering, disk-size formatting, row capability, and notice extraction helpers for the Device List panel.
 * [POS]: Logic layer beneath apps/web/src/bottega/device/BottegaDeviceList.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  LOCAL_DEVICE_HOST_LABEL,
  type DeviceHostId,
  type DeviceHostSummary,
  type DevicePlatform,
  type DeviceServiceState,
  type DeviceSummary,
} from "@t3tools/contracts/device";

import { incompleteListings } from "~/components/device/DeviceSetup";

export type DevicePlatformFilter = "all" | DevicePlatform;

export interface DevicePlatformCounts {
  readonly all: number;
  readonly ios: number;
  readonly android: number;
}

export interface DeviceGroupSummary {
  readonly platform: DevicePlatform;
  readonly hasPhysical: boolean;
  readonly devices: ReadonlyArray<DeviceSummary>;
  readonly localDiskBytes: number | null;
  readonly allCloud: boolean;
}

export interface DeviceRowCapabilities {
  readonly canStop: boolean;
  readonly canDelete: boolean;
  readonly hasMoreMenu: boolean;
  readonly isCloud: boolean;
}

export interface DeviceDiscoveryDiagnostic {
  readonly hostId: DeviceHostId;
  readonly label: string;
  readonly detail: string;
  readonly incompletePlatforms: ReadonlyArray<DevicePlatform>;
  readonly cause: string;
}

export interface DeviceHostStatusNotice {
  readonly hostId: DeviceHostId;
  readonly label: string;
  readonly kind: DeviceHostSummary["kind"];
  readonly status: "installing" | "starting" | "failed";
  readonly detail: string | undefined;
}

const BYTES_PER_KB = 1_024;
const BYTES_PER_MB = 1_024 * 1_024;
const BYTES_PER_GB = 1_024 * 1_024 * 1_024;

export function deviceSummaryKey(device: Pick<DeviceSummary, "hostId" | "id">): string {
  return `${device.hostId}\u0000${device.id}`;
}

export function formatDeviceHostLabel(
  hostLabel: string | undefined,
  localLabel: string,
  fallbackLabel: string,
): string {
  if (!hostLabel) return fallbackLabel;
  return hostLabel === LOCAL_DEVICE_HOST_LABEL ? localLabel : hostLabel;
}

export function filterBannerBootingDevices<T extends Pick<DeviceSummary, "hostId" | "id">>(
  bootingDevices: ReadonlyArray<T>,
  focusedDevice: Pick<DeviceSummary, "hostId" | "id"> | null | undefined,
): ReadonlyArray<T> {
  if (!focusedDevice) return bootingDevices;
  const focusedKey = deviceSummaryKey(focusedDevice);
  return bootingDevices.filter((device) => deviceSummaryKey(device) !== focusedKey);
}

export function formatDeviceDiskSize(bytes: number | undefined): string | null {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < BYTES_PER_MB) {
    return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
  }
  const megabytes = Math.round(bytes / BYTES_PER_MB);
  if (megabytes < 1_024) {
    return `${megabytes} MB`;
  }
  return `${(bytes / BYTES_PER_GB).toFixed(1)} GB`;
}

export function countDevicesByPlatform(
  devices: ReadonlyArray<DeviceSummary>,
): DevicePlatformCounts {
  let ios = 0;
  let android = 0;
  for (const device of devices) {
    if (device.platform === "ios") ios += 1;
    else android += 1;
  }
  return { all: devices.length, ios, android };
}

export function getDeviceRowCapabilities(
  device: DeviceSummary,
  hostKind: DeviceHostSummary["kind"] | undefined,
): DeviceRowCapabilities {
  const canStop = device.booted && !device.physical;
  const canDelete = device.deletable === true && !device.physical;
  return {
    canStop,
    canDelete,
    hasMoreMenu: canStop || canDelete,
    isCloud: hostKind === "eas",
  };
}

export function groupAndFilterDevices(
  state: DeviceServiceState,
  filter: DevicePlatformFilter,
): ReadonlyArray<DeviceGroupSummary> {
  const hostKindById = new Map<DeviceHostId, DeviceHostSummary["kind"]>();
  for (const host of state.hosts) {
    hostKindById.set(host.id, host.kind);
  }

  const platforms: ReadonlyArray<DevicePlatform> =
    filter === "all" ? (["ios", "android"] as const) : [filter];

  const groups: Array<DeviceGroupSummary> = [];
  for (const platform of platforms) {
    const devices = state.devices
      .filter((device) => device.platform === platform)
      .toSorted((a, b) => Number(b.booted) - Number(a.booted) || a.name.localeCompare(b.name));
    if (devices.length === 0) continue;

    let totalDiskBytes = 0;
    let hasDiskSize = false;
    for (const device of devices) {
      if (
        typeof device.diskBytes === "number" &&
        Number.isFinite(device.diskBytes) &&
        device.diskBytes > 0
      ) {
        totalDiskBytes += device.diskBytes;
        hasDiskSize = true;
      }
    }

    groups.push({
      platform,
      hasPhysical: devices.some((device) => device.physical),
      devices,
      localDiskBytes: hasDiskSize ? totalDiskBytes : null,
      allCloud: devices.every((device) => hostKindById.get(device.hostId) === "eas"),
    });
  }

  return groups;
}

export function extractDiscoveryDiagnostics(
  state: DeviceServiceState,
): ReadonlyArray<DeviceDiscoveryDiagnostic> {
  return state.hosts.flatMap((host) => {
    const status = state.hostStatuses[host.id];
    const detail = status?.detail ?? (host.kind === "local" ? state.hostStatusDetail : undefined);
    if (!detail || (status?.status ?? state.hostStatus) !== "ready") return [];
    const incompletePlatforms = incompleteListings(status);
    return [
      {
        hostId: host.id,
        label: host.label,
        detail,
        incompletePlatforms,
        cause: `${incompletePlatforms.join()}\u0000${detail}`,
      },
    ];
  });
}

export function extractHostStatusNotices(
  state: DeviceServiceState,
): ReadonlyArray<DeviceHostStatusNotice> {
  if (state.hostStatus === "disabled") return [];
  const notices: Array<DeviceHostStatusNotice> = [];
  for (const host of state.hosts) {
    const status = state.hostStatuses[host.id];
    if (
      !status ||
      (status.status !== "installing" && status.status !== "starting" && status.status !== "failed")
    ) {
      continue;
    }
    notices.push({
      hostId: host.id,
      label: host.label,
      kind: host.kind,
      status: status.status,
      detail: status.detail,
    });
  }
  return notices;
}
