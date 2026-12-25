import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { describe, expect, it } from "vite-plus/test";
import { mSource, type Msg } from "gt-react";

// bottega: Verify Tools settings visibility when an agent MCP server is turned off while the gateway is off.
import { hasVisibleToolsEnvironment } from "~/bottega/featureVisibility";

import {
  filterAvailableSettingsSearchItems,
  getSettingsSearchTargetScope,
  isSettingsSearchScopeAvailable,
  movedSettingsPath,
  searchSettings,
  SETTINGS_NAV_LABELS,
  SETTINGS_SEARCH_ITEMS,
  SETTINGS_SECTION_LABELS,
  settingsNavGroups,
  type SettingsSearchItem,
} from "./settingsSearch";

const ITEMS: ReadonlyArray<SettingsSearchItem> = [
  {
    id: "word-wrap",
    title: "Word wrap",
    to: "/settings/general",
    searchTerms: ["long lines in code previews"],
  },
  {
    id: "connections-environment",
    title: "My devices",
    to: "/settings/access",
    searchTerms: ["connect devices remote phone"],
  },
  {
    id: "providers",
    title: "Providers",
    to: "/settings/providers",
    searchTerms: ["claude codex agents"],
  },
  {
    id: "provider-updates",
    title: "Update checks",
    to: "/settings/general",
  },
  {
    id: "automatic-updates",
    title: "Automatic updates",
    to: "/settings/general",
  },
];

