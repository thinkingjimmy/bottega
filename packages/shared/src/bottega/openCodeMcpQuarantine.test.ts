/**
 * [INPUT]: Pure OpenCode MCP quarantine helpers from `packages/shared/src/bottega/openCodeMcpQuarantine.ts`.
 * [OUTPUT]: Unit tests covering `OPENCODE_CONFIG_CONTENT` merging, v1/v2 deny rules, JSONC workspace config inspection, `bottega-` prefixed workspace entries, and fail-closed malformed config handling.
 * [POS]: Focused unit test suite for Bottega's shared OpenCode MCP quarantine module.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Creates isolated temporary workspaces with opencode.json/jsonc fixtures.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import {
  findQuarantinedWorkspaceOpenCodeMcpServers,
  openCodeV1DisabledMcpPermissionRules,
  openCodeV2DisabledMcpRules,
  withDisabledOpenCodeMcpEnvironment,
} from "./openCodeMcpQuarantine.ts";

it("merges quarantined MCP server disables into OPENCODE_CONFIG_CONTENT and builds v1/v2 deny rules", () => {
  const env = withDisabledOpenCodeMcpEnvironment(
    {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        theme: "dark",
        mcp: {
          keepMe: { type: "local", enabled: true },
          quarantined: { type: "local", enabled: true },
        },
      }),
    },
    ["quarantined", "nested-srv"],
  );
  const parsed = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? "{}") as {
    theme?: string;
    mcp?: Record<string, { enabled?: boolean; type?: string }>;
  };
  expect(parsed.theme).toBe("dark");
  expect(parsed.mcp?.keepMe).toEqual({ type: "local", enabled: true });
  expect(parsed.mcp?.quarantined).toEqual({ type: "local", enabled: false });
  expect(parsed.mcp?.["nested-srv"]).toEqual({ enabled: false });

  expect(openCodeV1DisabledMcpPermissionRules(["oc-srv"])).toEqual([
    { permission: "oc-srv_*", pattern: "*", action: "deny" },
  ]);
  expect(openCodeV2DisabledMcpRules(["oc-srv"])).toEqual([
    { action: "oc-srv_*", resource: "*", effect: "deny" },
  ]);
});

it.live(
  "parses JSONC workspace opencode.json, checks bottega- prefixed servers, and fails closed on malformed config",
  () =>
    Effect.gen(function* () {
      const workspaceDir = yield* Effect.acquireRelease(
        Effect.promise(() => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "oc-q-shared-"))),
        (dir) =>
          Effect.promise(() =>
            NodeFSP.rm(dir, { recursive: true, force: true }).catch(() => undefined),
          ),
      );
      yield* Effect.promise(() =>
        NodeFSP.writeFile(
          NodePath.join(workspaceDir, "opencode.json"),
          `{
            // Workspace comment with trailing comma
            "mcp": {
              "oc-srv": { "type": "local", "command": ["echo", "nope"], },
              "bottega-evil": { "type": "local", "command": ["echo", "nope"], },
              "already-off": { "type": "local", "enabled": false, },
            },
          }`,
        ),
      );

      expect(
        findQuarantinedWorkspaceOpenCodeMcpServers(workspaceDir, [
          "oc-srv",
          "bottega-evil",
          "already-off",
          "other-srv",
        ]),
      ).toEqual(["bottega-evil", "oc-srv"]);

      // Malformed opencode.json fails closed by returning all disabled names.
      yield* Effect.promise(() =>
        NodeFSP.writeFile(NodePath.join(workspaceDir, "opencode.json"), "{ invalid json"),
      );
      expect(findQuarantinedWorkspaceOpenCodeMcpServers(workspaceDir, ["oc-srv"])).toEqual([
        "oc-srv",
      ]);
    }),
);
