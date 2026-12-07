/**
 * [INPUT]: Current ThreadRightPanelState and a device surface ID.
 * [OUTPUT]: deviceSurfaceId and replaceDeviceSurfaceWithPicker helpers for returning a device tab to the Device List.
 * [POS]: Bottega helper consumed by rightPanelStore and device power-off flows.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

const DEVICE_PICKER_SURFACE: Extract<RightPanelSurface, { kind: "device" }> = {
  id: "device",
  kind: "device",
};

export function deviceSurfaceId(hostId: string, deviceId: string): `device:${string}` {
  return `device:${encodeURIComponent(hostId)}:${encodeURIComponent(deviceId)}`;
}

export function replaceDeviceSurfaceWithPicker(
  current: ThreadRightPanelState,
  surfaceId: string,
): ThreadRightPanelState {
  if (surfaceId === DEVICE_PICKER_SURFACE.id) return current;
  const target = current.surfaces.find(
    (entry) => entry.id === surfaceId && entry.kind === "device",
  );
  if (!target) return current;
  const hasPicker = current.surfaces.some((entry) => entry.id === DEVICE_PICKER_SURFACE.id);
  const surfaces = hasPicker
    ? current.surfaces.filter((entry) => entry.id !== surfaceId)
    : current.surfaces.map((entry) => (entry.id === surfaceId ? DEVICE_PICKER_SURFACE : entry));
  return {
    ...current,
    surfaces,
    activeSurfaceId:
      current.activeSurfaceId === surfaceId ? DEVICE_PICKER_SURFACE.id : current.activeSurfaceId,
  };
}
