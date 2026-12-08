/**
 * [INPUT]: Platform OS and expo-device model, device, and manufacturer names.
 * [OUTPUT]: The device label this phone or tablet presents to computers over Connect.
 * [POS]: Pure naming rule for the mobile Connect identity, kept free of expo and react-native imports so unit tests can load it.
 * [PROTOCOL]: Update this header when making changes.
 */

const MAX_LABEL_LENGTH = 64;

function trimmedOrNull(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function cap(label: string): string {
  return [...label].slice(0, MAX_LABEL_LENGTH).join("");
}

export function resolveMobileDeviceLabel(input: {
  readonly os: string;
  readonly modelName: string | null;
  readonly deviceName: string | null;
  readonly manufacturer: string | null;
}): string {
  const model = trimmedOrNull(input.modelName);
  const device = trimmedOrNull(input.deviceName);
  const manufacturer = trimmedOrNull(input.manufacturer);

  if (input.os === "ios") {
    // iOS 16+ reports the deviceName as the generic "iPhone" without a special
    // entitlement; only a real user-given name is worth presenting. With no real
    // name the app name lets the computer pick a localized fallback by OS.
    if (device && !/^(iphone|ipad|ipod touch)$/i.test(device)) return cap(device);
    if (model) return cap(model);
  }

  if (input.os === "android") {
    if (device) return cap(device);
    if (model) {
      if (!manufacturer || model.toLowerCase().startsWith(manufacturer.toLowerCase())) {
        return cap(model);
      }
      return cap(`${manufacturer} ${model}`);
    }
  }

  // With no real name the app name lets the computer pick a localized fallback by OS.
  // oxlint-disable-next-line t3code/no-untranslated-copy -- product name
  return "Bottega Mobile";
}
