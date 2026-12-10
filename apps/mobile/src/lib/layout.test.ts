import { describe, expect, it } from "vite-plus/test";

import {
  alignListPaneToHinge,
  deriveLayout,
  deriveWorkspacePaneLayout,
  nativeInspectorColumnWidth,
} from "./layout";

describe("native workspace sizing", () => {
  it.each([
    { width: 669, height: 951, hasHinge: true, nativeWorkspace: true },
    { width: 669, height: 951, hasHinge: false, nativeWorkspace: true },
  ])(
    "tiles the list beside the detail in an unfolded Duo or regular iPad window: %j",
    ({ nativeWorkspace, ...size }) => {
      const nativeMetrics = {
        ...size,
        horizontalSizeClass: "regular" as const,
        verticalBarEdge: "none" as const,
        safeArea: { top: 24, bottom: 20, left: 0, right: 0 },
        reservedRegions: [],
      };
      const layout = deriveLayout({ ...size, nativeMetrics, nativeWorkspace });
      expect(layout.variant).toBe("expanded");
      expect(layout.listPaneWidth).toBe(size.width === 951 ? 304 : 280);
      for (const primarySidebarPreferredVisible of [true, false]) {
        expect(
          deriveWorkspacePaneLayout({
            layout,
            viewportWidth: size.width,
            primarySidebarPreferredVisible,
            auxiliaryPanePreferredVisible: false,
          }).contentPaneWidth,
        ).toBe(
          primarySidebarPreferredVisible ? size.width - (layout.listPaneWidth ?? 0) : size.width,
        );
      }
    },
  );

  it.each([
    { width: 600, horizontalSizeClass: "regular" as const, split: true },
    { width: 599, horizontalSizeClass: "regular" as const, split: false },
    { width: 715, horizontalSizeClass: "compact" as const, split: false },
  ])("respects UIKit collapse and native column minimums: %j", ({ split, ...size }) => {
    const nativeMetrics = {
      ...size,
      height: 800,
      verticalBarEdge: "none" as const,
      safeArea: { top: 32, bottom: 20, left: 0, right: 0 },
      reservedRegions: [],
    };
    expect(
      deriveLayout({ ...nativeMetrics, nativeMetrics, nativeWorkspace: true }).usesSplitView,
    ).toBe(split);
  });
});

describe("width classes", () => {
  it.each([
    { width: 599, height: 900, variant: "compact" },
    { width: 600, height: 900, variant: "medium" },
    { width: 720, height: 900, variant: "expanded" },
    { width: 900, height: 599, variant: "compact" },
  ] as const)("classes a window without native columns by size: %j", ({ variant, ...size }) => {
    expect(deriveLayout(size).variant).toBe(variant);
  });
});

describe("deriveWorkspacePaneLayout", () => {
  it.each([
    { width: 344, hinge: null, sidebar: true, supported: false },
    { width: 640, hinge: null, sidebar: true, supported: false },
    { width: 640, hinge: null, sidebar: false, supported: false },
    { width: 784, hinge: { x: 382, width: 20 }, sidebar: true, supported: false },
    { width: 1_024, hinge: null, sidebar: true, supported: true },
  ])(
    "uses the Android inspector column only where the panes fit ($width wide, sidebar $sidebar, hinge $hinge)",
    ({ width, hinge, sidebar, supported }) => {
      const layout = alignListPaneToHinge({
        layout: deriveLayout({ width, height: 820, androidWorkspace: true }),
        viewportWidth: width,
        leadingWidth: 0,
        hinge,
      });
      expect(
        deriveWorkspacePaneLayout({
          layout,
          viewportWidth: width,
          primarySidebarFloats: false,
          primarySidebarPreferredVisible: sidebar,
          auxiliaryPanePreferredVisible: true,
        }),
      ).toMatchObject({
        supportsAuxiliaryPane: supported,
        auxiliaryPaneVisible: supported,
        primarySidebarWidth: layout.listPaneWidth,
      });
    },
  );

  it.each([
    { width: 1_194, height: 834, horizontalSafeArea: 0, fraction: 0.4, suppressed: false },
    { width: 1_032, height: 1_376, horizontalSafeArea: 0, fraction: 0.4, suppressed: true },
  ])(
    "steps the sidebar aside for the native inspector only when the page gets too narrow ($width wide)",
    ({ width, height, horizontalSafeArea, fraction, suppressed }) => {
      const layout = deriveLayout({ width, height });
      for (const primarySidebarPreferredVisible of [true, false]) {
        expect(
          deriveWorkspacePaneLayout({
            layout,
            viewportWidth: width,
            horizontalSafeArea,
            nativeWorkspace: true,
            primarySidebarPreferredVisible,
            auxiliaryPanePreferredVisible: true,
            nativeInspectorWidth: nativeInspectorColumnWidth({
              viewportWidth: width,
              horizontalSafeArea,
              fraction,
            }),
          }),
        ).toMatchObject({
          primarySidebarVisible: primarySidebarPreferredVisible && !suppressed,
          primarySidebarSuppressedByAuxiliary: primarySidebarPreferredVisible && suppressed,
          auxiliaryPaneVisible: true,
        });
      }
    },
  );

  // bottega: Verify deriveWorkspacePaneLayout wires resized sidebar width into content width and inspector suppression.
  it("applies a resized primary sidebar width and steps it aside when an opened inspector no longer fits", () => {
    const layout = deriveLayout({ width: 1_280, height: 800, androidWorkspace: true });

    expect(
      deriveWorkspacePaneLayout({
        layout,
        viewportWidth: 1_280,
        primarySidebarPreferredVisible: true,
        primarySidebarPreferredWidth: 460,
        primarySidebarResizeEnabled: true,
        primarySidebarReservedWidth: 4,
        auxiliaryPanePreferredVisible: false,
      }),
    ).toMatchObject({
      primarySidebarVisible: true,
      primarySidebarWidth: 460,
      primarySidebarResizable: true,
      contentPaneWidth: 820,
    });

    expect(
      deriveWorkspacePaneLayout({
        layout,
        viewportWidth: 1_280,
        primarySidebarPreferredVisible: true,
        primarySidebarPreferredWidth: 500,
        primarySidebarResizeEnabled: true,
        auxiliaryPanePreferredVisible: true,
        auxiliaryPanePreferredWidth: 480,
      }),
    ).toMatchObject({
      primarySidebarVisible: false,
      primarySidebarSuppressedByAuxiliary: true,
      primarySidebarResizable: false,
      auxiliaryPaneVisible: true,
    });
  });
});