describe("searchSettings", () => {
  it("matches titles, sections, and remembered setting details", () => {
    expect(searchSettings("word", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    expect(searchSettings("devices", ITEMS).map((item) => item.id)).toEqual([
      "connections-environment",
    ]);
    expect(searchSettings("connect", ITEMS).map((item) => item.id)).toEqual([
      "connections-environment",
    ]);
    expect(searchSettings("claude", ITEMS).map((item) => item.id)).toEqual(["providers"]);
    expect(searchSettings("long lines", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    const spanish = (message: string | Msg) =>
      message === "Word wrap" ? "Ajuste de línea" : mSource(message);
    expect(searchSettings("ajuste", ITEMS, spanish).map((item) => item.id)).toEqual(["word-wrap"]);
    const accessItems: ReadonlyArray<SettingsSearchItem> = [
      { id: "connections-environment", title: "My devices", to: "/settings/access" },
    ];
    for (const [section, nav] of [
      ["Anslutning och åtkomst", "Anslut"],
      ["Page title", "Navigation: localized suffix"],
    ] as const) {
      const translate = (message: string | import("gt-react").Msg) =>
        message === SETTINGS_NAV_LABELS["/settings/access"]
          ? nav
          : message === SETTINGS_SECTION_LABELS["/settings/access"]
            ? section
            : mSource(message);
      for (const query of [section, nav]) {
        expect(
          searchSettings(query, accessItems, translate).map((item) => item.id),
          query,
        ).toEqual(["connections-environment"]);
      }
    }
    for (const query of ["fallback", "fallback agent", "fallback model"]) {
      expect(searchSettings(query)[0]).toMatchObject({
        id: "fallback-model",
        to: "/settings/threads",
        scope: "environment-defaults",
      });
    }
  });

  it("shows the Tools page in nav and search only when an environment has the Labs MCP gateway on", () => {
    for (const enabled of [false, true]) {
      const navPaths = settingsNavGroups(false, enabled).flatMap((group) => group.paths);
      const searchPaths = searchSettings(
        "mcp",
        filterAvailableSettingsSearchItems({
          hasCloudPublicConfig: false,
          hasEnvironment: true,
          hasProviderSettingsEnvironment: true,
          canManageLocalBackend: false,
          isWslSettingsRowVisible: false,
          hasThreadAutoSettlement: false,
          hasMcpGatewayEnvironment: enabled,
        }),
      ).map((item) => item.to);
      expect(navPaths.includes("/settings/tools")).toBe(enabled);
      // bottega: Settings → Tools stays hidden from search while mcp-gateway is hidden.
      expect(searchPaths.includes("/settings/tools")).toBe(enabled && !isHidden("mcp-gateway"));
    }

    // bottega: Keep Settings → Tools reachable to restore a turned-off agent MCP server even with MCP gateway off.
    expect(
      hasVisibleToolsEnvironment([
        {
          serverConfig: {
            settings: {
              mcpGatewayEnabled: false,
              disabledAgentMcpServers: [],
              mcpServers: {},
              projectSettingsOverrides: {},
            },
          },
        },
      ]),
    ).toBe(false);
    expect(
      hasVisibleToolsEnvironment([
        {
          serverConfig: {
            settings: {
              mcpGatewayEnabled: false,
              disabledAgentMcpServers: ["github"],
              mcpServers: {},
              projectSettingsOverrides: {},
            },
          },
        },
      ]),
    ).toBe(!isHidden("mcp-gateway") && !isHidden("mcp-sign-in-disable-server"));
    expect(
      hasVisibleToolsEnvironment([
        {
          serverConfig: {
            settings: {
              mcpGatewayEnabled: false,
              disabledAgentMcpServers: ["github"],
              mcpServers: {
                github: {
                  enabled: true,
                  transport: { type: "http", url: "https://example.com/mcp", headers: [] },
                },
              },
              projectSettingsOverrides: {},
            },
          },
        },
      ]),
    ).toBe(false);
  });

  it("finds settings by the section heading they sit under", () => {
    const ids = (query: string) => searchSettings(query).map((item) => item.id);
    expect(ids("creation")).toEqual(
      expect.arrayContaining([
        "storage-worktrees-location",
        "worktree-submodules",
        "start-from-origin",
      ]),
    );
    expect(ids("confirmations")).toEqual(
      expect.arrayContaining(["unpin-confirmation", "terminal-close-confirmation"]),
    );
    expect(ids("opening threads")).toEqual(["open-threads-at-last-user-message"]);
  });

  it("matches query words across fields and ranks the strongest result first", () => {
    expect(searchSettings("remote phone", ITEMS).map((item) => item.id)).toEqual([
      "connections-environment",
    ]);
    // bottega: Non-account pairing stays hidden from settings search, while linked environments routes to unified Connect.
    expect(searchSettings("same wi-fi").map((item) => item.id)).not.toContain("network-access");
    expect(searchSettings("linked environments")[0]).toMatchObject({
      id: "linked-environments",
      to: "/settings/access",
      targetId: "linked-environments",
    });
    expect(movedSettingsPath("/settings/connections", "")).toBe("/settings/access");
    expect(movedSettingsPath("/settings/connections", "linked-environments")).toBe(
      "/settings/access",
    );
  });

  it("hides desktop-only settings from browser search", () => {
    expect(SETTINGS_SEARCH_ITEMS.some((item) => item.id === "quit-confirmation")).toBe(true);
    // bottega: Custom desktop frontend Labs toggle is desktop-only and hidden in browser search.
    expect(SETTINGS_SEARCH_ITEMS.some((item) => item.id === "custom-desktop-frontend")).toBe(true);
    expect(searchSettings("hold to quit")).toEqual([]);
    expect(searchSettings("wsl")).toEqual([]);
    expect(searchSettings("update track")).toEqual([]);
    expect(searchSettings("custom desktop frontend")).toEqual([]);
  });

  it("hides settings whose controls are unavailable", () => {
    const available = filterAvailableSettingsSearchItems({
      hasCloudPublicConfig: false,
      hasEnvironment: false,
      hasProviderSettingsEnvironment: false,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    });

    const gatedIds = new Set<string>([
      "follow-change-request-templates",
      "git-fetch-interval",
      "network-access",
      "publish-agent-activity",
      "provider-health-check-interval",
      "source-control-writer-model",
      "review-guide-model",
      "review-guide-instructions",
      "source-control-writing-style",
      "t3-connect",
      "hold-webhooks-while-offline",
      "tailscale-https",
      "wsl-backend",
      "auto-settle-inactive-threads",
      "auto-settle-merged-threads",
      "days-before-auto-settle",
      "linked-environments",
      "agent-feedback",
    ]);
    expect(available.map((item) => item.id).filter((id) => gatedIds.has(id))).toEqual([]);
  });

  it("shows linked environments under Connect only when a peer-link host is available", () => {
    const availability = {
      hasCloudPublicConfig: false,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      localEnvironmentDisabled: true,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    };
    const results = (hasPeerLinkHost: boolean) =>
      searchSettings(
        "linked environments",
        filterAvailableSettingsSearchItems({ ...availability, hasPeerLinkHost }),
      );
    expect(results(false).map((item) => item.id)).not.toContain("linked-environments");
    expect(results(true)).toContainEqual(
      expect.objectContaining({
        id: "linked-environments",
        to: "/settings/access",
        targetId: "linked-environments",
      }),
    );
  });

  it("finds the Welcome page only where a primary computer can open it", () => {
    const availability = {
      hasCloudPublicConfig: true,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    };
    const ids = (hasPrimaryEnvironment: boolean) =>
      searchSettings(
        "welcome page",
        filterAvailableSettingsSearchItems({ ...availability, hasPrimaryEnvironment }),
      ).map((item) => item.id);
    // Hosted web reaches remote computers but has no primary one to set up.
    expect(ids(false)).not.toContain("welcome-page");
    expect(ids(true)).toContain("welcome-page");
  });

  it("finds keybinding commands by label, command id, and default key", () => {
    expect(searchSettings("toggle sidebar")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("sidebar.toggle")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("mod+b")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("copy link")[0]).toMatchObject({
      id: "keybinding-thread.copyReference",
      to: "/settings/keybindings",
    });
  });

  it("opens Labs search results under All environments", () => {
    const labsItems = filterAvailableSettingsSearchItems({
      hasCloudPublicConfig: true,
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: true,
      isWslSettingsRowVisible: true,
      hasThreadAutoSettlement: true,
      hasPrimaryEnvironment: true,
      managedTunnelActive: true,
      hasPeerLinkHost: true,
      hasFastWorktreeCheckoutEnvironment: true,
      hasAgentFeedbackEnvironment: true,
      hasTextGeneratorsEnvironment: true,
      hasSecretProvidersEnvironment: true,
      hasMcpGatewayEnvironment: true,
    }).filter((item) => item.to === "/settings/labs");

    const blockedInAllScope = labsItems
      .filter(
        (item) =>
          !isSettingsSearchScopeAvailable(getSettingsSearchTargetScope(item.id)!.scope, "all"),
      )
      .map((item) => item.id);

    expect(blockedInAllScope).toEqual(["worktree-fast-checkout"]);
  });
});

describe("movedSettingsPath", () => {
  // bottega: Legacy General and Labs sidebar anchors redirect to Appearance.
  it("redirects legacy General and Labs sidebar anchors to Appearance", () => {
    expect(movedSettingsPath("/settings/general", "sidebar")).toBe("/settings/appearance");
    expect(movedSettingsPath("/settings/general", "working-shelf")).toBe("/settings/appearance");
    expect(movedSettingsPath("/settings/labs", "boring-sidebar")).toBe("/settings/appearance");
  });

  it("opens commit and pull request writing targets from project and checkout scopes", () => {
    for (const id of ["source-control-writing-style", "follow-change-request-templates"]) {
      const scope = getSettingsSearchTargetScope(id)!.scope;
      expect(isSettingsSearchScopeAvailable(scope, "project")).toBe(true);
      expect(isSettingsSearchScopeAvailable(scope, "checkout")).toBe(true);
    }
  });
});
