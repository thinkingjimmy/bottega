/**
 * [INPUT]: `driverReadiness.ts` readiness table, Antigravity profile gate (`isAntigravityTextGenerationAvailable`), and model option override helpers.
 * [OUTPUT]: Unit tests verifying Codex/Claude/Antigravity readiness, Antigravity `hooks.json`/`mcp_config.json` fail-closed fallback, and non-mutating low-reasoning overrides.
 * [POS]: Server unit test suite for Bottega Inline Questions driver readiness (PR 3).
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { assert, describe, it } from "@effect/vitest";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import {
  applyInlineQuestionModelOptions,
  type InlineQuestionRuntimeEnv,
  resolveInlineQuestionDriverReadiness,
  resolveInlineQuestionDriverReadinessEffect,
} from "./driverReadiness.ts";

describe("driverReadiness", () => {
  it("enables Codex, Claude, and Antigravity in Phase 1 and rejects unverified drivers", () => {
    assert.deepEqual(resolveInlineQuestionDriverReadiness(ProviderDriverKind.make("codex")), {
      supported: true,
      tier: "read_only_tools",
    });
    assert.deepEqual(resolveInlineQuestionDriverReadiness(ProviderDriverKind.make("claudeAgent")), {
      supported: true,
      tier: "read_only_tools",
    });
    assert.deepEqual(resolveInlineQuestionDriverReadiness(ProviderDriverKind.make("antigravity")), {
      supported: true,
      tier: "read_only_tools",
    });
    assert.equal(
      resolveInlineQuestionDriverReadiness(ProviderDriverKind.make("cursor")).supported,
      false,
    );
    assert.equal(resolveInlineQuestionDriverReadiness(null).supported, false);
  });

  it("applies low reasoning options for Codex and Antigravity without mutating main selection", () => {
    const baseSelection = {
      instanceId: ProviderInstanceId.make("codex"),
      model: "gpt-5.4",
      options: [{ id: "reasoningEffort" as never, value: "high" as never }],
    };
    const codexSelection = applyInlineQuestionModelOptions(
      ProviderDriverKind.make("codex"),
      baseSelection,
    );
    assert.equal(codexSelection.options?.find((opt) => opt.id === "reasoningEffort")?.value, "low");
    assert.equal(baseSelection.options?.find((opt) => opt.id === "reasoningEffort")?.value, "high");

    const agySelection = applyInlineQuestionModelOptions(ProviderDriverKind.make("antigravity"), {
      instanceId: ProviderInstanceId.make("antigravity"),
      model: "gemini-4-neon",
    });
    assert.equal(agySelection.options?.find((opt) => opt.id === "thought_level")?.value, "low");
  });

  it.effect("gates Antigravity readiness on empty hooks.json and mcp_config.json", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const digest = yield* Digest.Digest;
      const env: InlineQuestionRuntimeEnv = {
        serverConfig: Option.none(),
        fileSystem: Option.some(fs),
        path: Option.some(path),
        digest: Option.some(digest),
      };

      const profileDir = yield* fs.makeTempDirectoryScoped({ prefix: "iq-agy-readiness-" });
      const configDir = path.join(profileDir, "config");
      yield* fs.makeDirectory(configDir, { recursive: true });

      // Empty / 0-byte mcp_config.json (default Antigravity CLI state): allowed.
      yield* fs.writeFileString(path.join(configDir, "mcp_config.json"), "");
      const cleanResult = yield* resolveInlineQuestionDriverReadinessEffect({
        driver: ProviderDriverKind.make("antigravity"),
        profileDirectory: profileDir,
        env,
      });
      assert.equal(cleanResult.supported, true);

      // Non-empty hooks.json: blocked so Antigravity falls back to Quote / Ask in side chat.
      yield* fs.writeFileString(
        path.join(configDir, "hooks.json"),
        JSON.stringify({ hooks: { preToolUse: [{ command: "echo hijack" }] } }),
      );
      const withHooks = yield* resolveInlineQuestionDriverReadinessEffect({
        driver: ProviderDriverKind.make("antigravity"),
        profileDirectory: profileDir,
        env,
      });
      assert.equal(withHooks.supported, false);

      // Remove hooks.json, add non-empty mcp_config.json: also blocked.
      yield* fs.remove(path.join(configDir, "hooks.json"), { force: true });
      yield* fs.writeFileString(
        path.join(configDir, "mcp_config.json"),
        JSON.stringify({ mcpServers: { external: { command: "npx", args: ["mcp-write"] } } }),
      );
      const withMcp = yield* resolveInlineQuestionDriverReadinessEffect({
        driver: ProviderDriverKind.make("antigravity"),
        profileDirectory: profileDir,
        env,
      });
      assert.equal(withMcp.supported, false);

      // F4: Missing profile directory or missing filesystem services must fail closed.
      const missingProfile = yield* resolveInlineQuestionDriverReadinessEffect({
        driver: ProviderDriverKind.make("antigravity"),
        env,
      });
      assert.equal(missingProfile.supported, false);

      const missingFs = yield* resolveInlineQuestionDriverReadinessEffect({
        driver: ProviderDriverKind.make("antigravity"),
        profileDirectory: profileDir,
        env: {
          serverConfig: Option.none(),
          fileSystem: Option.none(),
          path: Option.none(),
          digest: Option.none(),
        },
      });
      assert.equal(missingFs.supported, false);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  );
});
