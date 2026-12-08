/**
 * [INPUT]: Synthetic platform, model, device, and manufacturer values.
 * [OUTPUT]: Unit tests for the mobile Connect device label rules.
 * [POS]: Regression tests for deviceLabel.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveMobileDeviceLabel } from "./deviceLabel";

describe("resolveMobileDeviceLabel", () => {
  it("uses a real user-given device name on iOS", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "ios",
        modelName: "iPhone 16 Pro",
        deviceName: "Jimmy's iPhone",
        manufacturer: "Apple",
      }),
    ).toBe("Jimmy's iPhone");
  });

  it("uses the model name on iOS when the device name is generic", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "ios",
        modelName: "iPhone 16 Pro",
        deviceName: "iPhone",
        manufacturer: "Apple",
      }),
    ).toBe("iPhone 16 Pro");
  });

  it("names the app on iOS when no real name is known", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "ios",
        modelName: null,
        deviceName: null,
        manufacturer: "Apple",
      }),
    ).toBe("Bottega Mobile");
    expect(
      resolveMobileDeviceLabel({
        os: "ios",
        modelName: "  ",
        deviceName: "iPad",
        manufacturer: "Apple",
      }),
    ).toBe("Bottega Mobile");
  });

  it("prefers the device name on Android", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: "Pixel 9",
        deviceName: "Jimmy's Pixel",
        manufacturer: "Google",
      }),
    ).toBe("Jimmy's Pixel");
  });

  it("prepends the manufacturer when the model does not start with it", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: "Pixel 9",
        deviceName: null,
        manufacturer: "Google",
      }),
    ).toBe("Google Pixel 9");
  });

  it("does not duplicate the manufacturer when the model already starts with it", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: "Google Pixel 9",
        deviceName: null,
        manufacturer: "google",
      }),
    ).toBe("Google Pixel 9");
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: "Pixel 9",
        deviceName: null,
        manufacturer: null,
      }),
    ).toBe("Pixel 9");
  });

  it("names the app on Android when nothing is known", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: null,
        deviceName: null,
        manufacturer: null,
      }),
    ).toBe("Bottega Mobile");
    expect(
      resolveMobileDeviceLabel({
        os: "android",
        modelName: null,
        deviceName: null,
        manufacturer: null,
      }),
    ).toBe("Bottega Mobile");
  });

  it("names the app on any other platform", () => {
    expect(
      resolveMobileDeviceLabel({
        os: "web",
        modelName: "Pixel 9",
        deviceName: null,
        manufacturer: "Google",
      }),
    ).toBe("Bottega Mobile");
  });

  it("caps the label at 64 characters", () => {
    const label = resolveMobileDeviceLabel({
      os: "android",
      modelName: null,
      deviceName: "A".repeat(80),
      manufacturer: null,
    });
    expect(label).toHaveLength(64);
  });
});
