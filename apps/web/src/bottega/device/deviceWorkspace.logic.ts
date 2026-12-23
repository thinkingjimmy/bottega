/**
 * [INPUT]: DeviceServiceState, active workspace device keys, primary platform, and viewport flags.
 * [OUTPUT]: Pure multi-device grouping, local RAM soft-guardrail counting, and adaptive narrow/wide stage slicing.
 * [POS]: Unit-testable model behind BottegaDeviceWorkspace and BottegaDeviceAddPopover.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  DeviceHostSummary,
  DevicePlatform,
  DeviceServiceState,
  DeviceSummary,
} from "@t3tools/contracts/device";

import { workspaceDeviceKey } from "./deviceWorkspaceStore";

const LOCAL_MEMORY_GUARD_THRESHOLD = 2;
const WIDE_STAGE_MIN_WIDTH_PX = 920;
const NARROW_MAX_SIDE_BY_SIDE = 2;
const WIDE_MAX_SIDE_BY_SIDE = 3;

export type WorkspaceAddAction = "active" | "open" | "start";

export interface WorkspaceAddableDevice {
  readonly key: string;
  readonly device: DeviceSummary;
  readonly hostLabel: string;
  readonly hostKind: DeviceHostSummary["kind"] | undefined;
  readonly isLocal: boolean;
  readonly action: WorkspaceAddAction;
}

export interface WorkspaceAddableGroups {
  readonly wideForm: ReadonlyArray<WorkspaceAddableDevice>;
  readonly crossPlatform: ReadonlyArray<WorkspaceAddableDevice>;
  readonly remoteCloud: ReadonlyArray<WorkspaceAddableDevice>;
  readonly otherLocal: ReadonlyArray<WorkspaceAddableDevice>;
}

const WIDE_DEVICE_PATTERN = /\b(ipad|tablet|fold|foldable|duo|pixel fold|resizable)\b/i;

export function isWideFormDevice(device: Pick<DeviceSummary, "name">): boolean {
  return WIDE_DEVICE_PATTERN.test(device.name);
}

/** Counts running local non-physical simulators to trigger the neutral memory soft guardrail. */
export function countRunningLocalSimulators(state: DeviceServiceState): number {
  const hostKinds = new Map(state.hosts.map((host) => [host.id, host.kind]));
  let count = 0;
  for (const device of state.devices) {
    if (!device.booted || device.physical) continue;
    const kind = hostKinds.get(device.hostId);
    if (kind === "local" || kind === undefined) {
      count += 1;
    }
  }
  return count;
}

export function shouldShowLocalMemoryGuard(state: DeviceServiceState): boolean {
  return countRunningLocalSimulators(state) >= LOCAL_MEMORY_GUARD_THRESHOLD;
}

/**
 * Classifies catalog devices for the pure-floating multi-device picker using plain
 * device-list verbs ("open" for booted, "start" for stopped, "active" for already on stage).
 */
export function classifyWorkspaceAddableDevices(input: {
  readonly state: DeviceServiceState;
  readonly activeDeviceKeys: ReadonlySet<string>;
  readonly primaryPlatform: DevicePlatform;
}): WorkspaceAddableGroups {
  const { state, activeDeviceKeys, primaryPlatform } = input;
  const hostsById = new Map(state.hosts.map((host) => [host.id, host]));

  const wideForm: WorkspaceAddableDevice[] = [];
  const crossPlatform: WorkspaceAddableDevice[] = [];
  const remoteCloud: WorkspaceAddableDevice[] = [];
  const otherLocal: WorkspaceAddableDevice[] = [];

  for (const device of state.devices) {
    const key = workspaceDeviceKey({ hostId: device.hostId, deviceId: device.id });
    const host = hostsById.get(device.hostId);
    const hostKind = host?.kind;
    const isLocal = hostKind === "local" || hostKind === undefined;
    const action: WorkspaceAddAction = activeDeviceKeys.has(key)
      ? "active"
      : device.booted
        ? "open"
        : "start";

    const item: WorkspaceAddableDevice = {
      key,
      device,
      hostLabel: host?.label ?? device.hostId,
      hostKind,
      isLocal,
      action,
    };

    if (!isLocal) {
      remoteCloud.push(item);
    } else if (isWideFormDevice(device)) {
      wideForm.push(item);
    } else if (device.platform !== primaryPlatform) {
      crossPlatform.push(item);
    } else {
      otherLocal.push(item);
    }
  }

  const sortOrder = (a: WorkspaceAddableDevice, b: WorkspaceAddableDevice) => {
    const rank = (action: WorkspaceAddAction) =>
      action === "active" ? 0 : action === "open" ? 1 : 2;
    const diff = rank(a.action) - rank(b.action);
    return diff !== 0 ? diff : a.device.name.localeCompare(b.device.name);
  };

  wideForm.sort(sortOrder);
  crossPlatform.sort(sortOrder);
  remoteCloud.sort(sortOrder);
  otherLocal.sort(sortOrder);

  return { wideForm, crossPlatform, remoteCloud, otherLocal };
}

export interface WorkspaceStageLayout<T extends { readonly key: string }> {
  readonly maxSideBySide: number;
  readonly visibleDevices: ReadonlyArray<T>;
  readonly hiddenDevices: ReadonlyArray<T>;
}

/**
 * Keeps up to 2 side-by-side devices in narrow 3rd-column view (returning 3rd+ devices for the
 * top quick-swap pill) and unlocks 3-up side-by-side when maximized or wide enough.
 */
export function resolveWorkspaceStageLayout<T extends { readonly key: string }>(input: {
  readonly devices: ReadonlyArray<T>;
  readonly isMaximized: boolean;
  readonly stageWidth: number;
  readonly preferredSecondaryKey: string | null;
}): WorkspaceStageLayout<T> {
  const { devices, isMaximized, stageWidth, preferredSecondaryKey } = input;
  const maxSideBySide =
    isMaximized || stageWidth >= WIDE_STAGE_MIN_WIDTH_PX
      ? WIDE_MAX_SIDE_BY_SIDE
      : NARROW_MAX_SIDE_BY_SIDE;

  if (devices.length <= maxSideBySide) {
    return {
      maxSideBySide,
      visibleDevices: devices,
      hiddenDevices: [],
    };
  }

  const primary = devices[0]!;
  const rest = devices.slice(1);
  const orderedRest =
    preferredSecondaryKey !== null
      ? [
          ...rest.filter((entry) => entry.key === preferredSecondaryKey),
          ...rest.filter((entry) => entry.key !== preferredSecondaryKey),
        ]
      : rest;

  const visibleDevices = [primary, ...orderedRest.slice(0, maxSideBySide - 1)];
  const visibleKeys = new Set(visibleDevices.map((entry) => entry.key));
  const hiddenDevices = devices.filter((entry) => !visibleKeys.has(entry.key));

  return {
    maxSideBySide,
    visibleDevices,
    hiddenDevices,
  };
}
