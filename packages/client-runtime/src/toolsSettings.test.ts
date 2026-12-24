/**
 * [INPUT]: MCP gateway server snapshots, saved MCP server configs, and discovered agent MCP server entries.
 * [OUTPUT]: Unit test coverage for Settings → Tools grouping, status notes, gateway-off impact, import matching, sorting, and source formatting.
 * [POS]: Unit tests for `toolsSettings.logic.ts` in the web settings panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  McpServerName,
  suggestMcpServerName,
  type AgentMcpServer,
  type AgentMcpServerSource,
  type McpServerConfig,
} from "@t3tools/contracts/agentTools";
import type { McpGatewayServer } from "@t3tools/contracts/provider";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import {
  agentMcpServerList,
  ALL_AGENTS,
  classifyMcpServerGroup,
  configOf,
  formatAgentSourcesCompact,
  formatAgentSourcesDetail,
  gatewayOffImpact,
  groupMcpServers,
  isAgentMcpServerInT3,
  mcpServerNote,
} from "./toolsSettings.ts";

function gatewayServer(
  name: string,
  overrides: Partial<Omit<McpGatewayServer, "name">> = {},
): McpGatewayServer {
  return {
    name: McpServerName.make(name),
    summary: `https://${name}.example/mcp`,
    signIn: "no-sign-in",
    ...overrides,
  };
}

function agentSource(overrides: Partial<AgentMcpServerSource> = {}): AgentMcpServerSource {
  return {
    agent: "Claude",
    driver: ProviderDriverKind.make("claudeAgent"),
    file: "~/.claude.json",
    ...overrides,
  };
}

function agentServer(
  name: string,
  overrides: Partial<Omit<AgentMcpServer, "name" | "transport">> & {
    readonly transport?: AgentMcpServer["transport"] | undefined;
  } = {},
): AgentMcpServer {
  const { transport, ...rest } = overrides;
  const resolvedTransport =
    "transport" in overrides
      ? transport
      : {
          type: "http" as const,
          url: `https://${name.toLowerCase()}.example/mcp`,
          headers: [],
        };
  return {
    name,
    ...(resolvedTransport !== undefined ? { transport: resolvedTransport } : {}),
    valuesToEnter: [],
    dropped: [],
    sources: [agentSource()],
    ...rest,
  };
}

describe("toolsSettings.logic", () => {
  it("reads own server configs without falling through to Object.prototype", () => {
    const github: McpServerConfig = {
      enabled: true,
      transport: { type: "http", url: "https://github.example/mcp", headers: [] },
    };
    const configs: Readonly<Record<string, McpServerConfig>> = { github };

    expect(configOf(configs, "github")).toBe(github);
    expect(configOf(configs, "constructor")).toBeUndefined();
    expect(configOf(configs, "toString")).toBeUndefined();
  });

  it("groups MCP servers by sign-in state, orders each bucket, and controls header visibility", () => {
    const servers: ReadonlyArray<McpGatewayServer> = [
      gatewayServer("zeta-off", { signIn: "no-sign-in", unavailable: "turned-off" }),
      gatewayServer("plain-http", { signIn: "signed-out", unavailable: "insecure-address" }),
      gatewayServer("local-cmd", { signIn: "no-sign-in", unavailable: "runs-locally" }),
      gatewayServer("alpha-down", { signIn: "unreachable" }),
      gatewayServer("beta-ready", { signIn: "no-sign-in" }),
      gatewayServer("signed-in-off", { signIn: "signed-in", unavailable: "turned-off" }),
      gatewayServer("linear", { signIn: "signed-in", unavailable: "labs-off" }),
      gatewayServer("github", { signIn: "signed-in" }),
      gatewayServer("notion", { signIn: "signed-out", unavailable: "labs-off" }),
      gatewayServer("figma", { signIn: "signed-out" }),
    ];

    expect(
      classifyMcpServerGroup(
        gatewayServer("x", { signIn: "signed-out", unavailable: "turned-off" }),
      ),
    ).toBe("other");
    expect(
      classifyMcpServerGroup(gatewayServer("x", { signIn: "signed-out", unavailable: "labs-off" })),
    ).toBe("needs-sign-in");

    const grouped = groupMcpServers(servers);
    expect(grouped.showGroupHeaders).toBe(true);
    expect(
      grouped.groups.map((entry) => ({
        group: entry.group,
        names: entry.servers.map((server) => server.name),
      })),
    ).toEqual([
      { group: "signed-in", names: ["github", "linear", "signed-in-off"] },
      { group: "needs-sign-in", names: ["figma", "notion"] },
      {
        group: "other",
        names: ["alpha-down", "beta-ready", "local-cmd", "plain-http", "zeta-off"],
      },
    ]);

    expect(groupMcpServers([]).showGroupHeaders).toBe(false);
    expect(groupMcpServers([gatewayServer("beta-ready")]).showGroupHeaders).toBe(false);
    expect(
      groupMcpServers([gatewayServer("github", { signIn: "signed-in" })]).showGroupHeaders,
    ).toBe(true);
    expect(
      groupMcpServers([gatewayServer("figma", { signIn: "signed-out" })]).showGroupHeaders,
    ).toBe(true);
  });

  it("derives compact row notes only when the group heading alone is insufficient", () => {
    const httpWithHeaders: McpServerConfig = {
      enabled: true,
      transport: {
        type: "http",
        url: "https://api.example/mcp",
        headers: [{ name: "Authorization", value: "${TOKEN}", sensitive: false }],
      },
    };
    const httpNoHeaders: McpServerConfig = {
      enabled: true,
      transport: { type: "http", url: "https://api.example/mcp", headers: [] },
    };

    expect(mcpServerNote(gatewayServer("a", { signIn: "signed-in" }), httpNoHeaders)).toBeNull();
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-in", unavailable: "labs-off" }),
        httpNoHeaders,
      ),
    ).toBeNull();
    expect(mcpServerNote(gatewayServer("a", { signIn: "signed-out" }), httpNoHeaders)).toBeNull();
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-out", unavailable: "labs-off" }),
        httpNoHeaders,
      ),
    ).toBeNull();

    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-in", unavailable: "turned-off" }),
        undefined,
      ),
    ).toEqual({ kind: "signed-in-turned-off", tone: "warning" });
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-in", unavailable: "runs-locally" }),
        undefined,
      ),
    ).toEqual({ kind: "signed-in-local", tone: "warning" });
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-in", unavailable: "insecure-address" }),
        undefined,
      ),
    ).toEqual({ kind: "signed-in-insecure", tone: "warning" });

    expect(mcpServerNote(gatewayServer("a", { signIn: "unreachable" }), undefined)).toEqual({
      kind: "unreachable",
      tone: "error",
    });
    expect(mcpServerNote(gatewayServer("a", { signIn: "no-sign-in" }), httpWithHeaders)).toEqual({
      kind: "headers",
      tone: "ready",
    });
    expect(mcpServerNote(gatewayServer("a", { signIn: "no-sign-in" }), httpNoHeaders)).toEqual({
      kind: "no-sign-in",
      tone: "ready",
    });
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "no-sign-in", unavailable: "runs-locally" }),
        undefined,
      ),
    ).toEqual({ kind: "local", tone: "ready" });
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "signed-out", unavailable: "insecure-address" }),
        undefined,
      ),
    ).toEqual({ kind: "insecure", tone: "warning" });
    expect(
      mcpServerNote(
        gatewayServer("a", { signIn: "no-sign-in", unavailable: "turned-off" }),
        undefined,
      ),
    ).toEqual({ kind: "turned-off", tone: "muted" });
  });

  it("summarizes Labs gateway-off impact across OAuth servers", () => {
    const signedInOff = gatewayServer("linear", { signIn: "signed-in", unavailable: "labs-off" });
    const signedOutOff = gatewayServer("figma", { signIn: "signed-out", unavailable: "labs-off" });
    const noSignInOff = gatewayServer("docs", { signIn: "no-sign-in", unavailable: "labs-off" });
    const turnedOff = gatewayServer("old", { signIn: "signed-in", unavailable: "turned-off" });

    expect(gatewayOffImpact(true, [signedInOff, signedOutOff])).toBeNull();
    expect(gatewayOffImpact(false, [noSignInOff, turnedOff])).toBeNull();
    expect(gatewayOffImpact(false, [signedOutOff, noSignInOff])).toBe("sign-in");
    expect(gatewayOffImpact(false, [signedInOff, turnedOff])).toBe("use");
    expect(gatewayOffImpact(false, [signedInOff, signedOutOff])).toBe("sign-in-and-use");
  });

  it("matches imported agent servers by normalized/numbered name, exact args, and variables", () => {
    const configs: Readonly<Record<string, McpServerConfig>> = {
      "my-api": {
        enabled: true,
        transport: {
          type: "http",
          url: "https://other.example/mcp",
          headers: [],
        },
      },
      "my-api-2": {
        enabled: true,
        transport: {
          type: "http",
          url: "https://api.example/mcp",
          headers: [
            { name: "Authorization", value: "", sensitive: true, valueRedacted: true },
            { name: "X-Env", value: "${APP_ENV}", sensitive: false },
          ],
        },
      },
      "my-api-work": {
        enabled: true,
        transport: { type: "http", url: "https://work.example/mcp", headers: [] },
      },
      runner: {
        enabled: true,
        transport: {
          type: "stdio",
          command: "npx",
          args: ["-y", "a b"],
          env: [],
        },
      },
    };

    expect(
      isAgentMcpServerInT3(
        agentServer("My API", {
          transport: {
            type: "http",
            url: "https://api.example/mcp",
            headers: [
              { name: "Authorization", value: "", sensitive: true },
              { name: "X-Env", value: "${APP_ENV}", sensitive: false },
            ],
          },
        }),
        configs,
      ),
    ).toBe(true);

    // Different non-sensitive `${NAME}` value stays importable.
    expect(
      isAgentMcpServerInT3(
        agentServer("My API", {
          transport: {
            type: "http",
            url: "https://api.example/mcp",
            headers: [
              { name: "Authorization", value: "", sensitive: true },
              { name: "X-Env", value: "${OTHER_ENV}", sensitive: false },
            ],
          },
        }),
        configs,
      ),
    ).toBe(false);

    // Non-numeric suffix does not count as an imported collision of the same base name.
    expect(
      isAgentMcpServerInT3(
        agentServer("My API", {
          transport: { type: "http", url: "https://work.example/mcp", headers: [] },
        }),
        configs,
      ),
    ).toBe(false);

    // Arguments compare element-by-element rather than by joined summary string.
    expect(
      isAgentMcpServerInT3(
        agentServer("runner", {
          transport: { type: "stdio", command: "npx", args: ["-y", "a", "b"], env: [] },
        }),
        configs,
      ),
    ).toBe(false);

    // Unsupported SSE servers have no transport and are never considered added.
    expect(
      isAgentMcpServerInT3(
        agentServer("legacy", { transport: undefined, unsupported: "sse" }),
        configs,
      ),
    ).toBe(false);
  });

  it("sorts discovered agent servers as importable first, already added next, and unsupported last", () => {
    const configs: Readonly<Record<string, McpServerConfig>> = {
      github: {
        enabled: true,
        transport: { type: "http", url: "https://github.example/mcp", headers: [] },
      },
    };
    const { servers: sorted } = agentMcpServerList(
      [
        agentServer("sse-only", { transport: undefined, unsupported: "sse" }),
        agentServer("github"),
        agentServer("zebra"),
        agentServer("alpha"),
      ],
      { disabledAgentMcpServers: [], mcpServers: configs, projectSettingsOverrides: {} },
      ALL_AGENTS,
    );

    expect(sorted.map((server) => server.name)).toEqual(["alpha", "zebra", "github", "sse-only"]);
  });

  it("formats compact and detailed agent source lists with deduplication", () => {
    const sources: ReadonlyArray<AgentMcpServerSource> = [
      agentSource({ agent: "Claude", file: "~/.claude.json" }),
      agentSource({ agent: "Claude", file: "~/.claude/settings.json" }),
      agentSource({
        agent: "Codex",
        driver: ProviderDriverKind.make("codex"),
        file: "/repo/a/.codex/config.toml",
        project: "/workspace/work/app",
      }),
      agentSource({
        agent: "Codex",
        driver: ProviderDriverKind.make("codex"),
        file: "/repo/b/.codex/config.toml",
        project: "/workspace/other/app",
      }),
      agentSource({
        agent: "Codex",
        driver: ProviderDriverKind.make("codex"),
        file: "/repo/a/.codex/config.toml",
        project: "/workspace/work/app",
      }),
    ];

    expect(formatAgentSourcesCompact(sources)).toBe("Claude, Codex · app");
    expect(formatAgentSourcesDetail(sources)).toBe(
      [
        "Claude (~/.claude.json)",
        "Claude (~/.claude/settings.json)",
        "Codex · /workspace/work/app (/repo/a/.codex/config.toml)",
        "Codex · /workspace/other/app (/repo/b/.codex/config.toml)",
      ].join("\n"),
    );
  });

  it("recognizes the numbered name an import picks for a long or reserved name", () => {
    const transport = { type: "http", url: "https://tracker.example/mcp", headers: [] } as const;
    const saved: McpServerConfig = { enabled: true, transport };
    for (const [name, taken] of [
      ["a".repeat(60), new Set(["a".repeat(48)])],
      ["t3-code", new Set(["t3-code-2"])],
    ] as const) {
      const server = agentServer(name, { transport, sources: [] });
      const imported = suggestMcpServerName(name, taken);
      expect(isAgentMcpServerInT3(server, { [imported]: saved })).toBe(true);
      expect(
        isAgentMcpServerInT3(server, {
          [imported]: { ...saved, transport: { ...transport, url: "https://other.example/mcp" } },
        }),
      ).toBe(false);
    }
  });
});
