/**
 * [INPUT]: Pure inline-question MCP isolation helpers (`mcpIsolation.ts`).
 * [OUTPUT]: Unit tests verifying third-party MCP quarantine, fail-closed Codex config verification (including unreadable config and undisableable dotted server names), and single-server Codex MCP override construction.
 * [POS]: Unit test suite for Bottega Inline Questions MCP isolation policy (F3/F20).
 * [PROTOCOL]: Update this header when making changes.
 */

import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_INLINE_QUESTION_TOOLS } from "@t3tools/contracts/bottega";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import {
  buildCodexInlineQuestionMcpOverrides,
  isCodexInlineQuestionMcpIsolated,
  prepareInlineQuestionMcpSession,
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

  it.effect(
    "prepares an isolated inline-question MCP credential and strips project/standard access",
    () =>
      Effect.gen(function* () {
        const revoked: Array<string> = [];
        const forgotten: Array<string> = [];
        const reserved: Array<{ readonly threadId: string; readonly sessionId: string }> = [];
        const issuedRequests: Array<unknown> = [];
        const storedSessions: Array<unknown> = [];

        const result = yield* prepareInlineQuestionMcpSession({
          threadId: ThreadId.make("inline-question:iqe:42"),
          providerInstanceId: ProviderInstanceId.make("codex"),
          inlineQuestion: {
            mainThreadId: ThreadId.make("thread:main-1"),
            entryId: "iqe:42" as never,
            snapshotEventSequence: 12,
            allowedToolNames: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
          },
          readConfiguredTools: () =>
            Effect.succeed({
              servers: [
                { name: "github", transport: "http", url: "https://example.com/mcp" } as never,
              ],
              disabledSkills: ["skill-a"],
              disabledAgentMcpServers: ["linear"],
              fingerprint: "fp-main",
            }),
          agentMcpServers: Option.some({
            list: Effect.succeed({ servers: [{ name: "figma" } as never] }),
          } as never),
          buildTools: (servers, disabledSkills, disabledAgentMcpServers) => ({
            servers,
            disabledSkills,
            disabledAgentMcpServers,
            fingerprint: "isolated",
          }),
          mcpSessionRegistry: {
            revokeThread: (id: ThreadId) =>
              Effect.sync(() => {
                revoked.push(id);
              }),
            issue: (req: unknown) =>
              Effect.sync(() => {
                issuedRequests.push(req);
                return {
                  config: {
                    providerSessionId: "ps-iq-42",
                    authorizationHeader: "Bearer tok-iq-42",
                    endpoint: "http://127.0.0.1/mcp",
                    inlineQuestionEntryId: "iqe:42",
                    inlineQuestionAllowedTools: new Set([BOTTEGA_INLINE_QUESTION_TOOLS.history]),
                  },
                };
              }),
          } as never,
          mcpSessions: {
            set: (session: unknown) =>
              Effect.sync(() => {
                storedSessions.push(session);
              }),
          } as never,
          forgetGatewayThread: (id) =>
            Effect.sync(() => {
              forgotten.push(id);
            }),
          reserveCredential: (threadId, sessionId) => {
            reserved.push({ threadId, sessionId });
          },
        });

        expect(result).toEqual({ mcpCredentialId: "ps-iq-42", issued: true });
        expect(revoked).toEqual(["inline-question:iqe:42"]);
        expect(forgotten).toEqual(["inline-question:iqe:42"]);
        expect(reserved).toEqual([{ threadId: "inline-question:iqe:42", sessionId: "ps-iq-42" }]);
        const issued = issuedRequests[0] as {
          readonly browserToolsAvailable: boolean;
          readonly capabilities: ReadonlySet<string>;
          readonly subagent: boolean;
        };
        expect(issued.browserToolsAvailable).toBe(false);
        expect(issued.capabilities.size).toBe(0);
        expect(issued.subagent).toBe(false);
        const stored = storedSessions[0] as {
          readonly mcpProject: unknown;
          readonly tools: {
            readonly servers: ReadonlyArray<unknown>;
            readonly disabledAgentMcpServers: ReadonlyArray<string>;
          };
        };
        expect(stored.mcpProject).toBeUndefined();
        expect(stored.tools.servers).toEqual([]);
        expect(stored.tools.disabledAgentMcpServers).toEqual(["linear", "github", "figma"]);
      }),
  );
});
