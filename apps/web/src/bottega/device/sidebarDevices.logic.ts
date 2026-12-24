/**
 * [INPUT]: DeviceServiceState and a ThreadId.
 * [OUTPUT]: selectThreadRunningDevices — resolves the running simulators attached to a sidebar thread.
 * [POS]: Pure selector logic backing BottegaSidebarDevices row indicator and hover card quick-stop.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DevicePlatform, DeviceServiceState } from "@t3tools/contracts/device";

export interface SidebarRunningDevice {
  readonly key: string;
  readonly hostId: string;
  readonly deviceId: string;
  readonly platform: DevicePlatform;
  readonly name: string;
  readonly version: string;
  readonly hostLabel: string;
  readonly stoppable: boolean;
}

export function selectThreadRunningDevices(
  state: DeviceServiceState | null,
  threadId: ThreadId,
): ReadonlyArray<SidebarRunningDevice> {
  if (!state || state.sessions.length === 0) return [];
  const devicesByKey = new Map(
    state.devices.map((device) => [`${device.hostId}\u0000${device.id}`, device]),
  );
  const hostsById = new Map(state.hosts.map((host) => [host.id, host]));
  const seen = new Set<string>();
  const result: SidebarRunningDevice[] = [];

  for (const session of state.sessions) {
    if (session.threadId !== threadId) continue;
    const key = `${session.hostId}\u0000${session.deviceId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const device = devicesByKey.get(key);
    const host = hostsById.get(session.hostId);
    const fallbackName = session.platform === "ios" ? "iOS Simulator" : "Android Emulator";

    result.push({
      key,
      hostId: session.hostId,
      deviceId: session.deviceId,
      platform: session.platform,
      name: device?.name ?? fallbackName,
      version: device?.version ?? "",
      hostLabel: host?.label ?? session.hostId,
      stoppable: device ? !device.physical : true,
    });
  }

  return result;
}
