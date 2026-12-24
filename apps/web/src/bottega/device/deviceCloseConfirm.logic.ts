/**
 * [INPUT]: Right-panel surfaces being closed, device service state, thread id, companion map, and user close preference.
 * [OUTPUT]: Pure helpers to resolve which running simulators belong to closing device tabs and how the close preference applies.
 * [POS]: Unit-testable decision logic for device tab shutdown confirmation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState, DeviceSummary } from "@t3tools/contracts/device";
import type { DeviceTabCloseAction } from "@t3tools/contracts/settings";

import type { RightPanelSurface } from "~/rightPanelStore";
import { workspaceDeviceKey, type WorkspaceDeviceRef } from "./deviceWorkspaceStore";

export interface ClosingDeviceTarget {
  readonly device: DeviceSummary;
  readonly hostLabel: string;
}

export function resolveClosingDeviceTargets(input: {
  readonly surfaces: readonly RightPanelSurface[];
  readonly deviceState: DeviceServiceState | null;
  readonly threadId: ThreadId;
  readonly companionsForSurface: (surfaceId: string) => ReadonlyArray<WorkspaceDeviceRef>;
}): ReadonlyArray<ClosingDeviceTarget> {
  const { surfaces, deviceState, threadId, companionsForSurface } = input;
  if (!deviceState) return [];

  const threadSessionKeys = new Set(
    deviceState.sessions
      .filter((session) => session.threadId === threadId)
      .map((session) => workspaceDeviceKey(session)),
  );
  if (threadSessionKeys.size === 0) return [];

  const candidateKeys = new Set<string>();
  for (const surface of surfaces) {
    if (surface.kind !== "device") continue;
    if (surface.target) {
      candidateKeys.add(workspaceDeviceKey(surface.target));
    }
    for (const companion of companionsForSurface(surface.id)) {
      candidateKeys.add(workspaceDeviceKey(companion));
    }
  }
  if (candidateKeys.size === 0) return [];

  const hostLabels = new Map(deviceState.hosts.map((host) => [host.id, host.label]));
  const seen = new Set<string>();
  const targets: ClosingDeviceTarget[] = [];

  for (const device of deviceState.devices) {
    const key = workspaceDeviceKey({ hostId: device.hostId, deviceId: device.id });
    if (seen.has(key)) continue;
    if (!candidateKeys.has(key) || !threadSessionKeys.has(key)) continue;
    if (!device.booted || device.physical) continue;
    seen.add(key);
    targets.push({
      device,
      hostLabel: hostLabels.get(device.hostId) ?? device.hostId,
    });
  }

  return targets;
}

export type ResolvedDeviceClosePolicy = "keep" | "stop" | "prompt";

export function resolveDeviceClosePolicy(
  preference: DeviceTabCloseAction,
): ResolvedDeviceClosePolicy {
  switch (preference) {
    case "keep":
      return "keep";
    case "stop":
      return "stop";
    case "ask":
      return "prompt";
  }
}
