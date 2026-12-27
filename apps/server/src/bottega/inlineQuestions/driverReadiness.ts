/**
 * [INPUT]: Provider driver kinds, provider instance IDs, model selections, Antigravity profile config helpers (`resolveAntigravityInstanceDirectories`, `isAntigravityTextGenerationAvailable`), and provider runtime policy contracts.
 * [OUTPUT]: Declarative driver readiness table and Effect-based readiness evaluator (PR 3 enables Codex, Claude, and Antigravity with `hooks.json`/`mcp_config.json` gate), Antigravity profile directory resolver, low-reasoning option override helper, and dual-layer read-only runtime policy builder.
 * [POS]: Central capability and safety policy gate for `InlineQuestionService` and `InlineQuestionRunner`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import type { InlineQuestionDriverReadiness } from "@t3tools/contracts/bottega";
import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAdapterRuntimePolicy } from "@t3tools/provider-core/server/ProviderAdapter";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import type * as ServerConfig from "../../config.ts";
import { isAntigravityTextGenerationAvailable } from "../../provider/acp/AntigravityConfig.ts";
import { resolveAntigravityInstanceDirectories } from "../../provider/antigravityAuthSupport.ts";

export interface InlineQuestionRuntimeEnv {
  readonly serverConfig: Option.Option<ServerConfig.ServerConfig["Service"]>;
  readonly fileSystem: Option.Option<FileSystem.FileSystem>;
  readonly path: Option.Option<Path.Path>;
  readonly digest: Option.Option<Digest.Digest["Service"]>;
}

/**
 * Declarative baseline driver readiness for Inline Questions.
 * Phase 1 enables Codex, Claude, and Antigravity; Antigravity additionally requires a clean
 * profile (`hooks.json` / `mcp_config.json` empty) evaluated via `resolveInlineQuestionDriverReadinessEffect`.
 */
export function resolveInlineQuestionDriverReadiness(
  driver: ProviderDriverKind | null | undefined,
): InlineQuestionDriverReadiness {
  switch (driver) {
    case "codex":
    case "claudeAgent":
    case "antigravity":
      return {
        supported: true,
        tier: "read_only_tools",
      };
    default:
      return {
        supported: false,
        tier: "unsupported",
        reason: "This provider does not support read-only inline questions yet.",
      };
  }
}

/**
 * Resolves the Antigravity profile directory for a given provider instance when host runtime
 * services (`ServerConfig`, `Path`, `Digest`) are available.
 */
export const resolveAntigravityProfileDirectoryForInstance = Effect.fn(
  "InlineQuestionReadiness.resolveAntigravityProfileDirectory",
)(function* (input: {
  readonly providerInstanceId: ProviderInstanceId;
  readonly env: InlineQuestionRuntimeEnv;
}): Effect.fn.Return<string | undefined> {
  if (
    Option.isNone(input.env.serverConfig) ||
    Option.isNone(input.env.path) ||
    Option.isNone(input.env.digest)
  ) {
    return undefined;
  }
  const directories = yield* resolveAntigravityInstanceDirectories(
    input.env.serverConfig.value.stateDir,
    input.providerInstanceId,
  ).pipe(
    Effect.provideService(Path.Path, input.env.path.value),
    Effect.provideService(Digest.Digest, input.env.digest.value),
    Effect.orElseSucceed(() => undefined),
  );
  return directories?.profile;
});

/**
 * Evaluates full driver readiness, including Antigravity's `hooks.json` and `mcp_config.json`
 * bypass gate (`isAntigravityTextGenerationAvailable`).
 */
export const resolveInlineQuestionDriverReadinessEffect = Effect.fn(
  "InlineQuestionReadiness.evaluate",
)(function* (input: {
  readonly driver: ProviderDriverKind | null | undefined;
  readonly providerInstanceId?: ProviderInstanceId | undefined;
  readonly profileDirectory?: string | undefined;
  readonly env: InlineQuestionRuntimeEnv;
}): Effect.fn.Return<InlineQuestionDriverReadiness> {
  const baseline = resolveInlineQuestionDriverReadiness(input.driver);
  if (!baseline.supported || input.driver !== "antigravity") {
    return baseline;
  }

  const profileDirectory =
    input.profileDirectory ??
    (input.providerInstanceId === undefined
      ? undefined
      : yield* resolveAntigravityProfileDirectoryForInstance({
          providerInstanceId: input.providerInstanceId,
          env: input.env,
        }));

  if (
    profileDirectory === undefined ||
    Option.isNone(input.env.fileSystem) ||
    Option.isNone(input.env.path)
  ) {
    return {
      supported: false,
      tier: "unsupported",
      reason:
        "Antigravity profile configuration could not be verified for read-only inline questions.",
    };
  }

  const clean = yield* isAntigravityTextGenerationAvailable(profileDirectory).pipe(
    Effect.provideService(FileSystem.FileSystem, input.env.fileSystem.value),
    Effect.provideService(Path.Path, input.env.path.value),
    Effect.orElseSucceed(() => false),
  );

  if (!clean) {
    return {
      supported: false,
      tier: "unsupported",
      reason:
        "Antigravity inline questions are unavailable while global hooks.json or mcp_config.json is configured.",
    };
  }
  return baseline;
});

function upsertStringOption(
  options: ReadonlyArray<ProviderOptionSelection> | undefined,
  id: string,
  value: string,
): ReadonlyArray<ProviderOptionSelection> {
  const trimmedId = TrimmedNonEmptyString.make(id);
  const trimmedValue = TrimmedNonEmptyString.make(value);
  const existing = options ?? [];
  const filtered = existing.filter((entry) => entry.id !== trimmedId);
  return [...filtered, { id: trimmedId, value: trimmedValue }];
}

/**
 * Defaults inline questions to a fast low-reasoning tier on drivers that expose an effort option,
 * without mutating the main thread's model selection.
 */
export function applyInlineQuestionModelOptions(
  driver: ProviderDriverKind,
  modelSelection: ModelSelection,
): ModelSelection {
  if (driver === "codex") {
    return {
      ...modelSelection,
      options: upsertStringOption(modelSelection.options, "reasoningEffort", "low"),
    };
  }
  if (driver === "antigravity") {
    return {
      ...modelSelection,
      options: upsertStringOption(modelSelection.options, "thought_level", "low"),
    };
  }
  return modelSelection;
}

/**
 * Dual-layer read-only runtime policy for inline question runs:
 * OS read-only sandbox + `approvalPolicy: "never"` so write attempts and non-read-only MCP calls
 * are denied automatically without surfacing approval prompts on the main thread.
 */
export function buildInlineQuestionRuntimePolicy(cwd: string | null): ProviderAdapterRuntimePolicy {
  return {
    runtimeMode: "approval-required",
    interactionMode: "default",
    cwd,
    approvalPolicy: "never",
    sandboxPolicy: { type: "readOnly" },
  };
}
