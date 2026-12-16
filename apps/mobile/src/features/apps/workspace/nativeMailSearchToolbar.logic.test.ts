/**
 * [INPUT]: Liquid Glass capability, device type, and native layout metrics.
 * [OUTPUT]: Zero-mock unit assertions for bottom mail search toolbar eligibility across iPhone, iPad, and Duo.
 * [POS]: Prevents iPad sheets from stranding filter buttons in a bottom toolbar after UIKit moves search to the header.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";
import { shouldUseNativeMailSearchToolbar } from "./nativeMailSearchToolbar.logic";

describe("shouldUseNativeMailSearchToolbar", () => {
  it("disables the bottom mail search toolbar on iPad so filter menus stay in the header", () => {
    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: true,
        deviceType: "pad",
        metrics: { horizontalSizeClass: "regular", verticalBarEdge: "none" },
      }),
    ).toBe(false);

    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: true,
        deviceType: "pad",
        metrics: null,
      }),
    ).toBe(false);
  });

  it("keeps the bottom mail search toolbar on iPhone when Liquid Glass is supported", () => {
    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: true,
        deviceType: "phone",
        metrics: null,
      }),
    ).toBe(true);

    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: false,
        deviceType: "phone",
        metrics: null,
      }),
    ).toBe(false);
  });

  it("keeps the bottom mail search toolbar on Duo when compact and hides it when regular with a vertical bar", () => {
    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: true,
        deviceType: "duo-folded",
        metrics: { horizontalSizeClass: "compact", verticalBarEdge: "left" },
      }),
    ).toBe(true);

    expect(
      shouldUseNativeMailSearchToolbar({
        liquidGlassSupported: true,
        deviceType: "duo-unfolded",
        metrics: { horizontalSizeClass: "regular", verticalBarEdge: "left" },
      }),
    ).toBe(false);
  });
});
