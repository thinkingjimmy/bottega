/**
 * [INPUT]: Browser media devices and device-local client settings.
 * [OUTPUT]: Connected microphones, the saved microphone selection, and the recording device ID.
 * [POS]: Shared by browser dictation and its Settings and setup controls.
 * [PROTOCOL]: Update this header when making changes.
 */
import { getClientSettings, updateClientSettings } from "../hooks/useSettings";
import { isSystemDefaultDeviceId, preferredMicrophoneId } from "./microphoneOrder";
import { msg } from "gt-react";
import { m } from "../i18n/messages";

export type BrowserMicrophone = Pick<MediaDeviceInfo, "deviceId" | "label">;

export async function listBrowserMicrophones(): Promise<BrowserMicrophone[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter(({ kind, deviceId }) => kind === "audioinput" && !isSystemDefaultDeviceId(deviceId))
    .map(({ deviceId, label }, index) => ({
      deviceId,
      label: label || m(msg("Microphone {number}", { number: index + 1 })),
    }));
}

export function selectBrowserMicrophone(deviceId: string): Promise<void> {
  return updateClientSettings({ voiceMicrophone: deviceId, voiceMicrophones: [] });
}

export async function chooseRecordingMicrophone(): Promise<string> {
  const settings = getClientSettings();
  if (settings.voiceMicrophones.length === 0) return preferredMicrophoneId(settings, []);
  // bottega: Existing installations can still carry an order until the user makes a choice.
  const devices = await listBrowserMicrophones().catch(() => []);
  return preferredMicrophoneId(getClientSettings(), devices);
}
