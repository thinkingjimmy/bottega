/**
 * [INPUT]: Pure inline-question MCP isolation helpers (`mcpIsolation.ts`).
 * [OUTPUT]: Unit tests verifying third-party MCP quarantine, fail-closed Codex config verification (including unreadable config and undisableable dotted server names), and single-server Codex MCP override construction.
 * [POS]: Unit test suite for Bottega Inline Questions MCP isolation policy (F3/F20).
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import { describe, expect, it } from "@effect/vitest";

import {
  buildCodexInlineQuestionMcpOverrides,
  isCodexInlineQuestionMcpIsolated,
  resolveInlineQuestionMcpIsolation,
} from "./mcpIsolation.ts";

describe("mcpIsolation", () => {
  it("quarantines configured and discovered third-party MCP servers while keeping Bottega built-ins unblocked", () => {
    const result = resolveInlineQuestionMcpIsolation({
      configured: {
        servers: [
          { name: "github", transport: "http", url: "https://example.com/mcp" } as never,
          { name: "bottega", transport: "http", url: "http://127.0.0.1/mcp" } as never,
        ],
        disabledSkills: [],
        disabledAgentMcpServers: ["linear"],
        fingerprint: "fp-1",
      },
      discoveredAgentMcpNames: ["figma", "t3-code", "linear"],
    });

    expect(result.browserToolsAvailable).toBe(false);
    expect(result.deviceToolsAvailable).toBe(false);
    expect(result.routedFingerprint).toBeUndefined();
    expect(result.disabledAgentMcpServers).toEqual(["linear", "github", "figma"]);
  });

  it("fails closed when Codex MCP config could not be read or contains undisableable dotted servers", () => {
    const inlineSession = { inlineQuestionEntryId: "iqe:1" } as never;
    const normalSession = {} as never;

    expect(
      isCodexInlineQuestionMcpIsolated({ mcpSession: normalSession, configReadOk: false }),
    ).toBe(true);
    expect(
      isCodexInlineQuestionMcpIsolated({ mcpSession: inlineSession, configReadOk: false }),
    ).toBe(false);
    expect(
      isCodexInlineQuestionMcpIsolated({
        mcpSession: inlineSession,
        configReadOk: true,
        undisableableMcpServers: ["acme.internal"],
      }),
    ).toBe(false);
    expect(
      isCodexInlineQuestionMcpIsolated({
        mcpSession: inlineSession,
        configReadOk: true,
        undisableableMcpServers: [],
      }),
    ).toBe(true);
  });

  it("builds single-server Codex overrides locked to bottega_inline_question_history and disables all other configured servers", () => {
    const overrides = buildCodexInlineQuestionMcpOverrides({
      bottegaServerName: "bottega",
      bottegaServerConfig: { url: "http://127.0.0.1:4000/mcp" },
      allConfiguredServerNames: ["bottega", "github", "project_db"],
      disabledAgentMcpServers: ["linear", "github"],
    });

    expect(overrides).toEqual({
      "mcp_servers.bottega": {
        url: "http://127.0.0.1:4000/mcp",
        enabled_tools: [BOTTEGA_INLINE_QUESTION_TOOLS.history],
      },
      "mcp_servers.github.enabled": false,
      "mcp_servers.project_db.enabled": false,
    });
    expect(overrides["mcp_servers.linear.enabled"]).toBeUndefined();
  });
});
