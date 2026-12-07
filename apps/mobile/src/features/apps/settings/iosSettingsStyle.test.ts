/**
 * [INPUT]: Platform, sidebar, and split-view flags for mobile Settings routes.
 * [OUTPUT]: Unit coverage for compact vs split Android and iOS Settings presentation rules.
 * [POS]: Guards Android portrait Settings against falling back into flat sidebar or Material sheet chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import { resolveSettingsListPresentation, resolveSettingsScreenLayout } from "./iosSettingsStyle";

describe("resolveSettingsListPresentation", () => {
  it("uses grouped cards, visible title, and home dock on compact Android phones", () => {
    expect(
      resolveSettingsListPresentation({
        platform: "android",
        sidebar: false,
        usesSplitView: false,
      }),
    ).toEqual({
      useSidebarList: false,
      showTitle: true,
      showHomeDock: true,
      hideSearch: false,
    });
  });

  it("keeps the flat sidebar with title and home dock in Android split view", () => {
    expect(
      resolveSettingsListPresentation({
        platform: "android",
        sidebar: true,
        usesSplitView: true,
      }),
    ).toEqual({
      useSidebarList: true,
      showTitle: true,
      showHomeDock: true,
      hideSearch: false,
    });
  });

  it("hides search and home dock in a retained Android sidebar after folding to compact width", () => {
    expect(
      resolveSettingsListPresentation({
        platform: "android",
        sidebar: true,
        usesSplitView: false,
      }),
    ).toEqual({
      useSidebarList: true,
      showTitle: true,
      showHomeDock: false,
      hideSearch: true,
    });
  });

  it("keeps iOS compact cards and iPad split sidebar behavior unchanged", () => {
    expect(
      resolveSettingsListPresentation({
        platform: "ios",
        sidebar: false,
        usesSplitView: false,
      }),
    ).toEqual({
      useSidebarList: false,
      showTitle: true,
      showHomeDock: false,
      hideSearch: false,
    });
    expect(
      resolveSettingsListPresentation({
        platform: "ios",
        sidebar: true,
        usesSplitView: true,
      }),
    ).toEqual({
      useSidebarList: true,
      showTitle: true,
      showHomeDock: false,
      hideSearch: false,
    });
  });
});

describe("resolveSettingsScreenLayout", () => {
  it("uses a full-bleed screen surface without a back button on compact Android Settings Home", () => {
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: false,
        splitSettings: false,
        pane: "content",
        workspaceRoot: true,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: undefined,
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: false,
      backMode: "none",
    });
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: false,
        splitSettings: false,
        pane: "content",
        workspaceRoot: true,
        cover: false,
        hasReturnToWorkspace: true,
      }),
    ).toEqual({
      androidPanel: undefined,
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: false,
      backMode: "return",
    });
  });

  it("uses a full-bleed screen surface and normal back action on compact Android Settings sub-pages", () => {
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: false,
        splitSettings: false,
        pane: "content",
        workspaceRoot: false,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: undefined,
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: false,
      backMode: "back",
    });
  });

  it("separates Android split sidebar drawer and split content panels", () => {
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: true,
        splitSettings: true,
        pane: "sidebar",
        workspaceRoot: true,
        cover: false,
        hasReturnToWorkspace: true,
      }),
    ).toEqual({
      androidPanel: "sidebar",
      surfaceClassName: "bg-drawer",
      wrapWithScreenContent: false,
      backMode: "sidebar-return",
    });
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: false,
        splitSettings: true,
        pane: "content",
        workspaceRoot: false,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: "content",
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: false,
      backMode: "back",
    });
    expect(
      resolveSettingsScreenLayout({
        platform: "android",
        sidebarList: false,
        splitSettings: true,
        pane: "content",
        workspaceRoot: true,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: "content",
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: false,
      backMode: "none",
    });
  });

  it("preserves iOS root vs sheet surfaces", () => {
    expect(
      resolveSettingsScreenLayout({
        platform: "ios",
        sidebarList: false,
        splitSettings: false,
        pane: "content",
        workspaceRoot: true,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: undefined,
      surfaceClassName: "bg-screen",
      wrapWithScreenContent: true,
      backMode: "none",
    });
    expect(
      resolveSettingsScreenLayout({
        platform: "ios",
        sidebarList: false,
        splitSettings: false,
        pane: "content",
        workspaceRoot: false,
        cover: false,
        hasReturnToWorkspace: false,
      }),
    ).toEqual({
      androidPanel: undefined,
      surfaceClassName: "bg-sheet",
      wrapWithScreenContent: true,
      backMode: "back",
    });
  });
});
