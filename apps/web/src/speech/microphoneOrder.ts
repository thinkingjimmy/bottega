/**
 * [INPUT]: Device-local microphone settings and the browser's connected device list.
 * [OUTPUT]: The selected microphone ID and identification of synthetic default devices.
 * [POS]: Reads legacy microphone orders until the user saves a single selection.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ClientSettings } from "@t3tools/contracts";
import type { BrowserMicrophone } from "./browserMicrophones";

const ALIAS_DEVICE_IDS = new Set(["", "default", "communications"]);

export function isSystemDefaultDeviceId(deviceId: string): boolean {
  return ALIAS_DEVICE_IDS.has(deviceId);
}

export function preferredMicrophoneId(
  settings: Pick<ClientSettings, "voiceMicrophone" | "voiceMicrophones">,
  devices: readonly BrowserMicrophone[],
): string {
  if (settings.voiceMicrophones.length === 0)
    return isSystemDefaultDeviceId(settings.voiceMicrophone) ? "" : settings.voiceMicrophone;
  const entry = settings.voiceMicrophones.find(
    (candidate) =>
      candidate.kind === "default" ||
      devices.length === 0 ||
      devices.some(({ deviceId }) => deviceId === candidate.deviceId),
  );
  return entry?.kind === "device" ? entry.deviceId : "";
}
