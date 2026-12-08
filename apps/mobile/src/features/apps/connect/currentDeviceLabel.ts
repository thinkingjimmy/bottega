/**
 * [INPUT]: expo-device and react-native platform information.
 * [OUTPUT]: This device's Connect label, resolved through the pure naming rule, and the client metadata for Connect exchanges.
 * [POS]: Thin device-bound wrapper over deviceLabel.ts, separate so the pure rule stays import-free.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Device from "expo-device";
import { Platform } from "react-native";

import { authClientMetadata } from "../../../lib/authClientMetadata";

import { resolveMobileDeviceLabel } from "./deviceLabel";

export function currentDeviceLabel(): string {
  return resolveMobileDeviceLabel({
    os: Platform.OS,
    modelName: Device.modelName,
    deviceName: Device.deviceName,
    manufacturer: Device.manufacturer,
  });
}

/** Client metadata for Connect exchanges: the app identity with the real device name as the label. */
export function connectClientMetadata(appVersion?: string) {
  return { ...authClientMetadata(appVersion), label: currentDeviceLabel() };
}
