/**
 * [INPUT]: Device-local microphone settings and the browser's connected device list.
 * [OUTPUT]: The selected microphone ID and identification of synthetic default devices.
 * [POS]: Reads legacy microphone orders until the user saves a single selection.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ClientSettings, VoiceMicrophoneEntry } from "@t3tools/contracts/settings";
import type { BrowserMicrophone } from "./browserMicrophones";

const ALIAS_DEVICE_IDS = new Set(["", "default", "communications"]);
const SYSTEM_DEFAULT: VoiceMicrophoneEntry = { kind: "default" };

export function isSystemDefaultDeviceId(deviceId: string): boolean {
  return ALIAS_DEVICE_IDS.has(deviceId);
}

/**
 * The active microphone entry. Before permission the browser hides device ids, so the saved entry
 * stays selected until real device ids arrive.
 */
export function preferredMicrophone(
  settings: Pick<ClientSettings, "voiceMicrophone" | "voiceMicrophones">,
  devices: readonly BrowserMicrophone[],
): VoiceMicrophoneEntry {
  const order: ReadonlyArray<VoiceMicrophoneEntry> =
    settings.voiceMicrophones.length > 0
      ? settings.voiceMicrophones
      : settings.voiceMicrophone && !isSystemDefaultDeviceId(settings.voiceMicrophone)
        ? [{ kind: "device", deviceId: settings.voiceMicrophone, label: "" }, SYSTEM_DEFAULT]
        : [SYSTEM_DEFAULT];
  if (devices.every((device) => !device.deviceId)) return order[0] ?? SYSTEM_DEFAULT;
  return (
    order.find(
      (candidate) =>
        candidate.kind === "default" ||
        devices.some(({ deviceId }) => deviceId === candidate.deviceId),
    ) ?? SYSTEM_DEFAULT
  );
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
